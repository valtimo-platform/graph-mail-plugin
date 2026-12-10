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

// Writes the nl.gzac.mail@1 entry of manifest.json's `provides` from @valtimo/plugin-contracts.
import { readFileSync, writeFileSync } from "node:fs";
import { MAIL_CONTRACT, SEND_RENDERED, mailProvides } from "@valtimo/plugin-contracts";

const OPERATIONS = [SEND_RENDERED];

const path = new URL("../manifest.json", import.meta.url);
const manifest = JSON.parse(readFileSync(path, "utf8"));
const others = (manifest.provides ?? []).filter((entry) => entry.contract !== MAIL_CONTRACT);
manifest.provides = [...others, mailProvides(OPERATIONS)];
writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`provides: ${MAIL_CONTRACT} ${OPERATIONS.join(", ")}`);
