/*
 * Copyright 2026 Ritense BV, the Netherlands.
 *
 * Licensed under EUPL, Version 1.2 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * https://joinup.ec.europa.eu/collection/eupl/eupl-text-eupl-12
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" basis,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import type { GraphMailConfig } from "./config";
import { failure, Result, success, unsupported } from "./errors";
import { MAX_RECIPIENTS_TOTAL, parseRecipientString, Recipient, validateRecipients } from "./recipients";
import { sanitizeHtml } from "./sanitize-html";
import { containsControlChars, isSenderAllowed, isValidEmail } from "./validation";

// Limits of the classic plugin.
export const MAX_SUBJECT_LENGTH = 255;
// Contract maximum. Graph decides on longer subjects than the classic limit.
export const MAX_CONTRACT_SUBJECT_LENGTH = 998;
export const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_NAME_LENGTH = 255;
const DEFAULT_CONTENT_TYPE = "application/octet-stream";
const CONTENT_TYPE_REGEX = /^[a-zA-Z0-9!#$%&'*+.^_`|~-]+\/[a-zA-Z0-9!#$%&'*+.^_`|~-]+(\s*;.*)?$/;
const BASE64_REGEX = /^[A-Za-z0-9+/]*={0,2}$/;

export interface Attachment {
  name: string;
  contentType: string;
  contentBytes: string;
}

export interface OutboundMail {
  senderMailbox: string;
  to: Recipient[];
  cc: Recipient[];
  bcc: Recipient[];
  replyTo: Recipient[];
  subject: string;
  body: { contentType: "HTML" | "Text"; content: string };
  attachments: Attachment[];
  reference?: string;
}

interface Draft {
  senderMailbox: string | undefined;
  to: Recipient[];
  cc: Recipient[];
  bcc: Recipient[];
  replyTo: Recipient[];
  subject: unknown;
  html?: string;
  text?: string;
  attachments: Attachment[];
  reference?: string;
  maxSubjectLength: number;
}

const RECIPIENT_FIELDS = ["email", "name"];
const ATTACHMENT_FIELDS = ["filename", "contentType", "contentBase64"];
const CONTRACT_FIELDS = ["to", "cc", "bcc", "replyTo", "from", "subject", "html", "text", "attachments", "reference"];

/** Validates a `nl.gzac.mail@1` `send-rendered` payload against what Microsoft Graph Mail can honour. */
export function mailFromContract(payload: unknown, config: GraphMailConfig): Result<OutboundMail> {
  if (!isObject(payload)) return failure("INVALID_PAYLOAD", "The payload must be an object");
  const unknown = Object.keys(payload).find((key) => CONTRACT_FIELDS.indexOf(key) < 0);
  if (unknown !== undefined) return unsupported(`field '${unknown}'`);

  let senderMailbox = config.defaultSenderMailbox;
  if (payload.from !== undefined) {
    if (!isObject(payload.from) || typeof payload.from.email !== "string") {
      return failure("INVALID_PAYLOAD", "'from.email' must be a string");
    }
    const unknownFrom = unknownKey(payload.from, RECIPIENT_FIELDS);
    if (unknownFrom !== undefined) return unsupported(`field 'from.${unknownFrom}'`);
    // from.name ignored (best-effort per contract): Graph sends as the URL mailbox, with its Exchange display name.
    senderMailbox = payload.from.email.trim();
  }
  if (senderMailbox === undefined) {
    return failure(
      "INVALID_PAYLOAD",
      "'from.email' is required: this Microsoft Graph Mail configuration has no default sender mailbox"
    );
  }

  const html = payload.html;
  const text = payload.text;
  if (html !== undefined && typeof html !== "string") return failure("INVALID_PAYLOAD", "'html' must be a string");
  if (text !== undefined && typeof text !== "string") return failure("INVALID_PAYLOAD", "'text' must be a string");
  if (html !== undefined && text !== undefined) return unsupported("text next to html");
  if (html === undefined && text === undefined) return failure("INVALID_PAYLOAD", "'html' or 'text' is required");

  if (payload.reference !== undefined && typeof payload.reference !== "string") {
    return failure("INVALID_PAYLOAD", "'reference' must be a string");
  }

  const to = contractRecipients(payload.to, "to");
  if (!to.ok) return to;
  const cc = contractRecipients(payload.cc, "cc");
  if (!cc.ok) return cc;
  const bcc = contractRecipients(payload.bcc, "bcc");
  if (!bcc.ok) return bcc;
  const replyTo = contractRecipients(payload.replyTo, "replyTo");
  if (!replyTo.ok) return replyTo;
  const attachments = contractAttachments(payload.attachments);
  if (!attachments.ok) return attachments;

  return finalise(
    {
      senderMailbox,
      to: to.value,
      cc: cc.value,
      bcc: bcc.value,
      replyTo: replyTo.value,
      subject: payload.subject,
      html: html as string | undefined,
      text: text as string | undefined,
      attachments: attachments.value,
      reference: payload.reference as string | undefined,
      maxSubjectLength: MAX_CONTRACT_SUBJECT_LENGTH,
    },
    config
  );
}

