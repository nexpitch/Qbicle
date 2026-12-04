import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { mailDienstVoor } from './dekking.ts';
import { mailHostsVan, type Dashboard } from './dashboard.ts';
import { many } from './db.ts';
import { PlatformError } from './errors.ts';
import { ZELF_TE_DOEN } from './oplossen.ts';
import { authorize } from './organizations.ts';

/**
 * Aan de slag: een korte lijst eerste stappen bovenaan het overzicht (Erik, 30-11-2026,
 * naar voorbeeld van Intruder "Get started"). Eén getal (3 van 7), de eerstvolgende stap
 * groot, de rest als één regel. Waar we het kunnen zien vinken we de stap zelf af
 * (domein bevestigd, koppeling actief); anders kiest de klant "Klaar" of "Gebruiken we
 * niet". De gids verdwijnt als alles klaar is.
 */

export const STAP_KEYS = [
  'domein-toevoegen',
  'domein-bevestigen',
  'wordpress-verbinden',
  'mail-beschermen',
  'kantoor-koppelen',
  'bedrijfskern',
  'eerste-actie',
  'team-uitnodigen',
  'bedrijfsprofiel',
  'nis2-check',
  'lek-contact',
  'scanadressen',
] as const;
export type StapKey = (typeof STAP_KEYS)[number];
/** Niet een stap: "Niet meer tonen" voor de hele gids. */
export const GIDS_VERBORGEN = 'verborgen';

export type StapStatus = 'gedaan' | 'overgeslagen' | 'open' | 'wacht';

export interface GidsStap {
  key: StapKey;
  titel: string;
  /** Eén zin: wat en waarom. */
  uitleg: string;
  status: StapStatus;
  /** Waarom de stap nog wacht (bijv. "Kan na de eerste scan"). */
  wachtTekst?: string;
  /** De ene knop die de stap uitvoert. */
  knop: { label: string; href: string } | null;
  /** Vinken we zelf af? Anders "Klaar"-knop. */
  automatisch: boolean;
  /** Tekst voor "Gebruiken we niet", of null als overslaan niet kan. */
  overslaan: string | null;
  /** Alleen bij scanadressen: wat de klant kopieert en waarom. */
  kopieer?: { waarde: string; label: string };
  waarom?: string;
}

export interface Startgids {
  stappen: GidsStap[];
  gedaan: number;
  totaal: number;
  /** Eerstvolgende stap die de klant nu kan doen (niet "wacht"), of null. */
  volgende: GidsStap | null;
  /** Alles gedaan of overgeslagen, of de klant koos "Niet meer tonen": niet tonen. */
  verbergen: boolean;
}

// Scanadressen --------------------------------------------------------------------------

export interface ScanAdressen {
  adressen: string[];
  /** Zet de stap aan: alleen als onze scans er echt last van kunnen hebben. */
  nodig: boolean;
}

const DEFAULT_FILE = join(dirname(fileURLToPath(import.meta.url)), '../../../config/scanadressen.json');

/** "1.2.3.4" of "1.2.3.0/24" (IPv4/IPv6). Al het andere weigeren: nooit iets verzinnen of half tonen. */
export function geldigAdres(s: string): boolean {
  const [ip, bits, ...rest] = s.trim().split('/');
  if (rest.length || !ip) return false;
  const v = isIP(ip);
  if (!v) return false;
  if (bits === undefined) return true;
  if (!/^\d{1,3}$/.test(bits)) return false;
  return Number(bits) <= (v === 4 ? 32 : 128);
}

export function parseScanAdressen(raw: unknown, env: NodeJS.ProcessEnv = process.env): ScanAdressen {
  const r = (raw ?? {}) as { adressen?: unknown; nodig?: unknown };
  const lijst = env.QBICLE_SCAN_ADRESSEN !== undefined ? env.QBICLE_SCAN_ADRESSEN.split(/[\s,;]+/) : Array.isArray(r.adressen) ? r.adressen : [];
  const adressen = [...new Set(lijst.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean))];
  const fout = adressen.filter((a) => !geldigAdres(a));
  if (fout.length) throw new Error(`Ongeldige scanadressen: ${fout.join(', ')}`);
  const nodig = env.QBICLE_SCAN_ADRESSEN_NODIG !== undefined ? env.QBICLE_SCAN_ADRESSEN_NODIG === '1' : r.nodig === true;
  return { adressen, nodig };
}

export function loadScanAdressen(file = process.env.QBICLE_SCAN_ADRESSEN_BESTAND || DEFAULT_FILE): ScanAdressen {
  return parseScanAdressen(JSON.parse(readFileSync(file, 'utf8')));
}

