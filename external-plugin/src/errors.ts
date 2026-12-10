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

export type MailErrorCode =
  | "UNSUPPORTED_FIELD"
  | "INVALID_PAYLOAD"
  | "INVALID_CONFIGURATION"
  | "PROVIDER_AUTH_FAILED"
  | "PROVIDER_REJECTED"
  | "PROVIDER_UNAVAILABLE";

export interface MailError {
  code: MailErrorCode;
  message: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: MailError };

export function success<T>(value: T): Result<T> {
  return { ok: true, value };
}

export function failure<T = never>(code: MailErrorCode, message: string): Result<T> {
  return { ok: false, error: { code, message } };
}

export function unsupported<T = never>(field: string): Result<T> {
  return failure("UNSUPPORTED_FIELD", `Microsoft Graph Mail does not support ${field}`);
}