/** Builds the mail of the `send-email` action from its flat string properties. */
export function mailFromAction(properties: Record<string, unknown>, config: GraphMailConfig): Result<OutboundMail> {
  const sender = properties.senderMailbox;
  if (sender !== undefined && sender !== null && typeof sender !== "string") {
    return failure("INVALID_PAYLOAD", "'senderMailbox' must be a string");
  }
  const senderMailbox = typeof sender === "string" && sender.trim().length > 0 ? sender.trim() : config.defaultSenderMailbox;
  if (senderMailbox === undefined) {
    return failure("INVALID_PAYLOAD", "'senderMailbox' is required: this configuration has no default sender mailbox");
  }
  const content = properties.content;
  if (typeof content !== "string") return failure("INVALID_PAYLOAD", "'content' must be a string with the HTML body");

  const to = parseRecipientString(properties.to, "to");
  if (!to.ok) return to;
  const cc = parseRecipientString(properties.cc, "cc");
  if (!cc.ok) return cc;
  const bcc = parseRecipientString(properties.bcc, "bcc");
  if (!bcc.ok) return bcc;
  const replyTo = parseRecipientString(properties.replyTo, "replyTo");
  if (!replyTo.ok) return replyTo;

  return finalise(
    {
      senderMailbox,
      to: to.value,
      cc: cc.value,
      bcc: bcc.value,
      replyTo: replyTo.value,
      subject: properties.subject,
      html: content,
      attachments: [],
      maxSubjectLength: MAX_SUBJECT_LENGTH,
    },
    config
  );
}

function finalise(draft: Draft, config: GraphMailConfig): Result<OutboundMail> {
  const sender = draft.senderMailbox ?? "";
  if (containsControlChars(sender)) return failure("INVALID_PAYLOAD", "Field 'senderMailbox' must not contain CR or LF characters");
  if (!isValidEmail(sender)) return failure("INVALID_PAYLOAD", `Invalid sender email: '${sender}'`);
  if (!isSenderAllowed(sender, config.allowedSenders)) {
    return failure("INVALID_PAYLOAD", `Sender '${sender}' is not on the 'allowedSenders' allowlist of this plugin configuration`);
  }

  if (typeof draft.subject !== "string") return failure("INVALID_PAYLOAD", "'subject' must be a string");
  const subject = draft.subject;
  if (containsControlChars(subject)) return failure("INVALID_PAYLOAD", "Field 'subject' must not contain CR or LF characters");
  if (subject.trim().length === 0) return failure("INVALID_PAYLOAD", "Email subject must not be blank");
  if (subject.length > draft.maxSubjectLength) {
    return failure("INVALID_PAYLOAD", `Email subject exceeds ${draft.maxSubjectLength} characters (${subject.length})`);
  }

  if (draft.to.length === 0) return failure("INVALID_PAYLOAD", "At least one recipient (to) is required");
  // replyTo addresses receive nothing, so they don't count.
  const total = draft.to.length + draft.cc.length + draft.bcc.length;
  if (total > MAX_RECIPIENTS_TOTAL) {
    return failure("INVALID_PAYLOAD", `Total addresses across to/cc/bcc exceed ${MAX_RECIPIENTS_TOTAL} (got ${total})`);
  }

  let body: OutboundMail["body"];
  if (draft.html !== undefined) {
    const safe = sanitizeHtml(draft.html);
    if (safe.trim().length === 0) return failure("INVALID_PAYLOAD", "Email body became empty after sanitisation");
    body = { contentType: "HTML", content: safe };
  } else {
    const text = draft.text ?? "";
    if (text.trim().length === 0) return failure("INVALID_PAYLOAD", "Email body must not be blank");
    body = { contentType: "Text", content: text };
  }

  return success({
    senderMailbox: sender,
    to: draft.to,
    cc: draft.cc,
    bcc: draft.bcc,
    replyTo: draft.replyTo,
    subject,
    body,
    attachments: draft.attachments,
    reference: draft.reference,
  });
}

