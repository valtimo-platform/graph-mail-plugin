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
import { decodeEntities, sanitizeHtml } from "../src/sanitize-html";

describe("sanitizeHtml", () => {
  it("keeps ordinary mail markup", () => {
    const html =
      '<table border="0" cellpadding="4" width="100%"><tr><td colspan="2" style="color: red">Hallo <b>Jan</b></td></tr></table>' +
      '<p class="x">Zie <a href="https://gemeente.nl/dossier?id=1&amp;tab=2">je dossier</a>.</p><br/><hr><center>x</center>';
    expect(sanitizeHtml(html)).toBe(
      '<table border="0" cellpadding="4" width="100%"><tr><td colspan="2" style="color: red">Hallo <b>Jan</b></td></tr></table>' +
        '<p class="x">Zie <a href="https://gemeente.nl/dossier?id=1&amp;tab=2">je dossier</a>.</p><br><hr><center>x</center>'
    );
  });

  it("drops script and style elements with their content", () => {
    expect(sanitizeHtml("a<script>alert('</div>')</script>b<STYLE>p{}</STYLE>c")).toBe("abc");
  });

  it("drops a whole document head and keeps the body", () => {
    expect(sanitizeHtml("<!DOCTYPE html><html><head><title>T</title><style>x</style></head><body><p>Hi</p></body></html>")).toBe(
      "<p>Hi</p>"
    );
  });

  it("drops event handlers and unknown attributes", () => {
    expect(sanitizeHtml('<p onclick="x()" data-x="1" ONMOUSEOVER=y id="a">t</p>')).toBe('<p id="a">t</p>');
    expect(sanitizeHtml('<img src="https://x.nl/a.png" onerror="alert(1)">')).toBe('<img src="https://x.nl/a.png">');
  });

  it("drops dangerous and relative URLs, including obfuscated ones", () => {
    expect(sanitizeHtml('<a href="javascript:alert(1)">x</a>')).toBe("<a>x</a>");
    expect(sanitizeHtml('<a href=" jav&#x09;ascript:alert(1)">x</a>')).toBe("<a>x</a>");
    expect(sanitizeHtml('<a href="&#106;avascript:alert(1)">x</a>')).toBe("<a>x</a>");
    expect(sanitizeHtml('<a href="java&Tab;script:alert(1)">x</a>')).toBe("<a>x</a>");
    expect(sanitizeHtml('<a href="/relative">x</a>')).toBe("<a>x</a>");
    expect(sanitizeHtml('<a href="mailto:a@x.nl">x</a>')).toBe('<a href="mailto:a@x.nl">x</a>');
    expect(sanitizeHtml('<a href="tel:+31201234567">x</a>')).toBe('<a href="tel:+31201234567">x</a>');
  });

  it("allows https and cid image sources only", () => {
    expect(sanitizeHtml('<img src="http://x.nl/p.gif">')).toBe("<img>");
    expect(sanitizeHtml('<img src="data:image/svg+xml;base64,AAAA">')).toBe("<img>");
    expect(sanitizeHtml('<img src="cid:logo">')).toBe('<img src="cid:logo">');
  });

  it("drops a style attribute with an external reference or obfuscation", () => {
    expect(sanitizeHtml('<p style="background:url(https://t/p.gif)">x</p>')).toBe("<p>x</p>");
    expect(sanitizeHtml('<p style="background:\\75 rl(https://t/p.gif)">x</p>')).toBe("<p>x</p>");
    expect(sanitizeHtml('<p style="background:u/**/rl(x)">x</p>')).toBe("<p>x</p>");
    expect(sanitizeHtml('<p style="background:&#x75;rl(x)">x</p>')).toBe("<p>x</p>");
  });

  it("strips unknown tags but keeps their text", () => {
    expect(sanitizeHtml("<font color=red>x</font><form action=y><input>z</form>")).toBe("xz");
  });

  it("drops comments, including conditional ones", () => {
    expect(sanitizeHtml("a<!-- <script>x</script> -->b<!--[if mso]><p>o</p><![endif]-->c")).toBe("abc");
  });

  it("escapes a stray '<' and re-escapes attribute values", () => {
    expect(sanitizeHtml("1 < 2 <3")).toBe("1 &lt; 2 &lt;3");
    expect(sanitizeHtml('<p title="a &quot;b&quot; <c>">x</p>')).toBe('<p title="a &quot;b&quot; &lt;c&gt;">x</p>');
  });

  it("does not let a quote in an unquoted value smuggle an attribute", () => {
    expect(sanitizeHtml('<p title=x"y onclick=alert(1) z="w">t</p>')).toBe('<p title="x&quot;y">t</p>');
    expect(sanitizeHtml('<p title=x"y onclick=alert(1) z="w>t</p>')).toBe("");
  });

  it("keeps '>' inside quoted attribute values inside the tag", () => {
    expect(sanitizeHtml('<p title="a>b" onclick="x">t</p>')).toBe('<p title="a&gt;b">t</p>');
  });

  it("drops an unterminated tag and what follows", () => {
    expect(sanitizeHtml('ok<img src="https://x" onerror="y"')).toBe("ok");
  });

  it("drops svg and iframe elements entirely", () => {
    expect(sanitizeHtml('a<svg><a xlink:href="javascript:x">y</a></svg>b<iframe src="https://x">z</iframe>c')).toBe("abc");
  });

  it("closes only allowed, non-void tags", () => {
    expect(sanitizeHtml("<div>x</div></br></script></font>")).toBe("<div>x</div>");
  });
});

describe("decodeEntities", () => {
  it("decodes numeric and the common named entities", () => {
    expect(decodeEntities("&#106;&#x61;&amp;&lt;&colon;&unknown;")).toBe("ja&<:&unknown;");
  });
});
