import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KOPPELINGEN, type KoppelingId } from './catalogus.ts';

/**
 * Cloud-, hosting- en opslagpartijen (bij "Cloud, servers en opslag").
 *
 * Naast de grote clouds met een alleen-lezen koppeling (AWS, Azure, Google Cloud)
 * staan MKB-systemen vaak bij lokale partijen: TransIP, Hostnet, Leaseweb, een NAS
 * op kantoor. Die hebben meestal geen API waarmee we instellingen kunnen lezen.
 * De klant registreert ze dan zelf; de status is eerlijk "niet gecontroleerd",
 * want niet gecontroleerd is niet hetzelfde als in orde.
 *
 * De partijen staan in config/cloud-partijen.json en zijn zonder code uit te breiden.
 * Staat een partij er niet in, dan kiest de klant "Anders, namelijk ...".
 */

export const PARTIJ_SOORTEN = ['cloud', 'datacenter', 'hosting', 'opslag', 'nas', 'cdn'] as const;
export type PartijSoort = (typeof PARTIJ_SOORTEN)[number];

export const PARTIJ_SOORT_NAAM: Record<PartijSoort, string> = {
  cloud: 'Cloud',
  datacenter: 'Datacenter en servers',
  hosting: 'Webhosting',
  opslag: 'Bestanden en opslag',
  nas: 'NAS op kantoor',
  cdn: 'Beschermlaag (CDN)',
};

export interface CloudPartij {
  id: string;
  naam: string;
  aliassen: string[];
  soort: PartijSoort;
  /** Landcode van het hoofdkantoor. */
  land: string;
  /** Moederbedrijf, als dat voor de klant herkenbaar is (bijv. group.one). */
  groep: string | null;
  /** Koppeling met alleen-lezen API, of null: dan alleen handmatig. */
  koppeling: KoppelingId | null;
  website: string;
  herkenning: { namen: string[]; asn: number[] };
  notitie: string | null;
}

const here = dirname(fileURLToPath(import.meta.url));
const KOPPELING_IDS = new Set<string>(KOPPELINGEN.map((k) => k.id));

export function laadCloudPartijen(path = process.env.QBICLE_CLOUD_PARTIJEN_BESTAND ?? join(here, '../../../config/cloud-partijen.json')): CloudPartij[] {
  return leesCloudPartijen(JSON.parse(readFileSync(path, 'utf8')));
}

