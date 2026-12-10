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
import { buildSendMailRequest, buildTokenRequest, interpretSendMailResponse, interpretTokenResponse } from "../src/graph";
import type { OutboundMail } from "../src/mail";
import { CONFIG } from "./fixtures";

const MAIL: OutboundMail = {
  senderMailbox: "noreply@gemeente.nl",
  to: [{ email: "a@x.nl", name: "A" }],
  cc: [],
  bcc: [{ email: "b@x.nl" }],
  replyTo: [],
  subject: "S",
  body: { contentType: "HTML", content: "<p>x</p>" },
  attachments: [{ name: "a.txt", contentType: "text/plain", contentBytes: "YQ==" }],
};

describe("buildTokenRequest", () => {
  it("posts a form-encoded client-credentials request for the Graph scope", () => {
    const request = buildTokenRequest(CONFIG);
    expect(request.url).toBe("https://login.microsoftonline.com/contoso.onmicrosoft.com/oauth2/v2.0/token");
    expect(request.headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
    expect(request.body).toBe(
      "grant_type=client_credentials&client_id=client-1&client_secret=s3cr3t%26%3D%2B" +
        "&scope=https%3A%2F%2Fgraph.microsoft.com%2F.default"
    );
  });
});

describe("interpretTokenResponse", () => {
  it("returns the access token", () => {
    expect(interpretTokenResponse({ status: 200, body: { access_token: "tok", expires_in: 3599 } }, "t")).toEqual({
      ok: true,
      value: "tok",
    });
  });

  it("maps 400/401 to PROVIDER_AUTH_FAILED with the OAuth code but not the description", () => {
    const result = interpretTokenResponse(
      {
        status: 401,
        body: { error: "invalid_client", error_description: "AADSTS7000215: secret s3cr3t is wrong", error_codes: [7000215] },
      },
      "t"
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("PROVIDER_AUTH_FAILED");
      expect(result.error.message).toContain("invalid_client AADSTS7000215");
      expect(result.error.message).not.toContain("s3cr3t");
    }
    const badRequest = interpretTokenResponse({ status: 400, body: { error: "invalid_request", error_description: "x" } }, "t");
    expect(!badRequest.ok && badRequest.error.code).toBe("PROVIDER_AUTH_FAILED");
  });

  it("maps 429, 5xx and network failures to PROVIDER_UNAVAILABLE", () => {
    for (const response of [
      { status: 429, body: "" },
      { status: 503, body: "" },
      { status: 502, body: { error: "http_request failed: getaddrinfo ENOTFOUND" } },
    ]) {
      const result = interpretTokenResponse(response, "t");
      expect(!result.ok && result.error.code).toBe("PROVIDER_UNAVAILABLE");
    }
  });

  it("maps a host refusal and other 4xx to PROVIDER_REJECTED", () => {
    const refused = interpretTokenResponse({ status: 400, body: { error: "Origin not in the egress allowlist" } }, "t");
    expect(!refused.ok && refused.error.code).toBe("PROVIDER_REJECTED");
    expect(!refused.ok && refused.error.message).toContain("egress allowlist");
    const forbidden = interpretTokenResponse({ status: 403, body: {} }, "t");
    expect(!forbidden.ok && forbidden.error.code).toBe("PROVIDER_REJECTED");
  });

  it("treats a 200 without a token as an auth failure", () => {
    const result = interpretTokenResponse({ status: 200, body: {} }, "t");
    expect(!result.ok && result.error.code).toBe("PROVIDER_AUTH_FAILED");
  });
});

describe("buildSendMailRequest", () => {
  it("mirrors the classic inline sendMail request", () => {
    const request = buildSendMailRequest(CONFIG, MAIL, "tok", "req-1");
    expect(request.url).toBe("https://graph.microsoft.com/v1.0/users/noreply@gemeente.nl/sendMail");
    expect(request.headers).toEqual({
      Authorization: "Bearer tok",
      "Content-Type": "application/json",
      "client-request-id": "req-1",
    });
    expect(JSON.parse(request.body)).toEqual({
      message: {
        subject: "S",
        body: { contentType: "HTML", content: "<p>x</p>" },
        toRecipients: [{ emailAddress: { address: "a@x.nl", name: "A" } }],
        bccRecipients: [{ emailAddress: { address: "b@x.nl" } }],
        attachments: [
          { "@odata.type": "#microsoft.graph.fileAttachment", name: "a.txt", contentType: "text/plain", contentBytes: "YQ==" },
        ],
      },
      saveToSentItems: true,
    });
  });

  it("uses the configured Graph API URL", () => {
    const request = buildSendMailRequest({ ...CONFIG, graphUrl: "https://gw.gemeente.nl/graph" }, MAIL, "tok", "r");
    expect(request.url).toBe("https://gw.gemeente.nl/graph/v1.0/users/noreply@gemeente.nl/sendMail");
  });
});

describe("interpretSendMailResponse", () => {
  const graphError = (code: string, message: string) => ({ error: { code, message } });

  it("accepts 202", () => {
    expect(interpretSendMailResponse({ status: 202, body: "" }, "r")).toBeNull();
  });

  it("maps 401/403 to PROVIDER_AUTH_FAILED with the Graph code", () => {
    const error = interpretSendMailResponse(
      { status: 403, headers: { "request-id": "g-1" }, body: graphError("ErrorAccessDenied", "Access is denied.") },
      "r"
    );
    expect(error?.code).toBe("PROVIDER_AUTH_FAILED");
    expect(error?.message).toContain("ErrorAccessDenied: Access is denied.");
    expect(error?.message).toContain("graph-request-id=g-1");
    expect(interpretSendMailResponse({ status: 401, body: "" }, "r")?.code).toBe("PROVIDER_AUTH_FAILED");
  });

  it("maps other 4xx to PROVIDER_REJECTED with a masked Graph message, not the body", () => {
    const error = interpretSendMailResponse(
      { status: 400, body: { ...graphError("ErrorInvalidRecipients", "Invalid recipient jan.burger@example.nl"), echo: "BODY" } },
      "r"
    );
    expect(error?.code).toBe("PROVIDER_REJECTED");
    expect(error?.message).toContain("ErrorInvalidRecipients");
    expect(error?.message).toContain("j***@example.nl");
    expect(error?.message).not.toContain("BODY");
    expect(interpretSendMailResponse({ status: 404, body: graphError("ErrorInvalidUser", "x") }, "r")?.code).toBe(
      "PROVIDER_REJECTED"
    );
  });

  it("maps 429, 5xx and network failures to PROVIDER_UNAVAILABLE", () => {
    const throttled = interpretSendMailResponse({ status: 429, headers: { "Retry-After": "30" }, body: "" }, "r");
    expect(throttled?.code).toBe("PROVIDER_UNAVAILABLE");
    expect(throttled?.message).toContain("retry after 30");
    expect(interpretSendMailResponse({ status: 503, body: "<html>" }, "r")?.code).toBe("PROVIDER_UNAVAILABLE");
    const network = interpretSendMailResponse({ status: 502, body: { error: "http_request failed: socket hang up" } }, "r");
    expect(network?.code).toBe("PROVIDER_UNAVAILABLE");
    expect(network?.message).toContain("may have been sent");
  });
});
