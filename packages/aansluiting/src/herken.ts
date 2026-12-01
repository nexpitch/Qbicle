import { isIP } from 'node:net';
import { BEKEND, type RdapGegevens } from '@qbicle/poortscan';

/**
 * Welke internetaansluiting heeft de klant? Alles hier is PASSIEF: we kijken alleen naar
 * openbare registers over het adres waarvandaan de beheerder op kantoor op "Dit is ons
 * kantooradres" klikte. Er gaat niets naar dat adres toe.
 *
 *   - RDAP (RIPE): netnaam en organisatie van het bereik, bijv. "KPN-ZAKELIJK" of "ZIGGO-CM";
 *   - reverse DNS (PTR): de naam die de provider aan het adres gaf, met vaak "static",
 *     "dynamic", "ftth", "dsl" of "cable" erin;
 *   - IP-naar-ASN (Team Cymru, gratis en cachebaar): welk netwerk (AS) het adres aankondigt.
 *
 * Uitkomst per kenmerk mét zekerheid en reden. "vermoedelijk" is een vuistregel, geen feit;
 * de vuistregels per provider zijn aannames die we in de dekkingstest (medio december)
 * per klant controleren. Alleen de Connector (1.1) kan iets met zekerheid zeggen: die vraagt
 * het modem zelf naar zijn adres (zie binnenkant.ts).
 */

export interface AsnGegevens {
  nummer: number;
  /** Naam van het AS, bijv. "KPN KPN National, NL". */
  naam: string | null;
}

export interface HerkenInvoer {
  ip: string;
  rdap: RdapGegevens | null;
  ptr: string[];
  asn: AsnGegevens | null;
}

export type Zekerheid = 'zeker' | 'vermoedelijk' | 'onbekend';

export interface Kenmerk<T extends string> {
  waarde: T;
  zekerheid: Zekerheid;
  /** In gewone taal, voor de klant. */
  reden: string;
}

export const PROVIDERS = ['kpn', 'ziggo', 'odido', 'delta', 'anders', 'onbekend'] as const;
export type ProviderId = (typeof PROVIDERS)[number];

/** Wat voor adres is het? Alleen 'aansluiting' en 'mobiel' zijn een kantoorverbinding. */
export type SoortAdres = 'aansluiting' | 'mobiel' | 'hosting' | 'cloud' | 'cdn' | 'eigen-bereik' | 'onbekend' | 'niet-openbaar';
export type Lijn = 'glasvezel' | 'kabel' | 'dsl' | 'mobiel' | 'onbekend';
export type AdresSoort = 'vast' | 'wisselend' | 'onbekend';
export type Gedeeld = 'ja' | 'nee' | 'onbekend';

export interface Herkenning {
  ip: string;
  ipVersie: 4 | 6;
  soortAdres: SoortAdres;
  provider: { id: ProviderId; naam: string | null };
  zakelijk: boolean;
  lijn: Kenmerk<Lijn>;
  adres: Kenmerk<AdresSoort>;
  gedeeld: Kenmerk<Gedeeld>;
  /** Waar de herkenning op rust, voor de cockpit en de klant ("Waarom denken we dit?"). */
  bronnen: { netnaam: string | null; organisatie: string | null; ptr: string | null; asn: string | null };
}

// --- IP-hulpjes ----------------------------------------------------------------------------

function v4ToInt(ip: string): number {
  return ip.split('.').reduce((n, o) => n * 256 + Number(o), 0) >>> 0;
}
export function inBereikV4(ip: string, net: string, bits: number): boolean {
  if (isIP(ip) !== 4) return false;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return ((v4ToInt(ip) & mask) >>> 0) === ((v4ToInt(net) & mask) >>> 0);
}
/** RFC 6598: het bereik dat providers gebruiken voor gedeelde adressen (CGNAT). */
export function isCgnat(ip: string): boolean {
  return inBereikV4(ip, '100.64.0.0', 10);
}
/** RFC 1918: adressen binnen een eigen netwerk. Zie je die als modemadres, dan zit er nog een modem voor. */
export function isPrive(ip: string): boolean {
  if (isIP(ip) === 6) return /^f[cd]/i.test(ip) || /^fe80:/i.test(ip);
  return inBereikV4(ip, '10.0.0.0', 8) || inBereikV4(ip, '172.16.0.0', 12) || inBereikV4(ip, '192.168.0.0', 16);
}
/** Een IPv4-adres als ::ffff:1.2.3.4 (zo levert Node het soms aan) terug naar 1.2.3.4. */
export function normaalIp(ip: string): string {
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip.trim());
  return m ? m[1]! : ip.trim();
}
function nietOpenbaar(ip: string): boolean {
  if (isIP(ip) === 0) return true;
  if (isPrive(ip) || isCgnat(ip)) return true;
  if (isIP(ip) === 4) return inBereikV4(ip, '127.0.0.0', 8) || inBereikV4(ip, '169.254.0.0', 16) || inBereikV4(ip, '0.0.0.0', 8);
  return ip === '::1';
}

