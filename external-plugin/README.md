# Microsoft Graph Mail — external plugin

A first version of the Graph Mail plugin as a Valtimo **external plugin** (Wasm, runs on a plugin host). It sends mail
through `POST /v1.0/users/{mailbox}/sendMail` of the Microsoft Graph API, logged in with the OAuth2 client-credentials
flow of an Entra ID app registration. It provides the shared mail contract `nl.gzac.mail@1`, so a building block
can send mail through a generic mail facade, and also has its own `send-email` action for direct use in a process.

- Plugin id: `ritense.graph-mail`, version `0.1.0`, GZAC `13.56.0` or later
- Permissions: capabilities `http_request` and `log`; egress `login.microsoftonline.com` and `graph.microsoft.com`,
  plus the origin of the optional Graph API URL (`x-egress-target`)

## Build, test, pack

```bash
npm install
npm test               # vitest unit tests of the provider logic
npm run typecheck      # tsc, no output
npm run build:pack     # -> dist/ritense.graph-mail-0.1.0.zip
```

`npm test` also runs the `nl.gzac.mail@1` conformance kit of `@valtimo/plugin-contracts` against
`send-rendered`. `npm run sync-provides` rewrites `provides` in `manifest.json` from that package.
The contract is owned by the mail proxy plugin repository (`mail-plugin`). Until the package is
published, `npm install` expects that repository next to this one, with the tarball built there by
`npm run pack:contract`.

Upload the zip under **Admin > Plugins > Upload plugin**. The first build downloads the Wasm toolchain.

Code layout: `src/plugin.ts` only wires the handlers to the host functions. Everything else is plain TypeScript that
does not import the SDK host functions, so vitest runs it in Node: `config.ts` (configuration), `recipients.ts`
(address parsing), `mail.ts` (contract payload and action validation), `sanitize-html.ts`, `graph.ts` (requests and
response/error mapping) and `send.ts` (token + send flow).

## Configuration

| Property | Required | Meaning |
|---|---|---|
| `tenantId` | yes | Directory (tenant) ID: a GUID, a verified domain, or `organizations` |
| `clientId` | yes | Application (client) ID; needs the `Mail.Send` application permission with admin consent |
| `clientSecret` | yes | Client secret (`x-secret`, stored encrypted) |
| `allowedSenders` | yes | Sender allowlist, deny by default: comma-separated addresses and/or `@domain` entries |
| `defaultSenderMailbox` | no | Sender when a request names none (e.g. a facade call without `from`); must be allowed |
| `baseUrl` | no | Graph API URL, e.g. a gateway (`https://gateway.example.nl/graph`); empty: `https://graph.microsoft.com` |

The token request goes to `https://login.microsoftonline.com/{tenantId}/oauth2/v2.0/token` with scope
`https://graph.microsoft.com/.default`. A new token is fetched for every send: v1 has no token cache (no `kv`).
The access token is sent to `baseUrl` when one is set, so only point it at a gateway you trust.

## Action `send-email`

Flat string properties, so GZAC generates the form: `senderMailbox` (empty: `defaultSenderMailbox`), `to`
(required), `cc`, `bcc`, `replyTo`, `subject` (required), `content` (required, HTML, typically `pv:mailHtml`).
Recipients are comma-separated (`a@x.nl, Jane Doe <b@y.nl>, "Doe, J" <c@z.nl>`); a JSON array string or a `pv:` list
of strings also works. Output: `messageId`, always `null`.

## Contract `nl.gzac.mail@1`

Provides `send-rendered` only (`send-template` needs provider-side templates, which Graph does not have).

- `to`, `cc`, `bcc`, `replyTo` (with `name`), `subject`, `html` or `text`, `attachments`, `reference` are supported.
- `from.email` is the sender mailbox; without `from` the `defaultSenderMailbox` is used. A sender that is not on
  `allowedSenders`, or no sender at all, is `INVALID_PAYLOAD`.
- `from.name` is ignored, as the contract allows for display names: Graph sends as the mailbox in the URL, with the
  display name Exchange has for that mailbox. Recipient names are sent as Graph's `emailAddress.name`.
- `text` next to `html` is `UNSUPPORTED_FIELD`: Graph takes one body.
- Attachments are sent as `#microsoft.graph.fileAttachment` with the base64 content as `contentBytes`.
- `reference` goes into the log lines; Graph has no field for it.
- `messageId` is always `null`: `sendMail` answers `202 Accepted` without a message id.

Error codes: `INVALID_PAYLOAD`, `UNSUPPORTED_FIELD`, `INVALID_CONFIGURATION` (a stored configuration that cannot be
used), `PROVIDER_AUTH_FAILED` (token endpoint 400/401, Graph 401/403), `PROVIDER_REJECTED` (other 4xx, with the
Graph error code and message, never the body), `PROVIDER_UNAVAILABLE` (429, 5xx, timeouts and network errors).
Graph errors carry the `client-request-id` and Graph's `request-id` for Microsoft Support. Logs never contain the
client secret, the access token or the message body, and mask recipient addresses.

## HTML sanitising

The classic plugin cleans HTML with jsoup. The Wasm sandbox has no DOM library, so `sanitize-html.ts` is a small
allowlist sanitiser modelled on the same safelist: the same tags and attributes, the same URL protocols (`img src`
only `https` and `cid`), `on*` handlers, comments, `<script>`/`<style>`/`<head>` and the like removed, and the whole
`style` attribute dropped when it holds `url(`, `@import`, `expression(`, `javascript:`, a backslash or `/*`. It
re-serialises every tag from its parsed name and attributes instead of building a DOM, so unlike jsoup it does not
balance unclosed tags, and it decodes only numeric and a few common named entities in attribute values (others are
kept literally and escaped). `text` bodies are sent as-is with Graph content type `Text`.

## Differences from the classic plugin

- No `contentId` / `attachmentIds` from temporary storage: GZAC has no endpoint for a plugin to read a temporary
  resource. The body is passed as `content` (action) or `html`/`text` (contract), attachments as base64 (contract
  only). The contract payload is capped at 256 KiB, so attachments are for small files only.
- `recipients` is called `to` in the action.
- Only the client-secret login, against the commercial Microsoft cloud. No Http Client Authentication
  configuration, certificates, proxy or sovereign clouds; the Graph API URL works with this login too.
- No retries (no timers in the sandbox), no draft/upload-session flow for large attachments, no token cache, no
  duplicate-send guard: a retried service task sends again. A transport failure during `sendMail` is reported as
  `PROVIDER_UNAVAILABLE`, but the message may have been sent.
- No test-mail button, metrics or Spring events. Limits kept: subject 255 characters in the action (the contract
  operation takes the contract maximum of 998), 100 addresses per field, 200 across to/cc/bcc, 5 attachments.
