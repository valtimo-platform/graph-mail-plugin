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

import { failure, Result, success } from "./errors";
import { isValidEmail, isValidTenantId, normaliseBaseUrl, parseList } from "./validation";

export const DEFAULT_GRAPH_URL = "https://graph.microsoft.com";
export const TOKEN_BASE_URL = "https://login.microsoftonline.com";
// The scope names the Graph resource, also when baseUrl points at a gateway in front of it.
export const GRAPH_SCOPE = `${DEFAULT_GRAPH_URL}/.default`;

export interface GraphMailConfig {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  allowedSenders: string[];
  defaultSenderMailbox?: string;
  graphUrl: string;
}

function optionalString(raw: Record<string, unknown>, key: string): string | undefined {
  const value = raw[key];
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function invalid(message: string): Result<GraphMailConfig> {
  return failure("INVALID_CONFIGURATION", `${message} — check the Microsoft Graph Mail plugin configuration`);
}

export function readConfiguration(raw: Record<string, unknown>): Result<GraphMailConfig> {
  // Not trimmed, as in the classic plugin.
  const tenantId = typeof raw.tenantId === "string" ? raw.tenantId : "";
  const clientId = typeof raw.clientId === "string" ? raw.clientId : "";
  const clientSecret = typeof raw.clientSecret === "string" ? raw.clientSecret : "";
  if (tenantId.trim().length === 0) return invalid("Property 'tenantId' is not configured");
  if (!isValidTenantId(tenantId)) {
    return invalid(
      "Property 'tenantId' is not a usable tenant identifier: expected a directory GUID, a verified domain such as " +
        "'contoso.onmicrosoft.com', or 'organizations'"
    );
  }
  if (clientId.trim().length === 0) return invalid("Property 'clientId' is not configured");
  if (clientSecret.trim().length === 0) return invalid("Property 'clientSecret' is not configured");

  const allowedSenders = parseList(optionalString(raw, "allowedSenders"));
  if (allowedSenders.length === 0) {
    return invalid("Property 'allowedSenders' is not configured — the sender allowlist is required");
  }

  const defaultSenderMailbox = optionalString(raw, "defaultSenderMailbox");
  if (defaultSenderMailbox !== undefined && !isValidEmail(defaultSenderMailbox)) {
    return invalid("Property 'defaultSenderMailbox' is not a valid email address");
  }

  const baseUrl = optionalString(raw, "baseUrl");
  let graphUrl = DEFAULT_GRAPH_URL;
  if (baseUrl !== undefined) {
    const normalised = normaliseBaseUrl(baseUrl);
    if (normalised === null) {
      return invalid(
        "Property 'baseUrl' is not a usable URL: expected an https URL such as 'https://gateway.example.nl/graph', " +
          "without user info, query or fragment"
      );
    }
    graphUrl = normalised;
  }

  return success({ tenantId, clientId, clientSecret, allowedSenders, defaultSenderMailbox, graphUrl });
}
