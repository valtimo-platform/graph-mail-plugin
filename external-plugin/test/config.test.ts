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
import { readConfiguration } from "../src/config";

const RAW = {
  tenantId: "contoso.onmicrosoft.com",
  clientId: "client-1",
  clientSecret: "secret",
  allowedSenders: "noreply@gemeente.nl, @zaken.gemeente.nl",
};

describe("readConfiguration", () => {
  it("reads a minimal configuration with the Microsoft Graph URL", () => {
    expect(readConfiguration(RAW)).toEqual({
      ok: true,
      value: {
        tenantId: "contoso.onmicrosoft.com",
        clientId: "client-1",
        clientSecret: "secret",
        allowedSenders: ["noreply@gemeente.nl", "@zaken.gemeente.nl"],
        defaultSenderMailbox: undefined,
        graphUrl: "https://graph.microsoft.com",
      },
    });
  });

  it("uses a configured Graph API URL", () => {
    const result = readConfiguration({ ...RAW, baseUrl: "https://gateway.gemeente.nl/graph/" });
    expect(result.ok && result.value.graphUrl).toBe("https://gateway.gemeente.nl/graph");
  });

  it("rejects an unusable Graph API URL, tenant or missing allowlist", () => {
    for (const raw of [
      { ...RAW, baseUrl: "http://gateway.gemeente.nl" },
      { ...RAW, tenantId: "a/b" },
      { ...RAW, tenantId: "" },
      { ...RAW, clientSecret: " " },
      { ...RAW, allowedSenders: " , " },
      { ...RAW, defaultSenderMailbox: "nope" },
    ]) {
      const result = readConfiguration(raw);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("INVALID_CONFIGURATION");
    }
  });

  it("never quotes the client secret in an error", () => {
    const result = readConfiguration({ ...RAW, tenantId: "a/b", clientSecret: "TOPSECRET" });
    expect(JSON.stringify(result)).not.toContain("TOPSECRET");
  });
});
