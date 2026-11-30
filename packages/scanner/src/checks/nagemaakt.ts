import type { Check, FindingDraft } from '../types.ts';
import { isSpfRecord } from './spf.ts';
import { rdapVoor, type RdapInfo } from '../rdap.ts';

/**
 * Nagemaakte domeinen: wie heeft een domeinnaam die bijna hetzelfde is als die
 * van de klant, en kan daar ook mee mailen? Zo'n domein is het gereedschap voor
 * nepfacturen en CEO-fraude ("factuur@nexpitsh.com").
 *
 * Alleen kijken (niveau 0): we vragen openbare DNS-gegevens op van een vaste
 * lijst varianten. We bezoeken geen websites en registreren niets.
 *
 * Eerlijk:
 * - We melden alleen een variant waar iets aan hangt (mailserver, SPF of een
 *   adres). Een geregistreerde naam zonder iets eraan is nog geen dreiging.
 * - "Kan mailen" (MX of SPF) is een bevinding met zekerheid "mogelijk": de naam
 *   kan ook van een ander, eerlijk bedrijf zijn, of van de klant zelf. De klant
 *   kan hem dan als "van ons" of "niet van ons" markeren.
 * - Lukt het opzoeken bij te veel varianten niet, dan is de uitkomst "onbekend".
 */

const KEYBOARD: Record<string, string> = {
  q: 'wa', w: 'qeas', e: 'wrds', r: 'etdf', t: 'ryfg', y: 'tugh', u: 'yihj', i: 'uojk', o: 'ipkl', p: 'ol',
  a: 'qwsz', s: 'awedxz', d: 'serfcx', f: 'drtgvc', g: 'ftyhbv', h: 'gyujnb', j: 'huikmn', k: 'jiolm', l: 'kop',
  z: 'asx', x: 'zsdc', c: 'xdfv', v: 'cfgb', b: 'vghn', n: 'bhjm', m: 'njk',
};
const HOMOGLYPHS: [string, string][] = [['o', '0'], ['l', '1'], ['i', '1'], ['i', 'l'], ['l', 'i'], ['m', 'rn'], ['rn', 'm'], ['w', 'vv'], ['e', '3'], ['a', '4'], ['s', '5'], ['g', 'q'], ['c', 'e'], ['u', 'v']];
const TLDS = ['com', 'nl', 'net', 'org', 'eu', 'be', 'de', 'info', 'co', 'io', 'online', 'shop'];
const TOEVOEGINGEN = ['mail', '-mail', '-nl', 'nl', '-online', '-support', '-factuur', '-invoice', '-login', '-secure'];

/** Hooguit zoveel varianten per scan: elke variant kost een paar DNS-vragen. */
export const MAX_VARIANTEN = 120;
/** Hooguit zoveel nagemaakte domeinen als bevinding (de rest staat in het bewijs). */
export const MAX_BEVINDINGEN = 5;

const geldig = (label: string) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label) && label.length >= 2;

/** Varianten van een hoofddomein, op volgorde van waarschijnlijkheid. */
export function varianten(orgDomain: string): string[] {
  const i = orgDomain.indexOf('.');
  if (i < 1) return [];
  const naam = orgDomain.slice(0, i);
  const suffix = orgDomain.slice(i + 1);
  if (/^xn--/.test(naam) || naam.length < 3) return [];
  const uit = new Set<string>();
  const add = (label: string, s = suffix) => {
    if (geldig(label)) uit.add(`${label}.${s}`);
  };
  // Zelfde naam, ander einde (.nl ↔ .com): de meest gebruikte truc.
  for (const t of TLDS) if (t !== suffix) add(naam, t);
  // Letters die op elkaar lijken.
  for (const [van, naar] of HOMOGLYPHS) {
    let at = naam.indexOf(van);
    while (at >= 0) {
      add(naam.slice(0, at) + naar + naam.slice(at + van.length));
      at = naam.indexOf(van, at + 1);
    }
  }
  // Letter weg, dubbel, omgedraaid.
  for (let k = 0; k < naam.length; k++) {
    add(naam.slice(0, k) + naam.slice(k + 1));
    add(naam.slice(0, k + 1) + naam[k] + naam.slice(k + 1));
    if (k < naam.length - 1) add(naam.slice(0, k) + naam[k + 1] + naam[k] + naam.slice(k + 2));
  }
  // Toevoegingen en een streepje.
  for (const t of TOEVOEGINGEN) add(naam + t);
  for (let k = 1; k < naam.length; k++) add(`${naam.slice(0, k)}-${naam.slice(k)}`);
  // Typfout met een buurtoets.
  for (let k = 0; k < naam.length; k++) for (const c of KEYBOARD[naam[k]!] ?? '') add(naam.slice(0, k) + c + naam.slice(k + 1));
  uit.delete(orgDomain);
  return [...uit].slice(0, MAX_VARIANTEN);
}

