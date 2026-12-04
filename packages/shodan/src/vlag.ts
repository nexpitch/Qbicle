/**
 * Instellingen van de Shodan-koppeling. Alles komt uit de omgeving (.env) en wordt bij
 * elke aanroep opnieuw gelezen, zodat uitzetten meteen werkt.
 *
 *   QBICLE_SHODAN=aan              koppeling aan (standaard UIT; elke andere waarde is uit)
 *   SHODAN_API_KEY=...             sleutel van het Shodan-abonnement van Nexpitch BV
 *   QBICLE_SHODAN_IP_LIMIET=5120   hoeveel IP-adressen we over ALLE klanten samen volgen
 *   QBICLE_SHODAN_MAX_PER_ORG=64   hoeveel adressen één organisatie mag laten volgen
 *   QBICLE_SHODAN_INTERNETDB=aan   InternetDB (via de API, nooit een lokale kopie) als aanvulling
 *   QBICLE_SHODAN_DNS=aan          subdomeinen uit Shodan DNS als tweede bron naast crt.sh (1 querycredit per domein)
 *   QBICLE_SHODAN_HISTORIE=aan     eenmalig de historie per gevolgd adres ophalen ("sinds wanneer open")
 *   QBICLE_SHODAN_CREDITS=10000    querycredits per maand in het abonnement (Freelancer: 10.000)
 *   QBICLE_SHODAN_MONITOR=aan      Shodan Monitor: seintje bij nieuwe open poorten op bevestigde adressen
 *   QBICLE_SHODAN_WEBHOOK_URL=...  openbaar adres van onze webhook, met het geheim erin (zie docs/bewaking.md)
 *   QBICLE_VANBUITEN_EENVOUDIG=aan eenvoudige flow "adres toevoegen" voor niet-IT'ers (of een lijst organisatie-id's voor bèta)
 *
 * De API-sleutel blijft op de server van Qbicle. Hij gaat nooit mee naar de Connector,
 * de WordPress-plug-in, de browser of een klant (voorwaarde van Shodan, mail 1-12-2026).
 */
export function shodanAan(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.QBICLE_SHODAN ?? '').trim().toLowerCase() === 'aan';
}

/** De sleutel, of null. Alleen voor de client in deze package; nooit loggen of tonen. */
export function shodanSleutel(env: NodeJS.ProcessEnv = process.env): string | null {
  const k = (env.SHODAN_API_KEY ?? '').trim();
  return k.length >= 16 ? k : null;
}

/**
 * Het totaal aan IP-adressen over al onze klanten samen. Het Freelancer-abonnement
 * noemt 5.120 IP's; Shodan moet nog bevestigen dat dit het totaal over al onze klanten is
 * (en niet per klant). We gaan uit van het strengste: het totaal.
 */
export function ipLimiet(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.QBICLE_SHODAN_IP_LIMIET ?? '');
  return Number.isInteger(n) && n > 0 ? n : 5120;
}

export function maxPerOrganisatie(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.QBICLE_SHODAN_MAX_PER_ORG ?? '');
  return Number.isInteger(n) && n > 0 ? n : 64;
}

export function internetDbAan(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.QBICLE_SHODAN_INTERNETDB ?? '').trim().toLowerCase() === 'aan';
}

/** Subdomeinen via Shodan DNS (GET /dns/domain). Alleen samen met QBICLE_SHODAN=aan. */
export function shodanDnsAan(env: NodeJS.ProcessEnv = process.env): boolean {
  return shodanAan(env) && (env.QBICLE_SHODAN_DNS ?? '').trim().toLowerCase() === 'aan';
}

/** Historie per adres (GET /shodan/host/{ip}?history=true). Alleen samen met QBICLE_SHODAN=aan. */
export function shodanHistorieAan(env: NodeJS.ProcessEnv = process.env): boolean {
  return shodanAan(env) && (env.QBICLE_SHODAN_HISTORIE ?? '').trim().toLowerCase() === 'aan';
}

/**
 * Shodan Monitor (Network Monitoring, zit in Freelancer): Shodan stuurt een seintje naar onze
 * webhook als het iets nieuws ziet op een gevolgd adres. Alleen samen met QBICLE_SHODAN=aan en
 * een webhookadres. Het telt mee in dezelfde 5.120 adressen; meldingen kosten geen querycredits.
 */
export function shodanMonitorAan(env: NodeJS.ProcessEnv = process.env): boolean {
  return shodanAan(env) && (env.QBICLE_SHODAN_MONITOR ?? '').trim().toLowerCase() === 'aan' && Boolean(shodanWebhookUrl(env));
}

/** https-adres van onze webhook (met het geheim als laatste deel van het pad), of null. */
export function shodanWebhookUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const u = (env.QBICLE_SHODAN_WEBHOOK_URL ?? '').trim();
  return /^https:\/\/[^\s]+\/[A-Za-z0-9_-]{24,}$/.test(u) ? u : null;
}

/** Querycredits per maand (Freelancer: 10.000, volgens account.shodan.io/billing op 1-12-2026). */
export function creditLimiet(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.QBICLE_SHODAN_CREDITS ?? '');
  return Number.isInteger(n) && n > 0 ? n : 10_000;
}

/** Hoe lang een subdomeinenlijst uit Shodan DNS geldig blijft: hooguit één credit per domein per week. */
export const DNS_GELDIG_DAGEN = 7;

/** Shodan staat 1 verzoek per seconde toe. Wij houden wat marge aan. */
export const MIN_MS_TUSSEN_VERZOEKEN = 1100;

/**
 * Eenvoudige flow op "Wat ziet internet op jouw adressen?" (docs/shodan.md, Erik 3-12-2026): niets vooraf
 * invullen, website-uitleg, kantooradres met één klik, rustige uitweg bij "weet ik niet".
 *   QBICLE_VANBUITEN_EENVOUDIG=aan               voor iedereen
 *   QBICLE_VANBUITEN_EENVOUDIG=<org-id>,...      alleen voor deze organisaties (bèta)
 * Standaard uit. Het kantooradres met één klik vraagt daarnaast QBICLE_AANSLUITING=aan.
 */
export function vanBuitenEenvoudigAan(organizationId?: string | null, env: NodeJS.ProcessEnv = process.env): boolean {
  const v = (env.QBICLE_VANBUITEN_EENVOUDIG ?? '').trim();
  if (!v || v === 'uit') return false;
  if (v.toLowerCase() === 'aan') return true;
  if (!organizationId) return false;
  return v.split(',').map((x) => x.trim()).includes(organizationId);
}
