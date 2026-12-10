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

/**
 * A small allowlist sanitiser for mail HTML, modelled on the jsoup safelist of the classic plugin (Safelist.relaxed()
 * plus its email additions). It does not build a DOM: every tag is re-serialised from its parsed name and allowed
 * attributes, attribute values are entity-decoded, checked and re-escaped, and every '<' that does not start a tag is
 * escaped. Unknown tags are dropped but their text is kept; script-like elements are dropped with their content.
 */

const ALLOWED_TAGS = new Set([
  "a", "b", "blockquote", "br", "caption", "center", "cite", "code", "col", "colgroup", "dd", "div", "dl", "dt", "em",
  "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "li", "ol", "p", "pre", "q", "small", "span", "strike",
  "strong", "sub", "sup", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "u", "ul",
]);

const DROPPED_WITH_CONTENT = new Set([
  "script", "style", "head", "title", "template", "noscript", "iframe", "object", "embed", "applet", "svg", "math",
  "xml", "textarea", "select",
]);

const GLOBAL_ATTRIBUTES = new Set(["style", "class", "id", "title", "align", "bgcolor", "valign"]);

const TAG_ATTRIBUTES: Record<string, string[]> = {
  a: ["href", "title"],
  blockquote: ["cite"],
  col: ["span", "width"],
  colgroup: ["span", "width"],
  img: ["align", "alt", "height", "src", "title", "width"],
  ol: ["start", "type"],
  q: ["cite"],
  table: ["summary", "width", "border", "cellpadding", "cellspacing"],
  td: ["abbr", "axis", "colspan", "rowspan", "width"],
  th: ["abbr", "axis", "colspan", "rowspan", "scope", "width"],
  ul: ["type"],
};

// No http for img src: the classic plugin refuses plaintext fetches when a message is opened.
const PROTOCOLS: Record<string, string[]> = {
  "a.href": ["ftp", "http", "https", "mailto", "tel"],
  "blockquote.cite": ["http", "https"],
  "q.cite": ["http", "https"],
  "img.src": ["https", "cid"],
};

const VOID_TAGS = new Set(["br", "col", "hr", "img"]);

// Same as the classic plugin: url(), @import, expression(), javascript:, escapes and comments drop the whole style.
const CSS_EXTERNAL_REF_REGEX = /(url\s*\(|@import|expression\s*\(|javascript\s*:|\\|\/\*)/i;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", colon: ":", tab: "\t", newline: "\n",
};

export function sanitizeHtml(html: string): string {
  const out: string[] = [];
  const n = html.length;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt < 0) {
      out.push(html.slice(i));
      break;
    }
    out.push(html.slice(i, lt));
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    if (html.startsWith("<!", lt) || html.startsWith("<?", lt)) {
      const end = html.indexOf(">", lt);
      i = end < 0 ? n : end + 1;
      continue;
    }
    const nameMatch = /^<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)/.exec(html.slice(lt, lt + 70));
    if (!nameMatch) {
      out.push("&lt;");
      i = lt + 1;
      continue;
    }
    const closing = nameMatch[1] === "/";
    const name = nameMatch[2].toLowerCase();
    const attributesStart = lt + nameMatch[0].length;
    const tagEnd = findTagEnd(html, attributesStart);
    if (tagEnd < 0) break;
    i = tagEnd + 1;

    if (closing) {
      if (ALLOWED_TAGS.has(name) && !VOID_TAGS.has(name)) out.push(`</${name}>`);
      continue;
    }
    if (DROPPED_WITH_CONTENT.has(name)) {
      i = skipElement(html, name, i);
      continue;
    }
    if (!ALLOWED_TAGS.has(name)) continue;
    out.push(`<${name}${serialiseAttributes(name, parseAttributes(html.slice(attributesStart, tagEnd)))}>`);
  }
  return out.join("");
}

// Index of the '>' closing the tag, ignoring '>' inside quoted attribute values; -1 when unterminated.
function findTagEnd(html: string, from: number): number {
  let quote: string | null = null;
  let afterEquals = false;
  for (let j = from; j < html.length; j++) {
    const c = html[j];
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if ((c === '"' || c === "'") && afterEquals) {
      quote = c;
      afterEquals = false;
      continue;
    }
    if (c === ">") return j;
    if (c === "=") afterEquals = true;
    else if (!/\s/.test(c)) afterEquals = false;
  }
  return -1;
}

function skipElement(html: string, name: string, from: number): number {
  const closing = new RegExp(`</${name}[\\s/>]`, "i");
  const rest = html.slice(from);
  const match = closing.exec(rest);
  if (!match) return html.length;
  const end = html.indexOf(">", from + match.index);
  return end < 0 ? html.length : end + 1;
}

export function parseAttributes(raw: string): Array<[string, string]> {
  const attributes: Array<[string, string]> = [];
  const n = raw.length;
  let i = 0;
  while (i < n) {
    while (i < n && (/\s/.test(raw[i]) || raw[i] === "/")) i++;
    if (i >= n) break;
    let nameEnd = i;
    while (nameEnd < n && !/[\s/>=]/.test(raw[nameEnd])) nameEnd++;
    if (nameEnd === i) nameEnd = i + 1;
    const name = raw.slice(i, nameEnd).toLowerCase();
    i = nameEnd;
    while (i < n && /\s/.test(raw[i])) i++;
    let value = "";
    if (raw[i] === "=") {
      i++;
      while (i < n && /\s/.test(raw[i])) i++;
      const q = raw[i];
      if (q === '"' || q === "'") {
        const end = raw.indexOf(q, i + 1);
        value = raw.slice(i + 1, end < 0 ? n : end);
        i = end < 0 ? n : end + 1;
      } else {
        let end = i;
        while (end < n && !/\s/.test(raw[end])) end++;
        value = raw.slice(i, end);
        i = end;
      }
    }
    if (!attributes.some(([existing]) => existing === name)) attributes.push([name, decodeEntities(value)]);
  }
  return attributes;
}

function serialiseAttributes(tag: string, attributes: Array<[string, string]>): string {
  const allowed = TAG_ATTRIBUTES[tag] ?? [];
  let out = "";
  for (const [name, value] of attributes) {
    if (!GLOBAL_ATTRIBUTES.has(name) && allowed.indexOf(name) < 0) continue;
    const protocols = PROTOCOLS[`${tag}.${name}`];
    if (protocols && !hasAllowedProtocol(value, protocols)) continue;
    if (name === "style" && CSS_EXTERNAL_REF_REGEX.test(value)) continue;
    out += ` ${name}="${escapeAttribute(value)}"`;
  }
  return out;
}

// A relative URL has no protocol and is dropped, as jsoup does without a base URI.
function hasAllowedProtocol(value: string, protocols: string[]): boolean {
  const compact = value.replace(/[\u0000- \u007f]/g, "").toLowerCase();
  const scheme = /^([a-z][a-z0-9+.\-]*):/.exec(compact);
  return scheme !== null && protocols.indexOf(scheme[1]) >= 0;
}

export function decodeEntities(value: string): string {
  return value.replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);?/g, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!isFinite(code) || code <= 0 || code > 0x10ffff) return "�";
      return String.fromCodePoint(code);
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    return named !== undefined && (whole.endsWith(";") || ["amp", "lt", "gt", "quot"].indexOf(body) >= 0) ? named : whole;
  });
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