// De gids opbouwen (puur, zodat hij goed te testen is) ----------------------------------

const MAIL_ACTIES = ['spf-instellen', 'spf-repareren', 'dmarc-instellen', 'dmarc-aanscherpen'];
const KANTOOR_KOPPELINGEN = ['microsoft365', 'google-workspace'];

export interface GidsInput {
  base: string;
  d: Pick<Dashboard, 'domains' | 'scanPlan' | 'lastScanAt' | 'mailMx' | 'actions' | 'assets' | 'counts'>;
  /** Ids van actieve koppelingen. */
  gekoppeld: string[];
  /** Afgevinkte of bevestigde acties uit de checklist. */
  actiesGedaan: number;
  leden: number;
  uitnodigingen: number;
  lekContact: boolean;
  /** Branche en aantal medewerkers ingevuld. Weggelaten: geen stap (oude aanroepen). */
  bedrijfsprofiel?: boolean;
  handmatig: Map<string, 'gedaan' | 'overgeslagen'>;
  scanAdressen: ScanAdressen;
  /**
   * Websites waarop de scan WordPress herkende, met de stand van de Qbicle-plug-in. Leeg of weg:
   * geen stap. Alleen meegeven als het pakket de plug-in heeft.
   */
  wordpress?: { assetId: string; site: string; gekoppeld: boolean }[];
  /**
   * "Waar draait je bedrijf op?" (QBICLE_SCORE_CONTEXT): de titels van wat Qbicle voorstelt en of de
   * klant al koos. Weg of zonder voorstel: geen stap.
   */
  bedrijfskern?: { voorstel: string[]; bevestigd: boolean };
  /** NIS2-check: alleen als het kan gelden en de klant nog niet koos (nis2Stand). */
  nis2?: { vragen: boolean; gekozen: boolean; zin: string };
}

const uitlegHref = (base: string, a: Dashboard['actions'][number]) =>
  a.assets[0] ? `${base}/assets/${a.assets[0].id}?uitleg=${encodeURIComponent(a.key)}#uitleg` : `${base}/acties`;