// --- Vuistregels ---------------------------------------------------------------------------

/**
 * Bekende AS-nummers van Nederlandse providers. Alleen nummers die ik zeker weet; de rest
 * vangen we via de naam (RDAP, PTR, AS-naam). Volgorde in de code: eerst nummer, dan naam.
 */
const ASN_PROVIDER: Record<number, ProviderId> = {
  1136: 'kpn', // KPN
  286: 'kpn', // KPN backbone
  33915: 'ziggo', // VodafoneZiggo (Vodafone Libertel)
  9143: 'ziggo', // Ziggo
  6830: 'ziggo', // Liberty Global (oude UPC-bereiken)
};

const PROVIDER_PARTIJ: Record<string, ProviderId> = {
  KPN: 'kpn',
  'Ziggo/VodafoneZiggo': 'ziggo',
  Odido: 'odido',
  'DELTA Fiber': 'delta',
};

const PROVIDER_NAAM: Record<ProviderId, string | null> = {
  kpn: 'KPN',
  ziggo: 'Ziggo',
  odido: 'Odido',
  delta: 'DELTA Fiber',
  anders: null,
  onbekend: null,
};

const MOBIEL = /mobile|mobiel|\bgprs\b|\blte\b|\b[45]g\b|cgn|cgnat|umts|wireless|\bwwan\b/i;
const ZAKELIJK = /zakelijk|business|\bbiz\b|corporate|enterprise|\bzzp\b|\bmkb\b/i;
const PTR_VAST = /(^|[.-])(static|fixed|vast|sta)([.-]|\d|$)/i;
const PTR_WISSELEND = /(^|[.-])(dynamic|dyn|dhcp|pool|dial|ppp)([.-]|\d|$)/i;
const PTR_AANSLUITING = /(dynamic|dyn[.-]|dsl|cable|fiber|fibre|ftth|glas|dhcp|pool|cust|client|business|static|fixed|(^|[.-])cm[.-])/i;
const LIJN_PATRONEN: [RegExp, Lijn][] = [
  [/ftth|fiber|fibre|glas|\bgpon\b|\bfttx?\b/i, 'glasvezel'],
  [/cable|kabel|docsis|(^|[.-])cm[.-]|chello/i, 'kabel'],
  [/\b[av]?dsl|vdsl|adsl|xdsl|\bbbned\b/i, 'dsl'],
];

/**
 * Wat we per provider aannemen als PTR en netnaam niets zeggen. Bron: algemene ervaring,
 * niet in een openbare voorwaardentekst nagelezen. Wordt per klant gecontroleerd in de
 * dekkingstest (kolom "provider" en "adres gewisseld na een week").
 */
const STANDAARD: Record<ProviderId, { lijn: Lijn; adres: AdresSoort; adresReden: string }> = {
  kpn: {
    lijn: 'onbekend',
    adres: 'vast',
    adresReden: 'KPN geeft bij glasvezel en DSL meestal een vast adres, ook bij consumentenabonnementen.',
  },
  ziggo: {
    lijn: 'kabel',
    adres: 'wisselend',
    adresReden: 'Ziggo deelt adressen automatisch uit. Ze wisselen zelden, maar het is geen vast adres tenzij je dat zakelijk hebt afgenomen.',
  },
  odido: { lijn: 'onbekend', adres: 'onbekend', adresReden: 'Bij Odido verschilt het per abonnement of het adres vast is.' },
  delta: { lijn: 'glasvezel', adres: 'onbekend', adresReden: 'Bij DELTA Fiber verschilt het per abonnement of het adres vast is.' },
  anders: { lijn: 'onbekend', adres: 'onbekend', adresReden: 'Voor deze provider weten we niet of het adres vast is.' },
  onbekend: { lijn: 'onbekend', adres: 'onbekend', adresReden: 'We konden de provider niet vaststellen.' },
};

