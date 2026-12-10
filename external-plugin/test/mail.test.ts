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
import { attachmentContentType, attachmentFileName, mailFromAction, mailFromContract } from "../src/mail";
import { CONFIG, CONFIG_WITH_DEFAULT } from "./fixtures";

const PAYLOAD = {
  to: [{ email: "burger@example.nl", name: "Jan Burger" }],
  from: { email: "noreply@gemeente.nl" },
  subject: "Je aanvraag",
  html: "<p>Hallo</p><script>x</script>",
};

function errorOf(result: { ok: boolean; error?: { code: string; message: string } }) {
  expect(result.ok).toBe(false);
  return result.error!;
}

describe("mailFromContract", () => {
  it("builds a sanitised HTML mail", () => {
    const result = mailFromContract({ ...PAYLOAD, cc: [{ email: "cc@example.nl" }], reference: "ref-1" }, CONFIG);
    expect(result).toEqual({
      ok: true,
      value: {
        senderMailbox: "noreply@gemeente.nl",
        to: [{ email: "burger@example.nl", name: "Jan Burger" }],
        cc: [{ email: "cc@example.nl" }],
        bcc: [],
        replyTo: [],
        subject: "Je aanvraag",
        body: { contentType: "HTML", content: "<p>Hallo</p>" },
        attachments: [],
        reference: "ref-1",
      },
    });
  });

  it("sends text-only mail as a Text body, unsanitised", () => {
    const { html: _html, ...rest } = PAYLOAD;
    const result = mailFromContract({ ...rest, text: "a < b" }, CONFIG);
    expect(result.ok && result.value.body).toEqual({ contentType: "Text", content: "a < b" });
  });

  it("refuses text next to html as unsupported", () => {
    expect(errorOf(mailFromContract({ ...PAYLOAD, text: "x" }, CONFIG))).toEqual({
      code: "UNSUPPORTED_FIELD",
      message: "Microsoft Graph Mail does not support text next to html",
    });
  });

  it("ignores from.name: Graph uses the mailbox's own display name", () => {
    const withName = mailFromContract({ ...PAYLOAD, from: { email: "noreply@gemeente.nl", name: "Gemeente" } }, CONFIG);
    expect(withName).toEqual(mailFromContract(PAYLOAD, CONFIG));
    expect(withName.ok && withName.value.senderMailbox).toBe("noreply@gemeente.nl");
  });

  it("refuses a sender that is not on the allowlist", () => {
    const error = errorOf(mailFromContract({ ...PAYLOAD, from: { email: "ceo@gemeente.nl" } }, CONFIG));
    expect(error.code).toBe("INVALID_PAYLOAD");
    expect(error.message).toContain("allowedSenders");
  });

  it("accepts a sender on an allowed domain", () => {
    const result = mailFromContract({ ...PAYLOAD, from: { email: "team@zaken.gemeente.nl" } }, CONFIG);
    expect(result.ok && result.value.senderMailbox).toBe("team@zaken.gemeente.nl");
  });

  it("falls back to the default sender mailbox, and requires one without from", () => {
    const { from: _from, ...rest } = PAYLOAD;
    const withDefault = mailFromContract(rest, CONFIG_WITH_DEFAULT);
    expect(withDefault.ok && withDefault.value.senderMailbox).toBe("noreply@gemeente.nl");
    expect(errorOf(mailFromContract(rest, CONFIG)).code).toBe("INVALID_PAYLOAD");
  });

  it("refuses a blank subject, line breaks, and a subject over the contract maximum", () => {
    expect(errorOf(mailFromContract({ ...PAYLOAD, subject: " " }, CONFIG)).code).toBe("INVALID_PAYLOAD");
    expect(errorOf(mailFromContract({ ...PAYLOAD, subject: "a\r\nBcc: x" }, CONFIG)).code).toBe("INVALID_PAYLOAD");
    expect(mailFromContract({ ...PAYLOAD, subject: "x".repeat(998) }, CONFIG).ok).toBe(true);
    expect(errorOf(mailFromContract({ ...PAYLOAD, subject: "x".repeat(999) }, CONFIG)).message).toContain("998");
  });

  it("answers UNSUPPORTED_FIELD for a field the contract does not define", () => {
    const to = [{ email: "a@example.com", role: "x" }];
    const attachments = [{ filename: "a.txt", contentBase64: "YQ==", disposition: "inline" }];
    expect(errorOf(mailFromContract({ ...PAYLOAD, priority: "high" }, CONFIG)).code).toBe("UNSUPPORTED_FIELD");
    expect(errorOf(mailFromContract({ ...PAYLOAD, to }, CONFIG)).code).toBe("UNSUPPORTED_FIELD");
    expect(errorOf(mailFromContract({ ...PAYLOAD, attachments }, CONFIG)).code).toBe("UNSUPPORTED_FIELD");
  });

  it("requires html or text, and refuses html that sanitises to nothing", () => {
    const { html: _html, ...rest } = PAYLOAD;
    expect(errorOf(mailFromContract(rest, CONFIG)).code).toBe("INVALID_PAYLOAD");
    expect(errorOf(mailFromContract({ ...PAYLOAD, html: "<script>x</script>" }, CONFIG)).message).toContain("sanitisation");
  });

  it("refuses unknown fields and malformed recipients", () => {
    expect(errorOf(mailFromContract({ ...PAYLOAD, templateId: "x" }, CONFIG)).message).toContain("templateId");
    expect(errorOf(mailFromContract({ ...PAYLOAD, to: [] }, CONFIG)).code).toBe("INVALID_PAYLOAD");
    expect(errorOf(mailFromContract({ ...PAYLOAD, to: [{ email: "nope" }] }, CONFIG)).code).toBe("INVALID_PAYLOAD");
    expect(errorOf(mailFromContract({ ...PAYLOAD, to: "a@x.nl" }, CONFIG)).code).toBe("INVALID_PAYLOAD");
    expect(errorOf(mailFromContract("nope", CONFIG)).code).toBe("INVALID_PAYLOAD");
  });

  it("maps base64 attachments to file attachments", () => {
    const result = mailFromContract(
      { ...PAYLOAD, attachments: [{ filename: " brief.pdf ", contentType: "application/pdf", contentBase64: "JVBE\nRi0x" }] },
      CONFIG
    );
    expect(result.ok && result.value.attachments).toEqual([
      { name: "brief.pdf", contentType: "application/pdf", contentBytes: "JVBERi0x" },
    ]);
  });

  it("refuses invalid base64 and more than five attachments", () => {
    const one = { filename: "a.txt", contentBase64: "YQ==" };
    expect(errorOf(mailFromContract({ ...PAYLOAD, attachments: [{ ...one, contentBase64: "not base64!" }] }, CONFIG)).code).toBe(
      "INVALID_PAYLOAD"
    );
    expect(errorOf(mailFromContract({ ...PAYLOAD, attachments: Array(6).fill(one) }, CONFIG)).message).toContain("max 5");
  });

  it("caps to/cc/bcc together at 200", () => {
    const fifty = (p: string) => Array.from({ length: 50 }, (_, i) => ({ email: `${p}${i}@x.nl` }));
    const ok = mailFromContract({ ...PAYLOAD, to: fifty("t"), cc: fifty("c"), bcc: fifty("b"), replyTo: fifty("r") }, CONFIG);
    expect(ok.ok).toBe(true);
  });
});

