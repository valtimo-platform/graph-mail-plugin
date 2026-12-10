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

// Mirrors GraphMailValidation.kt of the classic plugin.

const EMAIL_REGEX = /^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9][a-zA-Z0-9.\-]*\.[a-zA-Z]{2,}$/;
const EMAIL_IN_TEXT_REGEX = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9][a-zA-Z0-9.\-]*\.[a-zA-Z]{2,}/g;
const TENANT_STRUCTURAL_CHARS = ["/", "?", "#", "\\", "@"];

export function isValidEmail(value: string): boolean {
  return value.length <= 254 && value.indexOf("..") < 0 && EMAIL_REGEX.test(value);
}

export function containsControlChars(value: string | undefined | null): boolean {
  return value != null && /[\r\n]/.test(value);
}

export function isValidTenantId(value: string): boolean {
  if (value.trim().length === 0 || value.length > 253) return false;
  if (/\s/.test(value)) return false;
  return !TENANT_STRUCTURAL_CHARS.some((c) => value.indexOf(c) >= 0);
}

/**
 * The Graph API URL normalised as the classic plugin does (doubled slashes collapsed, trailing slash dropped),
 * or null when it is not an https URL with a host and at most a path.
 */
export function normaliseBaseUrl(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) return null;
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return null;
  const match = /^https:\/\/([^/?#@]+)(\/[^?#]*)?$/i.exec(trimmed);
  if (!match) return null;
  const authority = match[1];
  if (!/^[a-zA-Z0-9.\-]+(:[0-9]{1,5})?$/.test(authority) && !/^\[[0-9a-fA-F:.]+\](:[0-9]{1,5})?$/.test(authority)) {
    return null;
  }
  const path = (match[2] ?? "").replace(/\/{2,}/g, "/").replace(/\/+$/, "");
  return `https://${authority}${path}`;
}

export function parseList(value: string | undefined | null): string[] {
  if (value == null) return [];
  const trimmed = value.trim();
  if (trimmed.length === 0) return [];
  const inner = trimmed.startsWith("[") ? trimmed.replace(/^\[/, "").replace(/\]$/, "") : trimmed;
  return inner
    .split(",")
    .map((it) => stripQuotes(it.trim()).trim())
    .filter((it) => it.length > 0);
}

function stripQuotes(value: string): string {
  if (value.length >= 2 && ((value[0] === '"' && value[value.length - 1] === '"') || (value[0] === "'" && value[value.length - 1] === "'"))) {
    return value.slice(1, -1);
  }
  return value;
}

/** Deny by default: a full address or an "@domain" entry, case-insensitive; an empty list allows nothing. */
export function isSenderAllowed(sender: string, allowlist: string[]): boolean {
  const normalisedSender = sender.trim().toLowerCase();
  const at = normalisedSender.indexOf("@");
  if (at <= 0) return false;
  return allowlist.some((entry) => {
    const normalisedEntry = entry.trim().toLowerCase();
    if (normalisedEntry.length < 2) return false;
    if (normalisedEntry.startsWith("@")) return normalisedSender.substring(at) === normalisedEntry;
    return normalisedSender === normalisedEntry;
  });
}

export function maskEmail(address: string): string {
  const at = address.indexOf("@");
  if (at <= 0) return "***";
  return `${address[0]}***${address.substring(at)}`;
}

export function maskEmailsInText(text: string): string {
  return text.replace(EMAIL_IN_TEXT_REGEX, (it) => maskEmail(it));
}
