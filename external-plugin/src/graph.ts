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

import { GRAPH_SCOPE, GraphMailConfig, TOKEN_BASE_URL } from "./config";
import { failure, MailError, Result, success } from "./errors";
import type { OutboundMail } from "./mail";
import type { Recipient } from "./recipients";
import { maskEmailsInText } from "./validation";

export interface HttpPostRequest {
  url: string;
  body: string;
  headers: Record<string, string>;
  timeoutMs: number;
}

export interface HttpResponse {
  status: number;
  headers?: Record<string, string>;
  body?: unknown;
}

const MAX_PROVIDER_MESSAGE_LENGTH = 500;
const OAUTH_ERROR_CODE = /^[a-z_]{1,64}$/;

export function buildTokenRequest(config: GraphMailConfig): HttpPostRequest {
  const form = [
    ["grant_type", "client_credentials"],
    ["client_id", config.clientId],
    ["client_secret", config.clientSecret],
    ["scope", GRAPH_SCOPE],
  ]
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join("&");
  return {
    url: `${TOKEN_BASE_URL}/${encodeURIComponent(config.tenantId)}/oauth2/v2.0/token`,
    body: form,
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    timeoutMs: 10_000,
  };
}

/**
 * The access token, or the failure. An Entra error body may echo the submitted form, client secret included, so
 * only its OAuth error code and AADSTS numbers are quoted, never error_description.
 */
export function interpretTokenResponse(response: HttpResponse, tenantId: string): Result<string> {
  const { status } = response;
  const host = hostRefusal(response);
  if (host !== null) return host;
  if (status >= 200 && status < 300) {
    const token = isObject(response.body) ? response.body.access_token : undefined;
    if (typeof token !== "string" || token.length === 0) {
      return failure("PROVIDER_AUTH_FAILED", `The token endpoint of tenant [${tenantId}] returned no access token`);
    }
    return success(token);
  }
  const detail = oauthErrorDetail(response.body);
  if (status === 408 || status === 429 || status >= 500) {
    return failure(
      "PROVIDER_UNAVAILABLE",
      `Microsoft Entra did not answer the token request for tenant [${tenantId}] (HTTP ${status})${detail}`
    );
  }
  if (status === 400 || status === 401) {
    return failure(
      "PROVIDER_AUTH_FAILED",
      `Microsoft Entra rejected the token request (HTTP ${status})${detail} — check tenantId, clientId and ` +
        "clientSecret of this configuration, and that the app registration and its secret have not expired"
    );
  }
  return failure("PROVIDER_REJECTED", `Microsoft Entra rejected the token request (HTTP ${status})${detail}`);
}

function oauthErrorDetail(body: unknown): string {
  if (!isObject(body)) return "";
  const parts: string[] = [];
  if (typeof body.error === "string" && OAUTH_ERROR_CODE.test(body.error)) parts.push(body.error);
  if (Array.isArray(body.error_codes)) {
    const codes = body.error_codes.filter((it): it is number => typeof it === "number" && Number.isInteger(it));
    if (codes.length > 0) parts.push(codes.map((it) => `AADSTS${it}`).join(", "));
  }
  return parts.length > 0 ? `: ${parts.join(" ")}` : "";
}

export function buildSendMailRequest(
  config: GraphMailConfig,
  mail: OutboundMail,
  accessToken: string,
  clientRequestId: string
): HttpPostRequest {
  // '@' is a valid path character; the classic plugin leaves it unencoded too.
  const mailbox = encodeURIComponent(mail.senderMailbox).replace(/%40/g, "@");
  const message: Record<string, unknown> = {
    subject: mail.subject,
    body: mail.body,
    toRecipients: mail.to.map(graphRecipient),
  };
  if (mail.cc.length > 0) message.ccRecipients = mail.cc.map(graphRecipient);
  if (mail.bcc.length > 0) message.bccRecipients = mail.bcc.map(graphRecipient);
  if (mail.replyTo.length > 0) message.replyTo = mail.replyTo.map(graphRecipient);
  if (mail.attachments.length > 0) {
    message.attachments = mail.attachments.map((it) => ({
      "@odata.type": "#microsoft.graph.fileAttachment",
      name: it.name,
      contentType: it.contentType,
      contentBytes: it.contentBytes,
    }));
  }
  return {
    url: `${config.graphUrl}/v1.0/users/${mailbox}/sendMail`,
    body: JSON.stringify({ message, saveToSentItems: true }),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "client-request-id": clientRequestId,
    },
    timeoutMs: 15_000,
  };
}