describe("mailFromAction", () => {
  const PROPS = {
    senderMailbox: "noreply@gemeente.nl",
    to: "a@x.nl, B <b@y.nl>",
    cc: "",
    bcc: "c@z.nl",
    replyTo: "balie@gemeente.nl",
    subject: "Onderwerp",
    content: "<p onclick='x'>Body</p>",
  };

  it("builds the mail from flat strings", () => {
    const result = mailFromAction(PROPS, CONFIG);
    expect(result).toEqual({
      ok: true,
      value: {
        senderMailbox: "noreply@gemeente.nl",
        to: [{ email: "a@x.nl" }, { email: "b@y.nl", name: "B" }],
        cc: [],
        bcc: [{ email: "c@z.nl" }],
        replyTo: [{ email: "balie@gemeente.nl" }],
        subject: "Onderwerp",
        body: { contentType: "HTML", content: "<p>Body</p>" },
        attachments: [],
        reference: undefined,
      },
    });
  });

  it("requires to, content and an allowed sender", () => {
    expect(errorOf(mailFromAction({ ...PROPS, to: "" }, CONFIG)).message).toContain("recipient");
    expect(errorOf(mailFromAction({ ...PROPS, content: undefined }, CONFIG)).message).toContain("content");
    expect(errorOf(mailFromAction({ ...PROPS, senderMailbox: "x@evil.nl" }, CONFIG)).code).toBe("INVALID_PAYLOAD");
    expect(errorOf(mailFromAction({ ...PROPS, senderMailbox: "" }, CONFIG)).message).toContain("senderMailbox");
  });

  it("uses the default sender mailbox when senderMailbox is empty", () => {
    const result = mailFromAction({ ...PROPS, senderMailbox: " " }, CONFIG_WITH_DEFAULT);
    expect(result.ok && result.value.senderMailbox).toBe("noreply@gemeente.nl");
  });
});

describe("attachment metadata", () => {
  it("trims long names but keeps the extension", () => {
    const result = attachmentFileName(`${"a".repeat(300)}.pdf`);
    expect(result.ok && result.value.length).toBe(255);
    expect(result.ok && result.value.endsWith(".pdf")).toBe(true);
  });

  it("refuses blank names and names with CR/LF", () => {
    expect(attachmentFileName(" ").ok).toBe(false);
    expect(attachmentFileName("a\nb.txt").ok).toBe(false);
  });

  it("replaces an unusable content type", () => {
    expect(attachmentContentType(undefined)).toBe("application/octet-stream");
    expect(attachmentContentType("pdf")).toBe("application/octet-stream");
    expect(attachmentContentType("text/plain; charset=utf-8")).toBe("text/plain; charset=utf-8");
  });
});
