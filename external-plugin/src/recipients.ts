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

import { failure, Result, success } from "./errors";
import { containsControlChars, isValidEmail, maskEmail, parseList } from "./validation";

export const MAX_RECIPIENTS_PER_FIELD = 100;
export const MAX_RECIPIENTS_TOTAL = 200;
const MAX_NAME_LENGTH = 255;

export interface Recipient {
  email: string;
  name?: string;
}

/**
 * A recipient property of the direct action: `a@x.nl, B <b@y.nl>, "Doe, J" <c@z.nl>`, or a JSON array string
 * (`["a@x.nl","b@y.nl"]`) as the classic plugin accepts. A process variable holding a list of strings works too.
 */
export function parseRecipientString(value: unknown, field: string): Result<Recipient[]> {
  if (value === undefined || value === null) return success([]);
  let tokens: string[];
  if (Array.isArray(value) && value.every((it) => typeof it === "string")) {
    tokens = (value as string[]).map((it) => it.trim()).filter((it) => it.length > 0);
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    tokens = trimmed.startsWith("[") ? jsonArrayTokens(trimmed) : splitAddresses(trimmed);
  } else {
    return failure("INVALID_PAYLOAD", `'${field}' must be a string`);
  }
  const recipients: Recipient[] = [];
  for (const token of tokens) {
    recipients.push(parseMailbox(token));
  }
  return validateRecipients(recipients, field);
}

function jsonArrayTokens(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed) && parsed.every((it) => typeof it === "string")) {
      return (parsed as string[]).map((it) => it.trim()).filter((it) => it.length > 0);
    }
  } catch {
    // Not strict JSON; fall through to the classic lenient split.
  }
  return parseList(value);
}

// Splits on commas outside double quotes and angle brackets.
export function splitAddresses(value: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let inQuotes = false;
  let inAngle = false;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === '"' && !inAngle) inQuotes = !inQuotes;
    else if (c === "<" && !inQuotes) inAngle = true;
    else if (c === ">" && !inQuotes) inAngle = false;
    if (c === "," && !inQuotes && !inAngle) {
      tokens.push(current);
      current = "";
    } else {
      current += c;
    }
  }
  tokens.push(current);
  return tokens.map((it) => it.trim()).filter((it) => it.length > 0);
}

export function parseMailbox(token: string): Recipient {
  const match = /^(.*?)\s*<([^<>]*)>$/.exec(token.trim());
  if (!match) return { email: token.trim() };
  let name = match[1].trim();
  if (name.length >= 2 && name.startsWith('"') && name.endsWith('"')) name = name.slice(1, -1).trim();
  const email = match[2].trim();
  return name.length > 0 ? { email, name } : { email };
}

export function validateRecipients(recipients: Recipient[], field: string): Result<Recipient[]> {
  if (recipients.length > MAX_RECIPIENTS_PER_FIELD) {
    return failure(
      "INVALID_PAYLOAD",
      `Too many addresses in '${field}': ${recipients.length} (max ${MAX_RECIPIENTS_PER_FIELD})`
    );
  }
  for (const recipient of recipients) {
    if (containsControlChars(recipient.email) || containsControlChars(recipient.name)) {
      return failure("INVALID_PAYLOAD", `Field '${field}' must not contain CR or LF characters`);
    }
    if (!isValidEmail(recipient.email)) {
      return failure("INVALID_PAYLOAD", `Invalid email address in '${field}': '${maskEmail(recipient.email)}'`);
    }
    if (recipient.name !== undefined && recipient.name.length > MAX_NAME_LENGTH) {
      return failure("INVALID_PAYLOAD", `A name in '${field}' exceeds ${MAX_NAME_LENGTH} characters`);
    }
  }
  return success(recipients);
}