export interface NagemaaktDomein {
  domein: string;
  /** Mailservers (MX) van het nagemaakte domein. */
  mx: string[];
  /** Er staat een SPF-regel met verzenders: er kan mee gemaild worden. */
  spf: boolean;
  /** Er hangt een website of server aan (A/AAAA). */
  adres: boolean;
  kanMailen: boolean;
  /** Openbare registratiegegevens (RDAP), als die op te vragen waren. */
  rdap?: RdapInfo | null;
}

/** Hooguit zoveel RDAP-vragen per scan (alleen voor gevonden domeinen). */
export const MAX_RDAP = 10;

async function metLimiet<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const uit: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        uit[k] = await f(items[k]!);
      }
    }),
  );
  return uit;
}

export const lookalikeCheck: Check = {
  key: 'mail.nagemaakt',
  level: 0,
  group: 'e-mail',
  appliesTo: 'domein',
  title: 'Nagemaakte domeinen',
  async run(ctx) {
    const kandidaten = varianten(ctx.orgDomain);
    if (!kandidaten.length) return { outcome: 'not_applicable', message: 'Voor deze domeinnaam maken we geen varianten (te kort of met speciale tekens).' };
    let mislukt = 0;
    const gevonden = await metLimiet(kandidaten, 8, async (d): Promise<NagemaaktDomein | null> => {
      try {
        const [mx, adressen] = await Promise.all([ctx.net.resolveMx(d), ctx.net.resolveAddresses(d)]);
        const hosts = mx.map((m) => m.exchange.toLowerCase().replace(/\.$/, '')).filter((h) => h && h !== '.');
        // Alleen bij een MX of adres ook de SPF opvragen: scheelt veel vragen.
        const spf = hosts.length || adressen.length ? (await ctx.net.resolveTxt(d).catch(() => [])).some((t) => isSpfRecord(t) && !/^v=spf1\s+-all\s*$/i.test(t.trim())) : false;
        if (!hosts.length && !adressen.length && !spf) return null;
        return { domein: d, mx: hosts, spf, adres: adressen.length > 0, kanMailen: hosts.length > 0 || spf };
      } catch {
        mislukt++;
        return null;
      }
    });
    const lijst = gevonden.filter((x): x is NagemaaktDomein => x !== null).sort((a, b) => Number(b.kanMailen) - Number(a.kanMailen));
    // Registratiegegevens alleen voor de gevonden domeinen, mailers eerst.
    await metLimiet(lijst.slice(0, MAX_RDAP), 4, async (x) => {
      x.rdap = await rdapVoor(ctx.net, x.domein);
    });
    const evidence = { gecontroleerd: kandidaten.length, mislukt, nagemaakt: lijst };
    if (mislukt > kandidaten.length * 0.3) {
      return { outcome: 'unknown', evidence, message: `Bij ${mislukt} van de ${kandidaten.length} varianten lukte het opzoeken niet. We weten dus niet goed of er nagemaakte domeinen zijn.` };
    }
    const mailers = lijst.filter((x) => x.kanMailen);
    const findings: FindingDraft[] = mailers.slice(0, MAX_BEVINDINGEN).map((x) => ({
      key: 'lookalike.mail',
      certainty: 'mogelijk',
      discriminator: x.domein,
      title: `${x.domein} lijkt op jouw domein en kan mailen`,
      detail:
        `Het domein ${x.domein} lijkt op ${ctx.orgDomain} en heeft ${x.mx.length ? `mailservers (${x.mx.slice(0, 2).join(', ')})` : 'een SPF-regel om mee te versturen'}. ` +
        'Met zo’n domein kan iemand mail sturen die op jouw mail lijkt, bijvoorbeeld een nepfactuur aan je klanten. ' +
        'Het kan ook van een ander bedrijf zijn, of van jullie zelf. Kies onder de bevinding "Dit domein is van ons" of "Niet van ons, blijf kijken". ' +
        'Zo niet: waarschuw collega’s en vaste klanten, en zet in Gmail of Microsoft 365 de waarschuwing voor nagemaakte afzenders aan.',
    }));
    const rest = lijst.length - findings.length;
    return {
      outcome: findings.length ? 'finding' : 'ok',
      findings,
      evidence,
      message: findings.length
        ? `${mailers.length} ${mailers.length === 1 ? 'domein lijkt' : 'domeinen lijken'} op het jouwe en ${mailers.length === 1 ? 'kan' : 'kunnen'} mailen.${rest > 0 ? ` Nog ${rest} met alleen een website of zonder mail.` : ''} We keken naar ${kandidaten.length} varianten.`
        : lijst.length
          ? `We keken naar ${kandidaten.length} varianten. ${lijst.length} ${lijst.length === 1 ? 'heeft' : 'hebben'} een website, maar geen mail.`
          : `We keken naar ${kandidaten.length} varianten van ${ctx.orgDomain}. Geen daarvan is in gebruik.`,
    };
  },
};
