# Vindbaar voor zoekmachines en AI

Besluit Erik 2-12-2026: in 1.0, alleen wat we 100% zeker kunnen vaststellen. Telt niet mee in de
urgentiescore (eigen tabblad "Vindbaarheid" bij elke website). Oplossen doet de webbouwer of een
marketingpartij; Qbicle zegt alleen wat er aantoonbaar staat. Voorstel:
https://claude.ai/artifact/UAkmQc8rr5TcZWoq3QsF2j

## Wat we vaststellen

Uit één bezoek aan de voorpagina, `robots.txt` en hooguit twee opgegeven sitemaps (zelfde domein):

| Punt | Stand bij probleem | Bron |
|---|---|---|
| robots.txt geeft een serverfout (5xx of 429) | Nakijken | Statuscode |
| robots.txt weert Google of Bing van de hele website (voorpagina én `/contact`) | Nakijken | Regels in robots.txt (RFC 9309: eigen groep gaat voor `*`, langste regel wint, bij gelijk wint Allow) |
| Voorpagina heeft `noindex`/`none` (meta robots/googlebot/bingbot of X-Robots-Tag) | Nakijken | Pagina en headers |
| Canonical van de voorpagina wijst naar een ander domein | Nakijken | `<link rel="canonical">` of Link-header |
| Opgegeven sitemap geeft een fout of is geen sitemap | Nakijken | Statuscode en `<urlset>`/`<sitemapindex>` |
| AI-zoekdiensten geweerd (OAI-SearchBot, Claude-SearchBot, PerplexityBot, en de -User-varianten) | Ter info ("Is dat bewust?") | robots.txt |
| AI-training geweerd (GPTBot, ClaudeBot, Google-Extended, Applebot-Extended, Meta-ExternalAgent, CCBot) | Ter info | robots.txt |

Geen robots.txt (4xx) = alles mag (zo lezen Google en Bing het). Geen sitemap = geen fout.
Niet op te halen = "niet gecontroleerd", nooit "in orde". Botnamen met bron per naam:
`packages/scanner/src/kennis/ai-bots.ts` (elk kwartaal nalopen).

## Wat we nooit beweren

Plek in Google, of je in AI-antwoorden voorkomt, wat AI over je zegt, bezoekersaantallen,
firewall-/Cloudflare-blokkades. We doen ons nooit voor als een bot (User-Agent van GPTBot e.d.):
firewalls herkennen echte bots aan hun IP-adres, dus zo'n proef zegt niets zeker.

## Aanzetten (stappen voor Erik)

1. `QBICLE_VINDBAARHEID=aan` in `.env` (standaard uit; zonder vlag staat de check niet in de scan).
2. Worker en web herstarten: `docker compose up -d worker web` (of `bash scripts/klantomgeving.sh`).
3. Na de volgende scan staat het tabblad "Vindbaarheid" bij elke website. Voorbeelddata vult het
   tabblad ook zonder vlag (webshop met vier punten, www met AI-training geweerd, nieuws in orde).

Het rapport staat in `asset_attribute` `web.vindbaarheid` (geen nieuwe tabel). Migratie 0098 is alleen voor de partnersoort; daarna `bash scripts/app-rol.sh` (lokaal doet `bash scripts/klantomgeving.sh` dit vanzelf).

## Code

- Pure regels en teksten: `packages/scanner/src/vindbaarheid.ts`
- Check: `packages/scanner/src/checks/vindbaarheid.ts` (`web.vindbaarheid`, in `BUITEN_SCORE_CHECKS`)
- Opslag: `packages/worker/src/store.ts`; lezen: `vindbaarheidUit` in `packages/platform/src/dashboard.ts`
- Tabblad: `apps/web/src/pages/vindbaarheid.tsx`; demo voor screenshots: `scripts/vindbaarheid-demo.ts`

## Partnersoort: doorverwijzen naar webbouwer of marketingpartij

Besluit Erik 2-12-2026: in 1.0. Een partner heeft één of meer soorten: `it-beheer`, `webbouw`,
`marketing` (kolom `organization.partner_soorten`, migratie 0098). Heeft een klant een partner
met webbouw of marketing, dan zegt het tabblad Vindbaarheid "Webbureau Zon helpt je ook met
vindbaarheid." en gaat de knop "Stuur naar Webbureau Zon" direct naar een eigenaar van die partner.
Zonder zo'n partner blijft het "Stuur naar je webbouwer of marketingpartij".

Zetten (Qbicle, bij het aanmelden van een partner):
`npm run cockpit:beheer -- partner-soort <partner-organisatie-id> webbouw,marketing`

Na de partneromgeving (PR 120): partner kiest het zelf onder Account. Later (1.1): klant zonder
zo'n partner krijgt een lijst met Qbicle-partners voor webbouw en marketing.

## Meer dan van buiten: WordPress-plug-in en Cloudflare

Advies 2-12-2026: geen generieke plug-in of JavaScript voor alle websites. Bots van Google en
AI-diensten voeren bijna nooit JavaScript uit, dus zo'n script meet niets extra; gesloten
platforms (Wix, Shopify) staan geen eigen servercode toe. Search Console dekt Google voor elk
platform. Wel twee kleine uitbreidingen die 100% zeker zijn:

**WordPress-plug-in 0.4** (`wordpress-plugin/qbicle/vindbaarheid.php`):
- De instelling "Zoekmachines ontmoedigen deze site te indexeren" (`blog_public`). Aan = Nakijken.
- Echte bezoeken van Googlebot, Bingbot en Applebot: omgekeerde DNS en weer terug, zoals Google,
  Microsoft en Apple het zelf uitleggen. Nagedane bots tellen niet. Hooguit één DNS-controle per
  uur per bot. We bewaren alleen botnaam en datum, nooit IP-adressen of andere bezoekers.
- Geen bezoek gezien = "niet gecontroleerd" (paginacache of proxy kan bezoeken langs WordPress
  laten gaan), nooit "Google komt niet".
- AI-bots (GPTBot, ClaudeBot, PerplexityBot) hebben geen omgekeerde DNS; die zouden we alleen via
  hun gepubliceerde IP-lijsten kunnen controleren. Bewust nog niet: eerst jurist (IP-adres van een
  nagedane bot kan van een persoon zijn).
- Getest: PHP-syntax en de DNS-controle met nagebootste DNS. Nog niet op een echte WordPress met
  echt Googlebot-verkeer (DNS werkt niet in onze testomgeving).

**Cloudflare-koppeling**: leest per zone `ai_bots_protection` ("AI-bots blokkeren") uit Bot
Management, met het optionele recht Zone → Bot Management → Lezen. Zonder dat recht: niet
gecontroleerd. Zin: `cloudflareAiBotsZin` in `packages/koppelingen/src/cloud/cloudflare.ts`. Komt
in het tabblad zodra koppelingen echt gegevens opslaan (net als de andere koppelingen).
