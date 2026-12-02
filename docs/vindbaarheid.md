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

Geen nieuwe tabellen of migraties: het rapport staat in `asset_attribute` `web.vindbaarheid`.

## Code

- Pure regels en teksten: `packages/scanner/src/vindbaarheid.ts`
- Check: `packages/scanner/src/checks/vindbaarheid.ts` (`web.vindbaarheid`, in `BUITEN_SCORE_CHECKS`)
- Opslag: `packages/worker/src/store.ts`; lezen: `vindbaarheidUit` in `packages/platform/src/dashboard.ts`
- Tabblad: `apps/web/src/pages/vindbaarheid.tsx`; demo voor screenshots: `scripts/vindbaarheid-demo.ts`
