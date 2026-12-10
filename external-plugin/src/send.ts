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
import type { MailError } from "./errors";
import { buildSendMailRequest, buildTokenRequest, HttpPostRequest, HttpResponse, interpretSendMailResponse, interpretTokenResponse } from "./graph";
import type { OutboundMail } from "./mail";
import { maskEmail } from "./validation";

export interface SendDependencies {
  post(request: HttpPostRequest): HttpResponse;
  newRequestId(): string;
  log(level: "info" | "warn", message: string, data: Record<string, unknown>): void;
}

export type SendOutcome = { ok: true; messageId: null } | { ok: false; error: MailError };

/** Fetches a token (one per send, no cache in v1) and posts the mail to Graph's sendMail. */
export function sendMail(deps: SendDependencies, config: GraphMailConfig, mail: OutboundMail): SendOutcome {
  const logData = {
    sender: maskEmail(mail.senderMailbox),
    to: mail.to.length,
    cc: mail.cc.length,
    bcc: mail.bcc.length,
    attachments: mail.attachments.length,
    reference: mail.reference ?? null,
  };

  const token = interpretTokenResponse(deps.post(buildTokenRequest(config)), config.tenantId);
  if (!token.ok) {
    deps.log("warn", "SEND_FAIL token request", { ...logData, errorCode: token.error.code });
    return token;
  }

  const clientRequestId = deps.newRequestId();
  const error = interpretSendMailResponse(
    deps.post(buildSendMailRequest(config, mail, token.value, clientRequestId)),
    clientRequestId
  );
  if (error !== null) {
    deps.log("warn", "SEND_FAIL", { ...logData, clientRequestId, errorCode: error.code, error: error.message });
    return { ok: false, error };
  }
  deps.log("info", "SEND_OK", { ...logData, clientRequestId });
  return { ok: true, messageId: null };
}

// RFC 4122 v4 from Math.random: a correlation id for Microsoft Support, not a secret.
export function randomUuid(random: () => number = Math.random): string {
  const hex = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < 36; i++) {
    if (i === 8 || i === 13 || i === 18 || i === 23) out += "-";
    else if (i === 14) out += "4";
    else if (i === 19) out += hex[(Math.floor(random() * 16) & 0x3) | 0x8];
    else out += hex[Math.floor(random() * 16)];
  }
  return out;
}
