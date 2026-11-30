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
 * - Een MX-record is een DNS-instelling, geen bewijs van een mailbox (veel
 *   registrars zetten standaard een MX, bijv. GoDaddy: secureserver.net). We
 *   sturen geen mail en maken geen verbinding met andermans mailservers.
 * - Of iemand met het domein nepmail kan versturen, beoordelen we op SPF en
 *   DMARC van dat domein: ingericht om te versturen (SPF met verzenders), of
 *   geen strenge SPF/DMARC (dan kan iedereen het domein als afzender gebruiken).
 *   Alleen een MX met "-all" of DMARC reject: geen bevinding.
 * - Een bevinding heeft zekerheid "mogelijk": de naam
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
  /** SPF van het nagemaakte domein: geen, streng (-all), zacht (~all/?all), open (+all) of onbekend. */
  spfStand?: SpfStand;
  /** DMARC-beleid van het nagemaakte domein. */
  dmarc?: DmarcStand;
  /** De MX is de standaardinstelling van een registrar (bijv. "GoDaddy"); vaak zonder mailbox. */
  standaardMx?: string | null;
  /** Het webadres wijst naar een bekende parkeerdienst (bijv. "GoDaddy"): waarschijnlijk alleen een parkeerpagina. */
  parkeren?: string | null;
  /** Openbare registratiegegevens (RDAP), als die op te vragen waren. */
  rdap?: RdapInfo | null;
}

export type SpfStand = 'geen' | 'streng' | 'zacht' | 'open' | 'onbekend';
export type DmarcStand = 'reject' | 'quarantine' | 'none' | 'geen' | 'onbekend';

/** Standaard-MX van registrars: er staat een MX, maar vaak zonder mailbox. */
const STANDAARD_MX: [RegExp, string][] = [[/(^|\.)secureserver\.net$/, 'GoDaddy']];
/** Adressen van bekende parkeerdiensten (A-record), voorzichtig: "waarschijnlijk". */
const PARKEREN: [RegExp, string][] = [
  [/^(34\.102\.136\.180|15\.197\.142\.173|3\.33\.152\.147|76\.223\.105\.230|13\.248\.243\.5)$/, 'GoDaddy'],
  [/^(91\.195\.240\.\d+|64\.190\.63\.\d+)$/, 'Sedo'],
  [/^199\.59\.24[23]\.\d+$/, 'Bodis'],
];

export function spfStandVan(txt: string[] | null): { stand: SpfStand; verzenders: boolean } {
  if (txt === null) return { stand: 'onbekend', verzenders: false };
  const rec = txt.find(isSpfRecord);
  if (!rec) return { stand: 'geen', verzenders: false };
  const terms = rec.trim().split(/\s+/).slice(1);
  const verzenders = terms.some((t) => !/^[-~?+]?all$/i.test(t) && !/^(exp|redirect)=/i.test(t));
  const all = terms.find((t) => /^[-~?+]?all$/i.test(t));
  const stand: SpfStand = !all ? (terms.some((t) => /^redirect=/i.test(t)) ? 'onbekend' : 'zacht') : all.startsWith('-') ? 'streng' : /^[~?]/.test(all) ? 'zacht' : 'open';
  return { stand, verzenders };
}

export function dmarcStandVan(txt: string[] | null): DmarcStand {
  if (txt === null) return 'onbekend';
  const rec = txt.find((t) => /^v=DMARC1/i.test(t.trim()));
  if (!rec) return 'geen';
  const p = /(?:^|;)\s*p=(\w+)/i.exec(rec)?.[1]?.toLowerCase();
  return p === 'reject' || p === 'quarantine' ? p : 'none';
}

/** Kan iedereen dit domein makkelijk als afzender gebruiken (geen strenge SPF en geen strenge DMARC)? */
export function makkelijkNamaakbaar(x: Pick<NagemaaktDomein, 'spfStand' | 'dmarc'>): boolean {
  if (!x.spfStand) return true;
  return x.spfStand !== 'streng' && x.spfStand !== 'onbekend' && x.dmarc !== 'reject' && x.dmarc !== 'quarantine' && x.dmarc !== 'onbekend';
}

/**
 * Uitleg in gewone taal: wat staat vast (DNS) en wat niet. Gebruikt in de
 * bevinding en in E-mailbescherming. Ook voor oudere scans zonder SPF/DMARC-stand.
 */