/** Controleert de catalogus streng: een fout in de data moet bij het opstarten opvallen, niet bij een klant. */
export function leesCloudPartijen(raw: unknown): CloudPartij[] {
  const lijst = (raw as { partijen?: unknown })?.partijen;
  if (!Array.isArray(lijst)) throw new Error('cloud-partijen.json: "partijen" ontbreekt');
  const ids = new Set<string>();
  return lijst.map((p: Record<string, unknown>, i) => {
    const waar = `cloud-partijen.json: partij ${i + 1}`;
    if (typeof p.id !== 'string' || !/^[a-z0-9-]{2,40}$/.test(p.id)) throw new Error(`${waar} heeft geen geldig id`);
    if (ids.has(p.id)) throw new Error(`${waar}: id "${p.id}" komt twee keer voor`);
    ids.add(p.id);
    if (typeof p.naam !== 'string' || !p.naam.trim()) throw new Error(`${waar} mist een naam`);
    if (!PARTIJ_SOORTEN.includes(p.soort as PartijSoort)) throw new Error(`${waar}: onbekende soort "${String(p.soort)}"`);
    if (typeof p.website !== 'string' || !/^https:\/\//.test(p.website)) throw new Error(`${waar} mist een https-website`);
    if (p.koppeling !== null && !KOPPELING_IDS.has(String(p.koppeling))) throw new Error(`${waar}: koppeling "${String(p.koppeling)}" bestaat niet`);
    const h = (p.herkenning ?? {}) as { namen?: unknown; asn?: unknown };
    const namen = Array.isArray(h.namen) ? h.namen.map((x) => String(x).toLowerCase().replace(/^\.|\.$/g, '')) : [];
    const asn = Array.isArray(h.asn) ? h.asn.map(Number) : [];
    if (asn.some((n) => !Number.isInteger(n) || n <= 0)) throw new Error(`${waar}: ongeldig ASN`);
    return {
      id: p.id,
      naam: p.naam.trim(),
      aliassen: Array.isArray(p.aliassen) ? p.aliassen.map(String) : [],
      soort: p.soort as PartijSoort,
      land: typeof p.land === 'string' ? p.land.toUpperCase() : '',
      groep: typeof p.groep === 'string' ? p.groep : null,
      koppeling: (p.koppeling ?? null) as KoppelingId | null,
      website: p.website,
      herkenning: { namen, asn },
      notitie: typeof p.notitie === 'string' ? p.notitie : null,
    };
  });
}

let cached: CloudPartij[] | undefined;
export function cloudPartijen(): CloudPartij[] {
  return (cached ??= laadCloudPartijen());
}

export function vindCloudPartij(id: string, lijst = cloudPartijen()): CloudPartij | undefined {
  return lijst.find((p) => p.id === id);
}

// Herkenning uit de scan ---------------------------------------------------------------

/** Wat de scan per website zag. Alles optioneel: we gebruiken wat er is. */
export interface PartijSignalen {
  /** Website of domein waar het bij hoort, voor de uitleg. */
  bron: string;
  cnames?: string[];
  ptrs?: string[];
  /** Netwerkeigenaar (ASN) van het IP-adres. */
  asn?: number | null;
  /**
   * Naam die de bestaande hostingherkenning al gaf (bijv. "TransIP"), met haar zekerheid.
   * soort 'platform' = websiteplatform zoals Wix, Squarespace of Shopify.
   */
  hosting?: { naam: string; zekerheid: 'zeker' | 'waarschijnlijk'; bron: string; soort?: string | undefined } | null;
}

/**
 * Draait de website op een websiteplatform (Wix, Squarespace, Shopify, Webflow, Jimdo ...),
 * dan kiest dat platform het netwerk en de beschermlaag (bijv. Cloudflare). De klant heeft
 * daar niets over te zeggen, dus een partij die we daaraan zien is geen partij van de klant.
 */
export const isWebsiteplatform = (s: PartijSignalen) => s.hosting?.soort === 'platform';

export type HerkenZekerheid = 'zeker' | 'waarschijnlijk' | 'mogelijk';

export interface HerkendePartij {
  partij: CloudPartij;
  zekerheid: HerkenZekerheid;
  /** Waar we het aan zien, in gewone taal. */
  bewijs: string[];
}

const RANG: Record<HerkenZekerheid, number> = { zeker: 3, waarschijnlijk: 2, mogelijk: 1 };

function eindigtOp(host: string, achtervoegsel: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  return h === achtervoegsel || h.endsWith(`.${achtervoegsel}`);
}

const zelfdeNaam = (p: CloudPartij, naam: string) => {
  const n = naam.trim().toLowerCase();
  return p.naam.toLowerCase() === n || p.aliassen.some((a) => a.toLowerCase() === n);
};

/**
 * Welke partijen zien we in de scan? Per partij de sterkste zekerheid en al het bewijs.
 * - Naam uit de website zelf (platformkenmerken): zeker.
 * - CNAME of servernaam (PTR) op een naam van de partij: waarschijnlijk.
 * - Alleen het netwerk (ASN): mogelijk, want een hoster kan bij een ander datacenter staan.
 * - Website op een websiteplatform (Wix e.d.): geen partijen uit CNAME, servernaam of netwerk,
 *   want die kiest het platform. Dat voorstellen is alleen verwarrend.
 */
export function herkenPartijen(signalen: PartijSignalen[], lijst = cloudPartijen()): HerkendePartij[] {
  const gevonden = new Map<string, HerkendePartij>();
  const voegToe = (partij: CloudPartij, zekerheid: HerkenZekerheid, bewijs: string) => {
    const nu = gevonden.get(partij.id);
    if (!nu) return void gevonden.set(partij.id, { partij, zekerheid, bewijs: [bewijs] });
    if (RANG[zekerheid] > RANG[nu.zekerheid]) nu.zekerheid = zekerheid;
    if (!nu.bewijs.includes(bewijs) && nu.bewijs.length < 5) nu.bewijs.push(bewijs);
  };
  for (const s of signalen) {
    for (const p of lijst) {
      const viaNaam = Boolean(s.hosting && zelfdeNaam(p, s.hosting.naam));
      if (viaNaam) voegToe(p, s.hosting!.zekerheid === 'zeker' ? 'zeker' : 'waarschijnlijk', `${s.bron}: ${s.hosting!.bron}`);
      if (isWebsiteplatform(s)) continue;
      // De hostingherkenning gebruikte dezelfde CNAME en servernaam al; die niet nog eens als bewijs noemen.
      for (const naam of viaNaam ? [] : (s.cnames ?? [])) {
        if (p.herkenning.namen.some((a) => eindigtOp(naam, a))) voegToe(p, 'waarschijnlijk', `${s.bron} verwijst naar ${naam.replace(/\.$/, '')}`);
      }
      for (const naam of viaNaam ? [] : (s.ptrs ?? [])) {
        if (p.herkenning.namen.some((a) => eindigtOp(naam, a))) voegToe(p, 'waarschijnlijk', `de server van ${s.bron} heet ${naam.replace(/\.$/, '')}`);
      }
      if (s.asn && p.herkenning.asn.includes(s.asn)) {
        voegToe(p, 'mogelijk', `het IP-adres van ${s.bron} valt in het netwerk van ${p.naam} (AS${s.asn})`);
      }
    }
  }
  return [...gevonden.values()].sort((a, b) => RANG[b.zekerheid] - RANG[a.zekerheid] || a.partij.naam.localeCompare(b.partij.naam, 'nl'));
}

// Status van een geregistreerde partij ---------------------------------------------------

/**
 * - via_koppeling: de partij wordt gecontroleerd via een actieve koppeling.
 * - koppeling_mogelijk: er is een koppeling, maar die staat nog niet aan.
 * - niet_gecontroleerd: geen API; Qbicle ziet alleen wat van buiten zichtbaar is.
 */
export type PartijControle = 'via_koppeling' | 'koppeling_mogelijk' | 'niet_gecontroleerd';

export function partijControle(partij: CloudPartij | null, actieveKoppelingen: ReadonlySet<string>): PartijControle {
  if (!partij?.koppeling) return 'niet_gecontroleerd';
  return actieveKoppelingen.has(partij.koppeling) ? 'via_koppeling' : 'koppeling_mogelijk';
}
