# Microsoft Graph Mail als externe plugin

Verstuurt e-mail via Microsoft 365. Deze externe plugin staat naast de bestaande plugin; aan de bestaande plugin
verandert niets.

## Instellen

Upload de plugin onder **Externe plugins** en maak een pluginconfiguratie aan. Je hebt een app-registratie in Entra ID nodig die e-mail mag versturen.

| Instelling | Wat het doet |
|---|---|
| **Tenant-ID, Client-ID en Client secret** | De gegevens van je app-registratie. |
| **Toegestane afzenders** | De mailboxen of domeinen waarmee je mag versturen, bijvoorbeeld noreply@gemeente.nl. |
| **Standaardafzender** | De afzender als een e-mail er geen noemt. |
| **Graph API-URL** | Alleen invullen als e-mail via een eigen gateway gaat. |

## Gebruiken met de plugin Mail

Koppel in de pluginconfiguratie van **Mail** het contract **Mail** aan je Microsoft Graph Mail-configuratie.
Processen en bouwblokken koppel je daarna aan Mail. Vul **Standaardafzender** in als je bouwblokken geen afzender opgeven.

## Wat kan wel en niet

Wel:

- Meerdere ontvangers, CC en BCC.
- Een antwoordadres en een eigen afzender uit de toegestane afzenders.
- Kleine bijlagen, hoogstens vijf.

Niet:

- Sjablonen: gebruik in Mail de actie **Mail versturen**.
- Een e-mail met zowel opmaak als een versie in platte tekst.
