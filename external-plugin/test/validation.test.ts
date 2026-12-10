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
import { isSenderAllowed, isValidTenantId, maskEmail, maskEmailsInText, normaliseBaseUrl, parseList } from "../src/validation";

describe("isSenderAllowed", () => {
  const allowlist = ["noreply@gemeente.nl", "@zaken.gemeente.nl"];

  it("matches full addresses case-insensitively", () => {
    expect(isSenderAllowed("NoReply@Gemeente.nl", allowlist)).toBe(true);
  });

  it("matches a domain entry only on the sender's own domain", () => {
    expect(isSenderAllowed("team@zaken.gemeente.nl", allowlist)).toBe(true);
    expect(isSenderAllowed("team@sub.zaken.gemeente.nl", allowlist)).toBe(false);
    expect(isSenderAllowed("other@gemeente.nl", allowlist)).toBe(false);
  });

  it("denies everything with an empty list or one-character entries", () => {
    expect(isSenderAllowed("noreply@gemeente.nl", [])).toBe(false);
    expect(isSenderAllowed("noreply@gemeente.nl", ["@"])).toBe(false);
  });
});

describe("isValidTenantId", () => {
  it("accepts a GUID, a domain and an alias", () => {
    expect(isValidTenantId("72f988bf-86f1-41af-91ab-2d7cd011db47")).toBe(true);
    expect(isValidTenantId("contoso.onmicrosoft.com")).toBe(true);
    expect(isValidTenantId("organizations")).toBe(true);
  });

  it("rejects values that would reshape the token URL", () => {
    for (const value of ["", " ", "a/b", "a?b", "a#b", "a\\b", "a@b", "a b"]) {
      expect(isValidTenantId(value)).toBe(false);
    }
  });
});

describe("normaliseBaseUrl", () => {
  it("normalises like the classic plugin", () => {
    expect(normaliseBaseUrl("https://gateway.example.nl//graph/")).toBe("https://gateway.example.nl/graph");
    expect(normaliseBaseUrl(" https://graph.microsoft.com ")).toBe("https://graph.microsoft.com");
    expect(normaliseBaseUrl("https://gw.example.nl:8443/graph")).toBe("https://gw.example.nl:8443/graph");
  });

  it("rejects http, user info, query and fragment", () => {
    for (const value of [
      "http://graph.microsoft.com",
      "https://user:pw@gw.example.nl",
      "https://gw.example.nl/graph?x=1",
      "https://gw.example.nl/graph#x",
      "https://",
      "graph.microsoft.com",
    ]) {
      expect(normaliseBaseUrl(value)).toBeNull();
    }
  });
});

describe("parseList / masking", () => {
  it("splits comma lists and the classic array string", () => {
    expect(parseList(" a@x.nl , @y.nl ,")).toEqual(["a@x.nl", "@y.nl"]);
    expect(parseList('["a@x.nl","b@x.nl"]')).toEqual(["a@x.nl", "b@x.nl"]);
  });

  it("masks the local part", () => {
    expect(maskEmail("foo.bar@example.com")).toBe("f***@example.com");
    expect(maskEmailsInText("mailbox foo@example.com not found")).toBe("mailbox f***@example.com not found");
  });
});
