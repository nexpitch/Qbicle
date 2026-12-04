import type { ForWho } from '@qbicle/score';
import { ASSET_GROUPS, FOR_WHO_LABELS, type AssetGroupKey, type Level } from './dashboard.ts';

/**
 * Acties indelen in groepen die een klant zonder IT-kennis direct snapt.
 *
 * Twee indelingen:
 * - per onderdeel (standaard): Mail, Website en hosting, Domeinnamen, Netwerk en apparaten,
 *   Accounts en wachtwoorden, Privacy en regels;
 * - per wie het oplost: Kun je zelf, IT-partner, webbouwer, hostingpartij, platform.
 *
 * De volgorde binnen een groep blijft die van de lijst (belangrijkste eerst). Groepen
 * staan op volgorde van hun belangrijkste actie, dus wat bovenaan de hele lijst stond,
 * staat ook bovenaan de eerste groep. Lege groepen tonen we niet.
 */

export type ActieOnderdeel = 'mail' | 'website' | 'domeinen' | 'netwerk' | 'accounts' | 'privacy' | 'overig';
export type ActieIndeling = 'onderdeel' | 'wie';

export const ACTIE_ONDERDELEN: Record<ActieOnderdeel, { naam: string; zin: string }> = {
  mail: { naam: 'Mail', zin: 'Zodat niemand nepmail uit jouw naam kan sturen.' },
  website: { naam: 'Website en hosting', zin: 'Je website veilig, bijgewerkt en goed beveiligd verbonden.' },
  domeinen: { naam: 'Domeinnamen', zin: 'Je domeinnamen goed ingesteld, zonder vergeten adressen.' },
  netwerk: { naam: 'Netwerk en apparaten', zin: 'Je router, servers en apparaten dicht en bijgewerkt.' },
  accounts: { naam: 'Accounts en wachtwoorden', zin: 'Zodat niemand met een gestolen wachtwoord binnenkomt.' },
  privacy: { naam: 'Privacy en regels', zin: 'Wat de wet vraagt: cookies, persoonsgegevens en toegankelijkheid.' },
  overig: { naam: 'Overig', zin: 'Nog niet in een onderdeel in te delen. Je IT-partner kan meekijken.' },
};

/** Vaste indeling van de bekende acties uit het scoremodel. */
const VAST: Record<string, ActieOnderdeel> = {
  'spf-instellen': 'mail',
  'spf-repareren': 'mail',
  'dmarc-instellen': 'mail',
  'dmarc-aanscherpen': 'mail',
  'mail-dichtzetten': 'mail',
  'mta-sts-instellen': 'mail',
  'mta-sts-repareren': 'mail',
  'dkim-vernieuwen': 'mail',

  'cert-vernieuwen': 'website',
  'cert-automatisch': 'website',
  'tls-oud-uitzetten': 'website',
  'https-afdwingen': 'website',
  'website-headers': 'website',
  'cookies-beveiligen': 'website',
  'versies-verbergen': 'website',
  'software-bijwerken': 'website',
  'server-bijwerken': 'website',
  'securitytxt-plaatsen': 'website',

  'subdomein-overname': 'domeinen',
  'dns-opruimen': 'domeinen',
  'nagemaakt-domein': 'domeinen',
  'dnssec-aanzetten': 'domeinen',
  'dnssec-repareren': 'domeinen',
  'caa-instellen': 'domeinen',

  'beheer-afschermen': 'netwerk',
  'toegang-op-afstand': 'netwerk',
  'firmware-bijwerken': 'netwerk',
  'apparaat-vervangen-of-bijwerken': 'netwerk',
  'apparaat-in-beheer': 'netwerk',
  'updates-installeren': 'netwerk',
  'apparaat-vervangen': 'netwerk',
  'poort-sluiten': 'netwerk',
  'upnp-uitzetten': 'netwerk',

  'mfa-aanzetten': 'accounts',

  'cookiebanner-plaatsen': 'privacy',
  'cookiebanner-repareren': 'privacy',
  'weigerknop-toevoegen': 'privacy',
};

/**
 * Voor acties die (nog) niet in de vaste lijst staan, bijvoorbeeld uit nieuwe koppelingen:
 * indelen op woorden in de sleutel. Volgorde telt: privacy en accounts gaan vóór website.
 */
