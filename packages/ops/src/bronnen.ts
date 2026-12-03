import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Bronnenregister (config/bronnen.json): elke lijst, database of regelset die Qbicle
 * gebruikt en die kan verouderen. Elke bron heeft een eigenaar, licentie, controledatum
 * en vaste herhaling. De cockpit toont hiermee of alle bronnen actueel zijn; de wekelijkse
 * workflow (npm run bronnen:bijwerken) ververst de snapshots en zet de controledatum.
 * Werkwijze en wie wat mag goedkeuren: docs/bronnen.md.
 */

export const BRON_SOORTEN = ['snapshot', 'live', 'eigen-lijst', 'regels'] as const;
export const BRON_IMPACT = ['data', 'score', 'klantgedrag', 'juridisch', 'kosten'] as const;

export interface BronLimieten {
  /** Minder entries dan dit: de verversing is verdacht en wordt niet overgenomen. */
  minAantal?: number;
  /** Meer dan dit percentage verdwenen entries: naar een mens. */
  maxVerwijderdProcent?: number;
  /** Meer dan dit percentage gewijzigde entries: naar een mens. */
  maxGewijzigdProcent?: number;
}

export interface Bron {
  id: string;
  naam: string;
  soort: (typeof BRON_SOORTEN)[number];
  url: string;
  licentie: string;
  waarvoor: string;
  bestanden: string[];
  eigenaar: string;
  frequentieDagen: number;
  /** ISO-datum (JJJJ-MM-DD) van de laatste controle. */
  laatsteControle: string;
  impact: (typeof BRON_IMPACT)[number];
  /** Een verversing die alle validaties haalt mag zonder inhoudelijke review naar main. */
  automatisch: boolean;
  valideerregel: string;
  /** npm-script dat de snapshot ververst; krijgt een uitvoerpad als argument. */
  bijwerken?: string;
  /** GitHub-repository (eigenaar/naam) waarvan we de licentie elke keer controleren. */
  licentieGithub?: string;
  limieten?: BronLimieten;
  /** Sleutel → verwachte gevoelige waarde (zie bronnen-bijwerken.ts); moet blijven bestaan. */
  steekproef?: Record<string, string>;
  kosten?: string;
}

export interface BronnenRegister {
  _uitleg?: string;
  bronnen: Bron[];
}

export const BRONNEN_BESTAND = join(dirname(fileURLToPath(import.meta.url)), '../../../config/bronnen.json');

const DATUM = /^\d{4}-\d{2}-\d{2}$/;

function fout(msg: string): never {
  throw new Error(`config/bronnen.json: ${msg}`);
}