function graphRecipient(recipient: Recipient): { emailAddress: { address: string; name?: string } } {
  return {
    emailAddress: recipient.name !== undefined ? { address: recipient.email, name: recipient.name } : { address: recipient.email },
  };
}

/** sendMail answers 202 without a body, so there is never a message id. */
export function interpretSendMailResponse(response: HttpResponse, clientRequestId: string): MailError | null {
  const { status } = response;
  if (status >= 200 && status < 300) return null;
  const host = hostRefusal(response);
  if (host !== null && !host.ok) {
    if (status === 502) {
      return {
        code: "PROVIDER_UNAVAILABLE",
        message: `${host.error.message}. The message may have been sent: verify the mailbox before retrying`,
      };
    }
    return host.error;
  }
  const ids = `[client-request-id=${clientRequestId} graph-request-id=${header(response, "request-id") ?? "(none)"}]`;
  const detail = graphErrorDetail(response.body);
  if (status === 401 || status === 403) {
    return {
      code: "PROVIDER_AUTH_FAILED",
      message:
        `Microsoft Graph refused the request (HTTP ${status})${detail} — grant Mail.Send as an application ` +
        `permission with admin consent, and check any Exchange Online Application Access Policy ${ids}`,
    };
  }
  if (status === 429) {
    const retryAfter = header(response, "retry-after");
    return {
      code: "PROVIDER_UNAVAILABLE",
      message: `Microsoft Graph is throttling this mailbox (HTTP 429${retryAfter ? `, retry after ${retryAfter}` : ""}) ${ids}`,
    };
  }
  if (status >= 500) {
    return { code: "PROVIDER_UNAVAILABLE", message: `Microsoft Graph is unavailable (HTTP ${status})${detail} ${ids}` };
  }
  return { code: "PROVIDER_REJECTED", message: `Microsoft Graph rejected the mail (HTTP ${status})${detail}${remedy(status)} ${ids}` };
}

function remedy(status: number): string {
  switch (status) {
    case 400:
      return " — check the sender mailbox, recipient addresses and subject";
    case 404:
      return " — verify that the sender mailbox exists in this tenant and is licensed for Exchange Online";
    case 413:
      return " — reduce the attachment size or count";
    default:
      return "";
  }
}

// Graph's error envelope: { error: { code, message } }.
function graphErrorDetail(body: unknown): string {
  if (!isObject(body) || !isObject(body.error)) return "";
  const code = typeof body.error.code === "string" ? body.error.code : undefined;
  const message = typeof body.error.message === "string" ? body.error.message : undefined;
  const parts = [code, message !== undefined ? truncate(maskEmailsInText(message)) : undefined].filter(
    (it): it is string => it !== undefined && it.length > 0
  );
  return parts.length > 0 ? `: ${parts.join(": ")}` : "";
}

// The plugin host answers a refused or failed http_request itself, with { error: "<message>" } and 400 or 502.
function hostRefusal(response: HttpResponse): Result<never> | null {
  const body = response.body;
  if ((response.status !== 400 && response.status !== 502) || !isObject(body)) return null;
  if (typeof body.error !== "string" || "error_description" in body || OAUTH_ERROR_CODE.test(body.error)) return null;
  const message = truncate(maskEmailsInText(body.error));
  return response.status === 502
    ? failure("PROVIDER_UNAVAILABLE", `The plugin host could not reach the provider: ${message}`)
    : failure("PROVIDER_REJECTED", `The plugin host refused the request: ${message}`);
}

function header(response: HttpResponse, name: string): string | undefined {
  const headers = response.headers ?? {};
  const key = Object.keys(headers).find((it) => it.toLowerCase() === name);
  return key !== undefined ? headers[key] : undefined;
}

function truncate(value: string): string {
  return value.length > MAX_PROVIDER_MESSAGE_LENGTH ? `${value.slice(0, MAX_PROVIDER_MESSAGE_LENGTH)}…` : value;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
