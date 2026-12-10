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

import { runMailConformance, runMailProvidesCheck } from "@valtimo/plugin-contracts/testing";
import { describe } from "vitest";
import manifest from "../manifest.json";
import type { GraphMailConfig } from "../src/config";
import { mailFromContract } from "../src/mail";
import { SendDependencies, sendMail } from "../src/send";

const config: GraphMailConfig = {
  tenantId: "contoso.onmicrosoft.com",
  clientId: "client-1",
  clientSecret: "secret",
  allowedSenders: ["@example.com"],
  defaultSenderMailbox: "noreply@example.com",
  graphUrl: "https://graph.microsoft.com",
};

const deps: SendDependencies = {
  post: (request) =>
    request.url.indexOf("/oauth2/") >= 0
      ? { status: 200, headers: {}, body: { access_token: "token", expires_in: 3600 } }
      : { status: 202, headers: {}, body: "" },
  newRequestId: () => "00000000-0000-4000-8000-000000000000",
  log() {},
};

describe("nl.gzac.mail@1", () => {
  runMailProvidesCheck(manifest);

  runMailConformance({
    operation: "send-rendered",
    // html and text in one mail: Graph takes one body.
    capabilities: ["multipleTo", "cc", "bcc", "replyTo", "from", "attachments", "html", "text"],
    call: (payload) => {
      const mail = mailFromContract(payload, config);
      const outcome = mail.ok ? sendMail(deps, config, mail.value) : mail;
      return outcome.ok
        ? { status: "completed", result: { messageId: outcome.messageId } }
        : { status: "error", errorCode: outcome.error.code, errorMessage: outcome.error.message };
    },
  });
});