const PATRONEN: [RegExp, ActieOnderdeel][] = [
  [/cookie|pixel|toestemming|persoonsgegevens|bewaar|privacy|avg|toegankelijk/, 'privacy'],
  [/m365|microsoft|google|mfa|tweestap|wachtwoord|datalek|account|admin/, 'accounts'],
  [/spf|dkim|dmarc|mail|mx\b/, 'mail'],
  [/dns|domein|subdomein|caa/, 'domeinen'],
  [/router|firmware|apparaat|poort|upnp|vpn|rdp|netwerk|connector/, 'netwerk'],
  [/wp-|wordpress|plugin|plug-in|website|cert|tls|https|header|php|server|hosting|software/, 'website'],
];

export function onderdeelVanActie(key: string): ActieOnderdeel {
  const vast = VAST[key];
  if (vast) return vast;
  const k = key.toLowerCase();
  for (const [re, o] of PATRONEN) if (re.test(k)) return o;
  return 'overig';
}

export interface ActieGroep<T> {
  /** "mail", "website", … of bij indeling op wie: "zelf", "it-partner", … */
  key: string;
  naam: string;
  /** Eén zin: wat deze groep voor jou betekent. */
  zin: string;
  items: T[];
}

const WIE_ZIN: Record<ForWho, string> = {
  zelf: 'Hier heb je geen IT-kennis voor nodig.',
  'it-partner': 'Stuur deze door. Elke actie heeft een tekst die je kunt kopiëren.',
  webbouwer: 'Voor wie je website heeft gemaakt of onderhoudt.',
  hosting: 'Voor de partij waar je website of server draait.',
  platform: 'Ligt bij het platform waar je website op draait.',
};

/**
 * Deelt de lijst in. De lijst moet al op volgorde staan (belangrijkste eerst);
 * die volgorde blijft binnen elke groep behouden.
 */
export function groepeerActies<T extends { key: string; forWho: ForWho }>(items: T[], indeling: ActieIndeling = 'onderdeel'): ActieGroep<T>[] {
  const groepen = new Map<string, ActieGroep<T>>();
  for (const i of items) {
    const key = indeling === 'wie' ? i.forWho : onderdeelVanActie(i.key);
    let g = groepen.get(key);
    if (!g) {
      g =
        indeling === 'wie'
          ? { key, naam: FOR_WHO_LABELS[i.forWho], zin: WIE_ZIN[i.forWho], items: [] }
          : { key, naam: ACTIE_ONDERDELEN[key as ActieOnderdeel].naam, zin: ACTIE_ONDERDELEN[key as ActieOnderdeel].zin, items: [] };
      groepen.set(key, g);
    }
    g.items.push(i);
  }
  // Map houdt de volgorde van eerste voorkomen aan: de groep met de belangrijkste actie eerst.
  // "Overig" altijd onderaan.
  return [...groepen.values()].sort((a, b) => Number(a.key === 'overig') - Number(b.key === 'overig'));
}

/**
 * Urgentie van een actie in woorden die zeggen wanneer je iets doet (Erik 3-12-2026,
 * gekozen boven Urgent/Aandacht/Ter info). Eén bron voor de actiekaart, de kerncijfers
 * op het overzicht, de filterzin en het partnerportaal. De niveaus zelf (crit, warn,
 * info, unk) en het filter ?urgentie= blijven hetzelfde; de score verandert niet.
 * "Nog niet zeker" is nooit "in orde": het telt alleen nu niet mee.
 */
export const URGENTIE_WOORDEN: Record<Level, { tekst: string; uitleg: string }> = {
  crit: { tekst: 'Nu doen', uitleg: 'Weegt zwaar in je urgentie. Pak dit deze week op.' },
  warn: { tekst: 'Binnenkort', uitleg: 'Telt mee in je urgentie. Plan het in de komende weken.' },
  info: { tekst: 'Mag wachten', uitleg: 'Klein punt. Goed om te doen als je toch bezig bent.' },
  unk: { tekst: 'Nog niet zeker', uitleg: 'We weten het nog niet zeker, dus het telt nu niet mee. Dit is niet hetzelfde als in orde.' },
  ok: { tekst: 'Opgelost', uitleg: 'De laatste scan ziet dit niet meer.' },
};

