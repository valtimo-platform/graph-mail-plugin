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

import { describe, expect, it } from "vitest";
import type { HttpPostRequest, HttpResponse } from "../src/graph";
import type { OutboundMail } from "../src/mail";
import { randomUuid, SendDependencies, sendMail } from "../src/send";
import { CONFIG } from "./fixtures";

const MAIL: OutboundMail = {
  senderMailbox: "noreply@gemeente.nl",
  to: [{ email: "a@x.nl" }],
  cc: [],
  bcc: [],
  replyTo: [],
  subject: "S",
  body: { contentType: "HTML", content: "<p>x</p>" },
  attachments: [],
  reference: "ref-7",
};

function fakeDeps(responses: HttpResponse[]) {
  const requests: HttpPostRequest[] = [];
  const logs: Array<{ level: string; message: string; data: Record<string, unknown> }> = [];
  const deps: SendDependencies = {
    post: (request) => {
      requests.push(request);
      return responses.shift()!;
    },
    newRequestId: () => "req-1",
    log: (level, message, data) => logs.push({ level, message, data }),
  };
  return { deps, requests, logs };
}

describe("sendMail", () => {
  it("fetches a token, sends the mail and returns a null message id", () => {
    const { deps, requests, logs } = fakeDeps([
      { status: 200, body: { access_token: "tok" } },
      { status: 202, body: "" },
    ]);
    expect(sendMail(deps, CONFIG, MAIL)).toEqual({ ok: true, messageId: null });
    expect(requests.map((it) => it.url)).toEqual([
      "https://login.microsoftonline.com/contoso.onmicrosoft.com/oauth2/v2.0/token",
      "https://graph.microsoft.com/v1.0/users/noreply@gemeente.nl/sendMail",
    ]);
    expect(requests[1].headers.Authorization).toBe("Bearer tok");
    expect(logs).toEqual([
      {
        level: "info",
        message: "SEND_OK",
        data: { sender: "n***@gemeente.nl", to: 1, cc: 0, bcc: 0, attachments: 0, reference: "ref-7", clientRequestId: "req-1" },
      },
    ]);
  });

  it("stops after a failed token request and never logs secrets", () => {
    const { deps, requests, logs } = fakeDeps([{ status: 401, body: { error: "invalid_client", error_description: "s3cr3t" } }]);
    const outcome = sendMail(deps, CONFIG, MAIL);
    expect(!outcome.ok && outcome.error.code).toBe("PROVIDER_AUTH_FAILED");
    expect(requests).toHaveLength(1);
    expect(JSON.stringify(logs)).not.toContain("s3cr3t");
  });

  it("reports a Graph failure", () => {
    const { deps, logs } = fakeDeps([
      { status: 200, body: { access_token: "ACCESS-TOKEN-123" } },
      { status: 404, body: { error: { code: "ErrorInvalidUser", message: "The requested user is invalid." } } },
    ]);
    const outcome = sendMail(deps, CONFIG, MAIL);
    expect(!outcome.ok && outcome.error.code).toBe("PROVIDER_REJECTED");
    expect(logs[0].level).toBe("warn");
    expect(JSON.stringify({ outcome, logs })).not.toContain("ACCESS-TOKEN-123");
  });
});

describe("randomUuid", () => {
  it("produces a version 4 UUID", () => {
    expect(randomUuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
