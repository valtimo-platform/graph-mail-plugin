# Graph Mail Plugin

Valtimo plugin voor het versturen van e-mail via de Microsoft Graph API met OAuth2 (Client Credentials flow).

## Documentatie

- [Handleiding](documentation/handleiding.md) — inrichten en gebruiken via de beheerinterface, zonder code
- [Developer documentatie](documentation/developer.md) — bouwen, lokaal testen, installeren en technische aandachtspunten
- [Release notes](documentation/release-notes.md) — versiegeschiedenis en wijzigingen

## External plugin

[`external-plugin/`](external-plugin/README.md) bevat een eerste versie van deze plugin als Valtimo external plugin
(Wasm, plugin-id `ritense.graph-mail`). Die biedt het gedeelde mailcontract `nl.gzac.mail@1` en een eigen actie
`send-email`. Zie [Microsoft Graph Mail als externe plugin](documentation/externe-plugin.md) voor installatie en
instellingen, en de [README](external-plugin/README.md) voor bouwen en de verschillen met deze plugin.