export function nagemaaktUitleg(x: NagemaaktDomein): { label: string; soort: 'warn' | 'unk'; zinnen: string[] } {
  const zinnen: string[] = [];
  if (x.mx.length) {
    zinnen.push(
      `Er staan mailinstellingen (MX-records) die naar ${x.mx.slice(0, 2).join(', ')} wijzen${x.standaardMx ? `, de standaardinstelling van ${x.standaardMx}` : ''}. Of er echt een mailbox is, kunnen we van buitenaf niet zien.`,
    );
  }
  const makkelijk = makkelijkNamaakbaar(x);
  if (x.spf) zinnen.push('Er staat een SPF-regel met verzenders: dit domein is ingericht om mail te versturen.');
  else if (x.spfStand && makkelijk) zinnen.push('Er staat geen strenge SPF- of DMARC-regel. Iemand kan dus makkelijk mail versturen die van dit domein lijkt te komen.');
  else if (x.spfStand && x.spfStand !== 'onbekend') zinnen.push('SPF of DMARC staat streng: nepmail namens dit domein wordt meestal tegengehouden.');
  if (x.adres) zinnen.push(x.parkeren ? `Op het webadres staat waarschijnlijk alleen een parkeerpagina (${x.parkeren}).` : 'Er draait ook een website of server.');
  const label = x.spf ? 'Verstuurt mail' : x.kanMailen && makkelijk ? 'Makkelijk te misbruiken' : x.mx.length ? 'Mailinstellingen' : 'Alleen website';
  return { label, soort: x.kanMailen ? 'warn' : 'unk', zinnen };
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
        if (!hosts.length && !adressen.length) return null;
        // Alleen bij een MX of adres ook SPF en DMARC opvragen: scheelt veel vragen.
        const [txt, dmarcTxt] = await Promise.all([ctx.net.resolveTxt(d).catch(() => null), ctx.net.resolveTxt(`_dmarc.${d}`).catch(() => null)]);
        const { stand, verzenders } = spfStandVan(txt);
        const x: NagemaaktDomein = {
          domein: d,
          mx: hosts,
          spf: verzenders,
          adres: adressen.length > 0,
          kanMailen: false,
          spfStand: stand,
          dmarc: dmarcStandVan(dmarcTxt),
          standaardMx: hosts.length && hosts.every((h) => STANDAARD_MX.some(([re]) => re.test(h))) ? STANDAARD_MX.find(([re]) => re.test(hosts[0]!))![1] : null,
          parkeren: adressen.length ? (PARKEREN.find(([re]) => adressen.some((a) => re.test(a)))?.[1] ?? null) : null,
        };
        // Bevinding: ingericht om te versturen, of mailinstellingen zonder strenge SPF/DMARC.
        x.kanMailen = verzenders || (hosts.length > 0 && makkelijkNamaakbaar(x));
        return x;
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
      title: x.spf ? `${x.domein} lijkt op jouw domein en is ingericht om te mailen` : `${x.domein} lijkt op jouw domein en kan gebruikt worden voor nepmail`,
      detail:
        `Het domein ${x.domein} lijkt op ${ctx.orgDomain}. ${nagemaaktUitleg(x).zinnen.join(' ')} ` +
        'Met zo’n domein kan iemand mail sturen die op jouw mail lijkt, bijvoorbeeld een nepfactuur aan je klanten. ' +
        'Het kan ook van een ander bedrijf zijn, of van jullie zelf. Kies onder de bevinding "Dit domein is van ons" of "Niet van ons, blijf kijken".',
    }));
    const rest = lijst.length - findings.length;
    return {
      outcome: findings.length ? 'finding' : 'ok',
      findings,
      evidence,
      message: findings.length
        ? `${mailers.length} ${mailers.length === 1 ? 'domein lijkt' : 'domeinen lijken'} op het jouwe en ${mailers.length === 1 ? 'kan' : 'kunnen'} gebruikt worden voor mail.${rest > 0 ? ` Nog ${rest} met alleen een website of strenge mailinstellingen.` : ''} We keken naar ${kandidaten.length} varianten.`
        : lijst.length
          ? `We keken naar ${kandidaten.length} varianten. ${lijst.length} ${lijst.length === 1 ? 'is' : 'zijn'} in gebruik, maar niet makkelijk te misbruiken voor mail.`
          : `We keken naar ${kandidaten.length} varianten van ${ctx.orgDomain}. Geen daarvan is in gebruik.`,
    };
  },
};
