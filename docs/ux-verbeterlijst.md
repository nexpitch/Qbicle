# Verbeterlijst gebruikerservaring

Gevonden op 1-12-2026 bij het nalopen van de klikbare klantdemo (artifact R4f57zhpVoATud5ppFiNtT) op verwijzingen zonder link, vaktaal en onduidelijke vervolgstappen. In de demo zijn deze punten al zo gebouwd; in het platform moeten ze nog worden nagelopen en gebouwd. Zie de regels in [ontwerpregels.md](ontwerpregels.md).

| # | Waar | Verbetering |
| --- | --- | --- |
| 1 | Actiepagina | Elke stap die naar een ander scherm verwijst, krijgt een knop die er direct heen gaat (Persoonsgegevens, Cookies, Toegankelijkheid, Datalekken, Microsoft 365, Domeinen). |
| 2 | Actiepagina | Eén hoofdknop voor de eerste stap. Voor de webbouwer, hostingpartij of domeinbeheerder een kant-en-klare tekst met knop "Kopieer tekst". |
| 3 | Actiepagina | Vaktermen uitleggen in de tekst zelf (DMARC, PHP, Meta Pixel, plug-in, certificaat, router) en linken naar het helpartikel. |
| 4 | Website, Persoonsgegevens | Uitleg wat een bewaartermijn is en wat "te oud" betekent, met ons advies per soort (formulieren 1 jaar, maillogs 6 maanden, afgemelde nieuwsbrief 1 jaar, bestellingen 7 jaar en daarna zonder naam). Knop "Kies bewaartermijnen" bij de melding. Termijnen staan standaard op het advies. |
| 5 | Microsoft 365 | Elke controle met "Aandacht" of "Niet gecontroleerd" krijgt een vervolgknop (Stuur naar IT-partner, Vraag beheerder). "MFA" wordt "tweestapsverificatie"; Secure Score uitleggen. |
| 6 | Bewaking en meldingen | "Beveiligingsheader" vervangen door wat de instelling doet. De technische naam alleen in de tekst voor de hostingpartij. |
| 7 | Domeinen | Kolom "Staat bij" in plaats van "Registrar"; "Extra beveiligd (DNSSEC)" met link naar uitleg; verwijzing naar Account als link. |
| 8 | Assetpagina's | Knop door naar het detailscherm (Microsoft 365, Domeinen, Datalekken). Gevonden subdomein uitleggen als "extra adres onder je domein" met advies wat te doen. |
| 9 | Abonnement | "Naar rato", "infra-inventaris" en "compliance-overzicht" vervangen door gewone woorden. |
| 10 | Gebruikers | Blokkeren als eerste stap, verwijderen pas daarna met bevestiging en uitleg over het logboek (bestaat nu alleen in de interne cockpit). |
| 11 | Partnerportaal | "Bij webbouwer" krijgt een vervolgknop; "Geen recht" uitleggen (de klant beheert het abonnement zelf); verwijzing naar Account › Bedrijf als link. |

Het verloop op het overzicht (urgentie als lijn, daaronder open acties als staven) blijft zo. Erik 3-12-2026 koos variant A om hem
betekenisvoller te maken: kopzin, staafjes per urgentie, markeringen en een teller opgelost (zie `docs/overzicht-dashboard.md`, Verloop).
