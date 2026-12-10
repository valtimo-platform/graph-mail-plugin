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
import { parseMailbox, parseRecipientString, splitAddresses } from "../src/recipients";

describe("parseRecipientString", () => {
  it("parses plain and named addresses", () => {
    const result = parseRecipientString('a@x.nl, B <b@y.nl>, "Doe, J" <c@z.nl>', "to");
    expect(result).toEqual({
      ok: true,
      value: [{ email: "a@x.nl" }, { email: "b@y.nl", name: "B" }, { email: "c@z.nl", name: "Doe, J" }],
    });
  });

  it("accepts a JSON array string, as the classic plugin does", () => {
    expect(parseRecipientString('["a@x.nl","b@y.nl"]', "to")).toEqual({
      ok: true,
      value: [{ email: "a@x.nl" }, { email: "b@y.nl" }],
    });
  });

  it("accepts the classic lenient array form with single quotes", () => {
    expect(parseRecipientString("['a@x.nl', 'b@y.nl']", "to")).toEqual({
      ok: true,
      value: [{ email: "a@x.nl" }, { email: "b@y.nl" }],
    });
  });

  it("accepts a list of strings from a process variable", () => {
    expect(parseRecipientString(["a@x.nl", " ", "B <b@y.nl>"], "cc")).toEqual({
      ok: true,
      value: [{ email: "a@x.nl" }, { email: "b@y.nl", name: "B" }],
    });
  });

  it("treats empty, blank and missing values as no recipients", () => {
    expect(parseRecipientString(undefined, "cc")).toEqual({ ok: true, value: [] });
    expect(parseRecipientString(null, "cc")).toEqual({ ok: true, value: [] });
    expect(parseRecipientString("  ", "cc")).toEqual({ ok: true, value: [] });
    expect(parseRecipientString(" , ,", "cc")).toEqual({ ok: true, value: [] });
  });

  it("rejects an invalid address without echoing it in full", () => {
    const result = parseRecipientString("a@x.nl, nope", "to");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INVALID_PAYLOAD");
      expect(result.error.message).toContain("'to'");
    }
  });

  it("rejects CR/LF in addresses and names", () => {
    const result = parseRecipientString("Evil\r\nBcc: x <a@x.nl>", "to");
    expect(result.ok).toBe(false);
  });

  it("rejects a non-string value", () => {
    const result = parseRecipientString(42, "to");
    expect(result.ok).toBe(false);
  });

  it("caps the number of addresses per field", () => {
    const many = Array.from({ length: 101 }, (_, i) => `u${i}@x.nl`).join(",");
    const result = parseRecipientString(many, "bcc");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toContain("max 100");
  });

  it("rejects addresses with consecutive dots or a missing TLD", () => {
    expect(parseRecipientString("a..b@x.nl", "to").ok).toBe(false);
    expect(parseRecipientString("a@localhost", "to").ok).toBe(false);
  });
});

describe("splitAddresses / parseMailbox", () => {
  it("keeps commas inside quotes and angle brackets", () => {
    expect(splitAddresses('"A, B" <a@x.nl>,c@y.nl')).toEqual(['"A, B" <a@x.nl>', "c@y.nl"]);
  });

  it("reads a bare angle address without a name", () => {
    expect(parseMailbox("<a@x.nl>")).toEqual({ email: "a@x.nl" });
  });
});