export function bouwStartgids(i: GidsInput): Startgids {
  const { base, d } = i;
  const gescand = Boolean(d.lastScanAt);
  const naScan = 'Kan zodra de eerste scan klaar is.';
  const stappen: GidsStap[] = [];
  const auto = (b: boolean): StapStatus => (b ? 'gedaan' : 'open');

  stappen.push({
    key: 'domein-toevoegen',
    titel: 'Voeg je domein toe',
    uitleg: 'Het domein van je website en e-mail. Daar zoeken we de rest bij.',
    status: auto(d.domains.total > 0),
    knop: { label: 'Domein toevoegen', href: `${base}/assets?onderdeel=domeinen` },
    automatisch: true,
    overslaan: null,
  });

  stappen.push({
    key: 'domein-bevestigen',
    titel: 'Bevestig dat het domein van jullie is',
    uitleg: 'Met één DNS-regel of een mail naar admin@ of postmaster@. Daarna start de eerste scan.',
    status: d.domains.verified > 0 ? 'gedaan' : d.domains.total > 0 ? 'open' : 'wacht',
    ...(d.domains.total > 0 ? {} : { wachtTekst: 'Kan zodra je een domein hebt toegevoegd.' }),
    knop: { label: 'Domein bevestigen', href: `${base}/assets?onderdeel=domeinen` },
    automatisch: true,
    overslaan: null,
  });

  // WordPress herkend: meteen de stap naar de plug-in, direct na het domein (Erik, 1-12-2026).
  // Verschijnt pas als de scan WordPress zag; vinkt zichzelf af zodra elke WordPress-site verbonden is.
  const wp = i.wordpress ?? [];
  if (wp.length) {
    const open = wp.find((x) => !x.gekoppeld);
    const naam = open?.site.replace(/^https?:\/\//, '').replace(/\/$/, '') ?? '';
    stappen.push({
      key: 'wordpress-verbinden',
      titel: 'Verbind WordPress voor een scherpere check',
      uitleg: open
        ? `${naam} draait op WordPress. Met de Qbicle-plug-in zien we ook verborgen plug-ins, updates en back-ups. Alleen-lezen.`
        : 'Je WordPress-site is verbonden.',
      status: open ? 'open' : 'gedaan',
      knop: { label: 'Verbind WordPress', href: `${base}/assets/${(open ?? wp[0]!).assetId}#wpk-kop` },
      automatisch: true,
      overslaan: 'Niet nu',
    });
  }

  // E-mail: alleen als het domein mail ontvangt. "Zeker geen mail" = geen stap.
  if (d.mailMx !== 'geen') {
    const open = d.actions.filter((a) => MAIL_ACTIES.includes(a.key));
    stappen.push({
      key: 'mail-beschermen',
      titel: 'Bescherm je e-mail tegen nabootsing',
      uitleg: 'Met SPF en DMARC kan niemand anders zomaar mailen uit jullie naam. Meestal kun je dit zelf.',
      status: !gescand ? 'wacht' : open.length ? 'open' : 'gedaan',
      ...(gescand ? {} : { wachtTekst: naScan }),
      knop: open[0] ? { label: 'Laat zien hoe', href: uitlegHref(base, open[0]) } : { label: 'Bekijk je e-mail', href: `${base}/assets?soort=mail` },
      automatisch: true,
      overslaan: null,
    });
  }

  // Microsoft 365 of Google Workspace: we noemen de dienst die we aan je mailservers herkennen.
  const dienst = mailDienstVoor(mailHostsVan(d.assets));
  const naam = dienst && dienst.id !== 'anders' ? dienst.naam : null;
  stappen.push({
    key: 'kantoor-koppelen',
    titel: naam ? `Koppel ${naam}` : 'Koppel Microsoft 365 of Google Workspace',
    uitleg: 'Alleen-lezen. Dan zien we ook of inloggen met een tweede stap aanstaat en wie beheerder is.',
    status: KANTOOR_KOPPELINGEN.some((k) => i.gekoppeld.includes(k)) ? 'gedaan' : 'open',
    knop: { label: 'Koppelen', href: dienst && dienst.id !== 'anders' ? `${base}/koppelingen/${dienst.id}` : `${base}/koppelingen` },
    automatisch: true,
    overslaan: 'Gebruiken we niet',
  });

  // Waar draait je bedrijf op? Eén vraag met een voorstel; bepaalt wat bovenaan de acties staat.
  const kern = i.bedrijfskern;
  if (kern && (kern.voorstel.length || kern.bevestigd)) {
    const t = [...new Set(kern.voorstel.map((x) => x.charAt(0).toLowerCase() + x.slice(1)))].slice(0, 3);
    const lijst = t.length > 1 ? `${t.slice(0, -1).join(', ')} en ${t.at(-1)}` : (t[0] ?? '');
    stappen.push({
      key: 'bedrijfskern',
      titel: 'Kies waar je bedrijf op draait',
      uitleg: kern.bevestigd
        ? 'Problemen op wat je bedrijf het hardst raakt, staan bovenaan je acties.'
        : `Wij denken: ${lijst}. Problemen daar zetten we bovenaan je acties. Klopt dat?`,
      status: auto(kern.bevestigd),
      knop: { label: 'Bekijken en bevestigen', href: `${base}/waar-draait-je-bedrijf-op` },
      automatisch: true,
      overslaan: 'Niet nu',
    });
  }

  // Eerste actie: de makkelijkste die je zelf kunt doen, anders de belangrijkste.
  const eerste = d.actions.find((a) => ZELF_TE_DOEN.has(a.key)) ?? d.actions[0];
  const opgelost = i.actiesGedaan > 0 || d.counts.resolved > 0 || (gescand && d.actions.length === 0);
  stappen.push({
    key: 'eerste-actie',
    titel: 'Los je eerste actie op',
    uitleg: eerste && !opgelost ? `Begin hier: ${eerste.title.charAt(0).toLowerCase()}${eerste.title.slice(1)}.` : 'We zetten de acties op volgorde van belang. Begin met de bovenste.',
    status: !gescand ? 'wacht' : opgelost ? 'gedaan' : 'open',
    ...(gescand ? {} : { wachtTekst: naScan }),
    knop: eerste ? { label: 'Laat zien hoe', href: uitlegHref(base, eerste) } : { label: 'Naar de acties', href: `${base}/acties` },
    automatisch: true,
    overslaan: null,
  });

  stappen.push({
    key: 'team-uitnodigen',
    titel: 'Nodig je IT-partner of een collega uit',
    uitleg: 'Dan kan die de technische acties oppakken en ziet die dezelfde lijst.',
    status: auto(i.leden > 1 || i.uitnodigingen > 0),
    knop: { label: 'Uitnodigen', href: `${base}/account#gebruikers` },
    automatisch: true,
    overslaan: 'Ik doe het alleen',
  });

  if (i.bedrijfsprofiel !== undefined) {
    stappen.push({
      key: 'bedrijfsprofiel',
      titel: 'Vertel kort wat voor bedrijf jullie zijn',
      uitleg: 'Branche en aantal medewerkers. Twee keuzes, zodat onze adviezen beter bij jullie passen.',
      status: auto(i.bedrijfsprofiel),
      knop: { label: 'Invullen', href: `${base}/account#bedrijfsprofiel` },
      automatisch: true,
      overslaan: 'Niet nu',
    });
  }

  if (i.nis2 && (i.nis2.vragen || i.nis2.gekozen)) {
    stappen.push({
      key: 'nis2-check',
      titel: 'Check of NIS2 voor jullie geldt',
      uitleg: i.nis2.gekozen ? 'Je hebt aangegeven of NIS2 (de Cyberbeveiligingswet) voor jullie geldt.' : i.nis2.zin,
      status: auto(i.nis2.gekozen),
      knop: { label: 'Check het', href: `${base}/account#nis2` },
      automatisch: true,
      overslaan: 'Niet nu',
    });
  }

  stappen.push({
    key: 'lek-contact',
    titel: 'Kies wie we waarschuwen bij een urgent lek',
    uitleg: 'Een naam en telefoonnummer, zodat we bij spoed iemand bereiken die kan handelen.',
    status: auto(i.lekContact),
    knop: { label: 'Contact invullen', href: `${base}/account#contactpersonen` },
    automatisch: true,
    overslaan: null,
  });

  // Alleen als onze scans er last van kunnen hebben, en alleen met echte adressen.
  if (i.scanAdressen.nodig && i.scanAdressen.adressen.length) {
    stappen.push({
      key: 'scanadressen',
      titel: 'Laat onze scans door je firewall',
      uitleg: 'Heb je een firewall of websitebescherming (WAF)? Zet dan deze adressen op de lijst van toegestane bezoekers.',
      status: 'open',
      knop: null,
      automatisch: false,
      overslaan: 'Hebben we niet',
      kopieer: { waarde: i.scanAdressen.adressen.join(', '), label: 'scanadressen' },
      waarom:
        'Een firewall houdt onbekende bezoekers soms tegen. Dan zien wij minder dan een aanvaller die het blijft proberen, en lijkt alles in orde terwijl we het niet konden bekijken. We kijken alleen, we proberen nooit in te breken. Weet je het niet? Stuur dit door naar je IT-partner.',
    });
  }

  // Handmatige keuzes tellen alleen voor stappen die we niet zelf zien (of die je overslaat).
  for (const s of stappen) {
    const h = i.handmatig.get(s.key);
    if (s.status === 'gedaan' || !h) continue;
    if (h === 'overgeslagen' && s.overslaan) s.status = 'overgeslagen';
    else if (h === 'gedaan' && !s.automatisch) s.status = 'gedaan';
  }

  const gedaan = stappen.filter((s) => s.status === 'gedaan' || s.status === 'overgeslagen').length;
  return {
    stappen,
    gedaan,
    totaal: stappen.length,
    volgende: stappen.find((s) => s.status === 'open') ?? null,
    verbergen: gedaan === stappen.length || i.handmatig.has(GIDS_VERBORGEN),
  };
}

// Database ------------------------------------------------------------------------------

export async function getStartgidsKeuzes(p: Platform, userId: string, organizationId: string): Promise<Map<string, 'gedaan' | 'overgeslagen'>> {
  await authorize(p.pool, userId, organizationId, 'org:lezen');
  const rows = await many<{ stap: string; status: 'gedaan' | 'overgeslagen' }>(p.pool, 'SELECT stap, status FROM startgids_stap WHERE organization_id = $1', [organizationId]);
  return new Map(rows.map((r) => [r.stap, r.status]));
}

/** "Klaar", "Gebruiken we niet", "Niet meer tonen", of terugzetten (status null). */
export async function setStartgidsStap(
  p: Platform,
  actor: Actor & { userId: string },
  organizationId: string,
  stap: string,
  status: 'gedaan' | 'overgeslagen' | null,
): Promise<void> {
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  if (!(STAP_KEYS as readonly string[]).includes(stap) && stap !== GIDS_VERBORGEN) throw new PlatformError('niet_gevonden', 'Deze stap bestaat niet.');
  if (status !== null && status !== 'gedaan' && status !== 'overgeslagen') throw new PlatformError('ongeldige_invoer', 'Onbekende status.');
  if (status === null) {
    await p.pool.query('DELETE FROM startgids_stap WHERE organization_id = $1 AND stap = $2', [organizationId, stap]);
  } else {
    await p.pool.query(
      `INSERT INTO startgids_stap (organization_id, stap, status, updated_by) VALUES ($1, $2, $3, $4)
       ON CONFLICT (organization_id, stap) DO UPDATE SET status = EXCLUDED.status, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [organizationId, stap, status, actor.userId],
    );
  }
  await audit(p.pool, actor, { organizationId, action: 'startgids.stap', subject: `${stap}: ${status ?? 'terug'}` });
}