/** Controleert het register: verplichte velden, geldige datums, unieke id's. */
export function parseBronnenRegister(raw: unknown): BronnenRegister {
  const r = raw as Record<string, unknown>;
  if (!r || typeof r !== 'object' || !Array.isArray(r.bronnen)) fout('verwacht { bronnen: [...] }');
  const ids = new Set<string>();
  for (const [i, b] of (r.bronnen as Bron[]).entries()) {
    const waar = `bronnen[${i}]${b?.id ? ` (${b.id})` : ''}`;
    for (const veld of ['id', 'naam', 'url', 'licentie', 'waarvoor', 'eigenaar', 'valideerregel'] as const) {
      if (typeof b[veld] !== 'string' || !b[veld].trim()) fout(`${waar}: ${veld} ontbreekt`);
    }
    if (!/^[a-z0-9-]+$/.test(b.id)) fout(`${waar}: id alleen kleine letters, cijfers en streepjes`);
    if (ids.has(b.id)) fout(`${waar}: id komt dubbel voor`);
    ids.add(b.id);
    if (!BRON_SOORTEN.includes(b.soort)) fout(`${waar}: soort moet ${BRON_SOORTEN.join(' | ')} zijn`);
    if (!BRON_IMPACT.includes(b.impact)) fout(`${waar}: impact moet ${BRON_IMPACT.join(' | ')} zijn`);
    if (!Number.isInteger(b.frequentieDagen) || b.frequentieDagen < 1 || b.frequentieDagen > 366) fout(`${waar}: frequentieDagen 1-366`);
    if (typeof b.laatsteControle !== 'string' || !DATUM.test(b.laatsteControle) || Number.isNaN(Date.parse(b.laatsteControle)))
      fout(`${waar}: laatsteControle moet JJJJ-MM-DD zijn`);
    if (typeof b.automatisch !== 'boolean') fout(`${waar}: automatisch moet true of false zijn`);
    if (!Array.isArray(b.bestanden)) fout(`${waar}: bestanden moet een lijst zijn`);
    // Alleen een ververste datalijst mag automatisch; eigen lijsten, regels en betaalde bronnen nooit.
    if (b.automatisch && b.soort !== 'snapshot') fout(`${waar}: alleen een snapshot mag automatisch`);
    if (b.automatisch && (b.impact === 'juridisch' || b.impact === 'kosten')) fout(`${waar}: juridisch en kosten nooit automatisch`);
    if (b.automatisch && !b.bijwerken) fout(`${waar}: automatisch zonder bijwerken-script`);
    if (b.soort === 'snapshot' && b.bijwerken && !b.limieten?.minAantal) fout(`${waar}: snapshot zonder limieten.minAantal`);
  }
  return r as unknown as BronnenRegister;
}

export function laadBronnenRegister(bestand = BRONNEN_BESTAND): BronnenRegister {
  return parseBronnenRegister(JSON.parse(readFileSync(bestand, 'utf8')));
}

export type BronStand = 'actueel' | 'binnenkort' | 'verlopen';

export interface BronStatus {
  bron: Bron;
  stand: BronStand;
  /** Datum waarop de volgende controle uiterlijk moet (JJJJ-MM-DD). */
  volgende: string;
  /** Dagen tot (positief) of sinds (negatief) de volgende controle. */
  dagen: number;
}

const DAG = 86_400_000;
/** Zoveel dagen vooraf heet een bron 'binnenkort'. */
const BINNENKORT_DAGEN = 3;

export function bronStatus(bron: Bron, nu = new Date()): BronStatus {
  const volgendeMs = Date.parse(`${bron.laatsteControle}T00:00:00Z`) + bron.frequentieDagen * DAG;
  const vandaagMs = Date.parse(`${nu.toISOString().slice(0, 10)}T00:00:00Z`);
  // Eén dag speling: een wekelijkse run die een paar uur later draait, maakt een bron niet meteen 'verlopen'.
  const dagen = Math.round((volgendeMs - vandaagMs) / DAG) + 1;
  const stand: BronStand = dagen < 0 ? 'verlopen' : dagen <= BINNENKORT_DAGEN ? 'binnenkort' : 'actueel';
  return { bron, stand, volgende: new Date(volgendeMs).toISOString().slice(0, 10), dagen };
}

export interface BronnenOverzicht {
  totaal: number;
  actueel: number;
  binnenkort: number;
  verlopen: number;
  lijst: BronStatus[];
}

/** Stand van alle bronnen, verlopen eerst. Leest het register als er geen wordt meegegeven. */
export function bronnenOverzicht(register?: BronnenRegister, nu = new Date()): BronnenOverzicht {
  const reg = register ?? laadBronnenRegister();
  const volgorde: Record<BronStand, number> = { verlopen: 0, binnenkort: 1, actueel: 2 };
  const lijst = reg.bronnen.map((b) => bronStatus(b, nu)).sort((a, b) => volgorde[a.stand] - volgorde[b.stand] || a.dagen - b.dagen);
  return {
    totaal: lijst.length,
    actueel: lijst.filter((s) => s.stand === 'actueel').length,
    binnenkort: lijst.filter((s) => s.stand === 'binnenkort').length,
    verlopen: lijst.filter((s) => s.stand === 'verlopen').length,
    lijst,
  };
}