function contractRecipients(value: unknown, field: string): Result<Recipient[]> {
  if (value === undefined) return success([]);
  if (!Array.isArray(value)) return failure("INVALID_PAYLOAD", `'${field}' must be an array`);
  const recipients: Recipient[] = [];
  for (const item of value) {
    if (!isObject(item) || typeof item.email !== "string") {
      return failure("INVALID_PAYLOAD", `Every '${field}' entry needs an 'email' string`);
    }
    const unknown = unknownKey(item, RECIPIENT_FIELDS);
    if (unknown !== undefined) return unsupported(`field '${field}[].${unknown}'`);
    if (item.name !== undefined && typeof item.name !== "string") {
      return failure("INVALID_PAYLOAD", `'${field}[].name' must be a string`);
    }
    const name = typeof item.name === "string" && item.name.trim().length > 0 ? item.name.trim() : undefined;
    recipients.push(name !== undefined ? { email: item.email.trim(), name } : { email: item.email.trim() });
  }
  return validateRecipients(recipients, field);
}

function contractAttachments(value: unknown): Result<Attachment[]> {
  if (value === undefined) return success([]);
  if (!Array.isArray(value)) return failure("INVALID_PAYLOAD", "'attachments' must be an array");
  if (value.length > MAX_ATTACHMENTS) {
    return failure("INVALID_PAYLOAD", `Too many attachments: ${value.length} (max ${MAX_ATTACHMENTS})`);
  }
  const attachments: Attachment[] = [];
  for (const item of value) {
    if (!isObject(item) || typeof item.filename !== "string" || typeof item.contentBase64 !== "string") {
      return failure("INVALID_PAYLOAD", "Every attachment needs a 'filename' and a 'contentBase64' string");
    }
    const unknown = unknownKey(item, ATTACHMENT_FIELDS);
    if (unknown !== undefined) return unsupported(`field 'attachments[].${unknown}'`);
    const name = attachmentFileName(item.filename);
    if (!name.ok) return name;
    const contentBytes = item.contentBase64.replace(/\s+/g, "");
    if (contentBytes.length % 4 !== 0 || !BASE64_REGEX.test(contentBytes)) {
      return failure("INVALID_PAYLOAD", `Attachment '${name.value}' is not valid base64`);
    }
    attachments.push({
      name: name.value,
      contentType: attachmentContentType(typeof item.contentType === "string" ? item.contentType : undefined),
      contentBytes,
    });
  }
  return success(attachments);
}

export function attachmentFileName(raw: string): Result<string> {
  if (containsControlChars(raw)) return failure("INVALID_PAYLOAD", "Attachment filename must not contain CR or LF characters");
  const trimmed = raw.trim();
  if (trimmed.length === 0) return failure("INVALID_PAYLOAD", "Attachment filename must not be blank");
  if (trimmed.length <= MAX_ATTACHMENT_NAME_LENGTH) return success(trimmed);
  const dot = trimmed.lastIndexOf(".");
  const extension = dot >= 0 ? trimmed.slice(dot + 1).slice(0, 10) : "";
  if (extension.length === 0) return success(trimmed.slice(0, MAX_ATTACHMENT_NAME_LENGTH));
  return success(`${trimmed.slice(0, MAX_ATTACHMENT_NAME_LENGTH - extension.length - 1)}.${extension}`);
}

// Metadata about the file, not the file: replaced rather than refused, as in the classic plugin.
export function attachmentContentType(raw: string | undefined): string {
  const candidate = (raw ?? "").trim();
  if (candidate.length === 0 || containsControlChars(candidate) || !CONTENT_TYPE_REGEX.test(candidate)) {
    return DEFAULT_CONTENT_TYPE;
  }
  return candidate;
}

function unknownKey(value: Record<string, unknown>, known: string[]): string | undefined {
  return Object.keys(value).find((key) => known.indexOf(key) < 0);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
