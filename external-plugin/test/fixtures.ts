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

import type { GraphMailConfig } from "../src/config";

export const CONFIG: GraphMailConfig = {
  tenantId: "contoso.onmicrosoft.com",
  clientId: "client-1",
  clientSecret: "s3cr3t&=+",
  allowedSenders: ["noreply@gemeente.nl", "@zaken.gemeente.nl"],
  graphUrl: "https://graph.microsoft.com",
};

export const CONFIG_WITH_DEFAULT: GraphMailConfig = { ...CONFIG, defaultSenderMailbox: "noreply@gemeente.nl" };
