import { existsSync, readFileSync } from 'node:fs';
import { compareVersions } from '@qbicle/devices';

/**
 * Nieuwste versies van WordPress-plug-ins en -thema's, uit de openbare gegevens van WordPress.org.
 *
 * Net als bij endoflife.date haalt de scanner tijdens een scan niets op: hij leest een snapshot
 * (wordpress-org-snapshot.json naast dit bestand, of QBICLE_WP_FILE). `npm run kennis:wordpress`
 * ververst die uit de openbare API van WordPress.org (de populairste plug-ins en thema's).
 * Een plug-in die niet in de snapshot staat (bijvoorbeeld betaald, zoals Elementor Pro of
 * Gravity Forms), blijft "niet te beoordelen".
 */

export interface WpItem {
  naam: string;
  /** Nieuwste versie op WordPress.org. */
  versie: string;
  /** Datum van de laatste update (ISO, alleen de dag). */
  bijgewerkt?: string;
}

export interface WpSnapshot {
  stand: string;
  bron: string;
  plugins: Record<string, WpItem>;
  themas: Record<string, WpItem>;
}

const SNAPSHOT_URL = new URL('./wordpress-org-snapshot.json', import.meta.url);

let cached: WpSnapshot | null | undefined;

export function wpSnapshot(): WpSnapshot | null {
  if (cached !== undefined) return cached;
  const file = process.env.QBICLE_WP_FILE;
  try {
    // Een eigen bestand (QBICLE_WP_FILE) dat er niet is, betekent: geen gegevens, niet de ingebouwde.
    if (file && !existsSync(file)) cached = null;
    else cached = JSON.parse(readFileSync(file || SNAPSHOT_URL, 'utf8')) as WpSnapshot;
  } catch {
    cached = null;
  }
  return cached;
}

/** Alleen voor tests. */
export function setWpSnapshot(s: WpSnapshot | null | undefined): void {
  cached = s;
}

export type WpSoort = 'plugin' | 'thema';

export function wpSource(soort: WpSoort, slug: string) {
  return soort === 'plugin'
    ? { name: 'WordPress.org', url: `https://wordpress.org/plugins/${slug}/` }
    : { name: 'WordPress.org', url: `https://wordpress.org/themes/${slug}/` };
}

/** Twee jaar zonder update: WordPress.org waarschuwt dan zelf dat de plug-in mogelijk niet meer wordt onderhouden. */
const VERLATEN_DAGEN = 730;

export interface WpBeoordeling {
  status: 'achter' | 'actueel' | 'onbekend';
  /** Naam zoals WordPress.org hem noemt. */
  naam: string;
  nieuwste?: string;
  bijgewerkt?: string;
  /** Al lang geen update meer van de maker. */
  verlaten: boolean;
}

/**
 * Loopt deze versie achter op WordPress.org? Het versienummer komt uit een ?ver= in de pagina; dat is
 * meestal de versie van de plug-in, maar niet altijd. Is het hoger dan de nieuwste versie of geen
 * gewoon versienummer, dan zeggen we niets ("onbekend") in plaats van iets fouts.
 */
export function beoordeelWp(soort: WpSoort, slug: string, versie: string, now: Date, snap = wpSnapshot()): WpBeoordeling | null {
  const item = (soort === 'plugin' ? snap?.plugins : snap?.themas)?.[slug];
  if (!item) return null;
  const bijgewerkt = item.bijgewerkt;
  const verlaten = !!bijgewerkt && now.getTime() - Date.parse(bijgewerkt) > VERLATEN_DAGEN * 86400_000;
  const base = { naam: item.naam, nieuwste: item.versie, ...(bijgewerkt ? { bijgewerkt } : {}), verlaten };
  if (!versie || !/^\d+(\.\d+){1,3}$/.test(versie) || !/^\d+(\.\d+)*$/.test(item.versie)) return { status: 'onbekend', ...base };
  const c = compareVersions(versie, item.versie);
  if (c > 0) return { status: 'onbekend', ...base };
  return { status: c < 0 ? 'achter' : 'actueel', ...base };
}