export function leesIndeling(v: string | undefined | null): ActieIndeling {
  return v === 'wie' ? 'wie' : 'onderdeel';
}

/**
 * Filters op /o/:org/acties, voor doorklikken vanaf het overzicht (een tegel, een getal).
 * Combineerbaar. Onbekende waarden negeren we, dan zie je gewoon alles.
 * - onderdeel: een tegel van "Alles in beeld" (AssetGroupKey); de actie telt mee als één van zijn assets daar hoort
 * - urgentie:  crit (Nu doen), warn (Binnenkort) of info (Mag wachten: alles wat niet crit of warn is)
 * - wie:       wie het oplost (ForWho)
 */
export interface ActiesFilter {
  onderdeel?: AssetGroupKey;
  urgentie?: 'crit' | 'warn' | 'info';
  wie?: ForWho;
}

const WIE_SLEUTELS = Object.keys(FOR_WHO_LABELS) as ForWho[];
const GROEP_SLEUTELS = ASSET_GROUPS.map((g) => g.key);

export function leesActiesFilter(q: { onderdeel?: string | null; urgentie?: string | null; wie?: string | null }): ActiesFilter {
  const f: ActiesFilter = {};
  if (q.onderdeel && (GROEP_SLEUTELS as string[]).includes(q.onderdeel)) f.onderdeel = q.onderdeel as AssetGroupKey;
  if (q.urgentie === 'crit' || q.urgentie === 'warn' || q.urgentie === 'info') f.urgentie = q.urgentie;
  if (q.wie && (WIE_SLEUTELS as string[]).includes(q.wie)) f.wie = q.wie as ForWho;
  return f;
}

export function heeftFilter(f: ActiesFilter): boolean {
  return Boolean(f.onderdeel || f.urgentie || f.wie);
}

export function filterActies<T extends { forWho: ForWho; level: string; assets: { group?: AssetGroupKey }[] }>(items: T[], f: ActiesFilter): T[] {
  return items.filter(
    (i) => (!f.onderdeel || i.assets.some((a) => a.group === f.onderdeel)) && (!f.urgentie || (f.urgentie === 'info' ? i.level === 'info' || i.level === 'unk' : i.level === f.urgentie)) && (!f.wie || i.forWho === f.wie),
  );
}

/** Link naar de pagina Acties met filters, bijvoorbeeld vanaf een tegel op het overzicht. */
export function actiesFilterUrl(orgId: string, f: ActiesFilter = {}, indeling: ActieIndeling = 'onderdeel'): string {
  const q = new URLSearchParams();
  if (f.onderdeel) q.set('onderdeel', f.onderdeel);
  if (f.urgentie) q.set('urgentie', f.urgentie);
  if (f.wie) q.set('wie', f.wie);
  if (indeling === 'wie') q.set('indeling', 'wie');
  const s = q.toString();
  return `/o/${orgId}/acties${s ? `?${s}` : ''}`;
}

const WIE_IN_ZIN: Record<ForWho, string> = {
  zelf: 'voor jezelf',
  'it-partner': 'voor je IT-partner',
  webbouwer: 'voor je webbouwer',
  hosting: 'voor je hostingpartij',
  platform: 'voor je platform',
};

/** Eén zin bovenaan: wat er gefilterd is, zoals "3 acties bij Websites en certificaten om nu te doen". */
export function filterZin(aantal: number, f: ActiesFilter): string {
  const een = aantal === 1;
  const bij = f.urgentie === 'crit' ? ' om nu te doen' : f.urgentie === 'warn' ? (een ? ' die binnenkort moet' : ' die binnenkort moeten') : f.urgentie === 'info' ? (een ? ' die mag wachten' : ' die mogen wachten') : '';
  const delen = [`${aantal} ${een ? 'actie' : 'acties'}`];
  if (f.onderdeel) delen.push(`bij ${ASSET_GROUPS.find((g) => g.key === f.onderdeel)!.label}`);
  if (f.wie) delen.push(WIE_IN_ZIN[f.wie]);
  return delen.join(' ') + bij + '.';
}
