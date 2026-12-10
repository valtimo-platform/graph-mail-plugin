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

import type { ActionInput, ContractCallInput } from "@valtimo/plugin-sdk";
import { action, httpRequest, log, onContractCall } from "@valtimo/plugin-sdk";
import { GraphMailConfig, readConfiguration } from "./config";
import type { Result } from "./errors";
import { mailFromAction, mailFromContract, OutboundMail } from "./mail";
import { randomUuid, SendDependencies, sendMail, SendOutcome } from "./send";

const deps: SendDependencies = {
  post: (request) => httpRequest.request({ method: "POST", ...request }),
  newRequestId: () => randomUuid(),
  log: (level, message, data) => log[level](message, data),
};

function send(configuration: Record<string, unknown>, build: (config: GraphMailConfig) => Result<OutboundMail>): SendOutcome {
  const config = readConfiguration(configuration);
  if (!config.ok) return config;
  const mail = build(config.value);
  if (!mail.ok) return mail;
  return sendMail(deps, config.value, mail.value);
}

onContractCall("nl.gzac.mail@1", "send-rendered", (input: ContractCallInput) => {
  const outcome = send(input.configuration, (config) => mailFromContract(input.payload, config));
  return outcome.ok
    ? { status: "completed", result: { messageId: outcome.messageId } }
    : { status: "error", errorCode: outcome.error.code, errorMessage: outcome.error.message };
});

action("send-email", (input: ActionInput) => {
  const outcome = send(input.configuration, (config) => mailFromAction(input.properties, config));
  return outcome.ok
    ? { status: "completed", result: { messageId: outcome.messageId } }
    : { status: "error", errorCode: outcome.error.code, errorMessage: outcome.error.message };
});