const LIJN_REDEN: Record<Lijn, string> = {
  glasvezel: 'glasvezel',
  kabel: 'kabel (coax)',
  dsl: 'DSL (telefoonlijn)',
  mobiel: 'mobiel internet (4G/5G)',
  onbekend: 'onbekend',
};

/**
 * Herkent de aansluiting achter een openbaar adres. Puur: geen netwerk, geen klok. De
 * opzoekingen zelf (RDAP, PTR, ASN) doet de aanroeper (platform/src/aansluiting.ts).
 */
export function herkenAansluiting(inv: HerkenInvoer): Herkenning {
  const ip = normaalIp(inv.ip);
  const ipVersie = (isIP(ip) === 6 ? 6 : 4) as 4 | 6;
  const ptr = inv.ptr[0]?.toLowerCase().replace(/\.$/, '') ?? null;
  const bronnen = {
    netnaam: inv.rdap?.netnaam ?? null,
    organisatie: inv.rdap?.organisatie ?? null,
    ptr,
    asn: inv.asn ? `AS${inv.asn.nummer}${inv.asn.naam ? ` ${inv.asn.naam}` : ''}` : null,
  };
  const tekst = [bronnen.netnaam, bronnen.organisatie, ...inv.ptr, inv.asn?.naam].filter(Boolean).join(' ');
  const onbekendKenmerk = <T extends string>(waarde: T, reden: string): Kenmerk<T> => ({ waarde, zekerheid: 'onbekend', reden });

  if (nietOpenbaar(ip)) {
    const cg = isCgnat(ip);
    return {
      ip,
      ipVersie,
      soortAdres: 'niet-openbaar',
      provider: { id: 'onbekend', naam: null },
      zakelijk: false,
      lijn: onbekendKenmerk('onbekend', 'Geen openbaar adres.'),
      adres: onbekendKenmerk('onbekend', 'Geen openbaar adres.'),
      gedeeld: cg
        ? { waarde: 'ja', zekerheid: 'zeker', reden: 'Dit adres ligt in het bereik dat providers gebruiken voor gedeelde adressen (CGNAT).' }
        : onbekendKenmerk('onbekend', 'Dit is een adres binnen een eigen netwerk, niet het adres op internet.'),
      bronnen,
    };
  }

  // 1. Wie: CDN, cloud, hosting of provider?
  const bekend = BEKEND.find((b) => b.op.test(tekst));
  let provider: ProviderId = 'onbekend';
  if (inv.asn && ASN_PROVIDER[inv.asn.nummer]) provider = ASN_PROVIDER[inv.asn.nummer]!;
  else if (bekend?.soort === 'provider') provider = PROVIDER_PARTIJ[bekend.partij] ?? 'anders';

  const mobiel = MOBIEL.test(tekst);
  let soortAdres: SoortAdres;
  if (provider !== 'onbekend') soortAdres = mobiel ? 'mobiel' : 'aansluiting';
  else if (bekend && bekend.soort !== 'provider') soortAdres = bekend.soort;
  else if (mobiel) soortAdres = 'mobiel';
  else if (inv.ptr.some((p) => PTR_AANSLUITING.test(p))) soortAdres = 'aansluiting';
  else soortAdres = 'onbekend';

  if (soortAdres === 'aansluiting' && provider === 'onbekend') provider = 'anders';
  const providerNaam = PROVIDER_NAAM[provider] ?? bronnen.organisatie ?? inv.asn?.naam ?? null;
  const zakelijk = ZAKELIJK.test(tekst);
  const std = STANDAARD[provider];

  if (soortAdres === 'hosting' || soortAdres === 'cloud' || soortAdres === 'cdn') {
    const wie = bekend?.partij ?? 'een hosting- of cloudpartij';
    return {
      ip,
      ipVersie,
      soortAdres,
      provider: { id: 'onbekend', naam: wie },
      zakelijk: false,
      lijn: onbekendKenmerk('onbekend', `Dit adres is van ${wie}, niet van een internetprovider.`),
      adres: onbekendKenmerk('onbekend', `Dit adres is van ${wie}.`),
      gedeeld: { waarde: 'ja', zekerheid: 'vermoedelijk', reden: `Via ${wie} (bijvoorbeeld een VPN) delen veel gebruikers één adres.` },
      bronnen,
    };
  }

  // 2. Soort lijn.
  let lijn: Kenmerk<Lijn>;
  const lijnUitNaam = LIJN_PATRONEN.find(([re]) => re.test(tekst))?.[1];
  if (soortAdres === 'mobiel') lijn = { waarde: 'mobiel', zekerheid: 'vermoedelijk', reden: 'De naam van het netwerk wijst op mobiel internet.' };
  else if (lijnUitNaam) lijn = { waarde: lijnUitNaam, zekerheid: 'vermoedelijk', reden: `De naam die de provider aan het adres gaf wijst op ${LIJN_REDEN[lijnUitNaam]}.` };
  else if (std.lijn !== 'onbekend') lijn = { waarde: std.lijn, zekerheid: 'vermoedelijk', reden: `${providerNaam} levert meestal ${LIJN_REDEN[std.lijn]}.` };
  else lijn = onbekendKenmerk('onbekend', 'Uit de openbare gegevens blijkt niet of het glasvezel, kabel of DSL is.');

  // 3. Vast of wisselend adres. De naam die de provider zelf gaf weegt het zwaarst.
  let adres: Kenmerk<AdresSoort>;
  const ptrTekst = inv.ptr.join(' ');
  if (soortAdres === 'mobiel') adres = { waarde: 'wisselend', zekerheid: 'vermoedelijk', reden: 'Bij mobiel internet wisselt het adres meestal.' };
  else if (PTR_VAST.test(ptrTekst)) adres = { waarde: 'vast', zekerheid: 'vermoedelijk', reden: 'De provider noemt dit adres zelf "static" of "fixed".' };
  else if (PTR_WISSELEND.test(ptrTekst)) adres = { waarde: 'wisselend', zekerheid: 'vermoedelijk', reden: 'De provider noemt dit adres zelf "dynamic" of "pool".' };
  else if (zakelijk && (provider === 'kpn' || provider === 'ziggo'))
    adres = { waarde: 'vast', zekerheid: 'vermoedelijk', reden: `Het adres ligt in een zakelijk bereik van ${providerNaam}; daar is het adres meestal vast.` };
  else if (std.adres !== 'onbekend') adres = { waarde: std.adres, zekerheid: 'vermoedelijk', reden: std.adresReden };
  else adres = onbekendKenmerk('onbekend', std.adresReden);

  // 4. Gedeeld adres (CGNAT). Van buiten nooit zeker; de Connector kan het wel vaststellen.
  let gedeeld: Kenmerk<Gedeeld>;
  if (soortAdres === 'mobiel')
    gedeeld = { waarde: 'ja', zekerheid: 'vermoedelijk', reden: 'Bij mobiel internet delen meestal veel klanten één adres (CGNAT). Wat op dit adres te zien is, is dan niet alleen van jullie.' };
  else if (provider === 'kpn' || provider === 'ziggo')
    gedeeld = { waarde: 'nee', zekerheid: 'vermoedelijk', reden: `Bij een vaste lijn van ${providerNaam} heeft het modem meestal een eigen adres.` };
  else gedeeld = onbekendKenmerk('onbekend', 'Of jullie dit adres met andere klanten delen, kunnen we van buiten niet zien.');

  return { ip, ipVersie, soortAdres, provider: { id: provider, naam: providerNaam }, zakelijk, lijn, adres, gedeeld, bronnen };
}

/** Korte omschrijving, bijv. "KPN glasvezel, vermoedelijk vast adres". */
export function omschrijving(h: Herkenning): string {
  if (h.soortAdres === 'niet-openbaar') return 'geen openbaar adres';
  if (h.soortAdres === 'hosting' || h.soortAdres === 'cloud' || h.soortAdres === 'cdn') return `adres van ${h.provider.naam ?? 'een hosting- of cloudpartij'}`;
  const wie = h.provider.naam ?? 'onbekende provider';
  const lijn = h.lijn.waarde !== 'onbekend' ? ` ${LIJN_REDEN[h.lijn.waarde].replace(/ \(.*\)$/, '')}` : '';
  const zak = h.zakelijk ? ' zakelijk' : '';
  const adres =
    h.adres.waarde === 'onbekend' ? 'vast of wisselend adres onbekend' : `${h.adres.zekerheid === 'zeker' ? '' : 'vermoedelijk '}${h.adres.waarde} adres`;
  return `${wie}${zak}${lijn}, ${adres}`;
}
