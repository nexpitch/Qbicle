import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { WpItem, WpSnapshot } from './wordpress-org.ts';

/**
 * Ververst wordpress-org-snapshot.json uit de openbare API van WordPress.org:
 * de populairste plug-ins (standaard 1000) en thema's (standaard 300), met naam, nieuwste versie
 * en datum van de laatste update. Geen sleutel of account nodig.
 *
 *   npm run kennis:wordpress             schrijft de snapshot naast wordpress-org.ts
 *   npm run kennis:wordpress -- pad.json schrijft naar een ander bestand
 *
 * Mislukt een pagina, dan stopt het script zonder iets te overschrijven.
 */
const PLUGIN_PAGES = Number(process.env.QBICLE_WP_PLUGIN_PAGES ?? 4); // 250 per pagina
const THEME_PAGES = Number(process.env.QBICLE_WP_THEME_PAGES ?? 3); // 100 per pagina

const UIT = ['description', 'sections', 'short_description', 'ratings', 'rating', 'num_ratings', 'icons', 'banners', 'tags', 'contributors', 'screenshots', 'versions', 'donate_link', 'compatibility', 'reviews', 'downloadlink', 'homepage', 'added', 'author', 'author_profile', 'support_threads', 'support_threads_resolved', 'requires', 'tested', 'requires_php', 'requires_plugins', 'downloaded', 'screenshot_url', 'preview_url', 'theme_url', 'template'];

const fields = (extra: string[]) => [...UIT.map((f) => `request[fields][${f}]=0`), ...extra.map((f) => `request[fields][${f}]=1`)].join('&');

/** "Contact Form 7 &#8211; Pro" -> "Contact Form 7 – Pro" */
export function ontsnap(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/** "2025-11-20 3:14pm GMT" of "2025-11-20" -> "2025-11-20" */
export function dag(s: unknown): string | undefined {
  return typeof s === 'string' ? s.match(/^\d{4}-\d{2}-\d{2}/)?.[0] : undefined;
}

type Ruw = { slug?: string; name?: string; version?: string; last_updated?: string };

export function naarItems(list: Ruw[]): Record<string, WpItem> {
  const out: Record<string, WpItem> = {};
  for (const p of list) {
    if (!p.slug || !p.version) continue;
    const bijgewerkt = dag(p.last_updated);
    out[p.slug.toLowerCase()] = { naam: ontsnap(p.name ?? p.slug), versie: String(p.version), ...(bijgewerkt ? { bijgewerkt } : {}) };
  }
  return out;
}

async function json(url: string): Promise<Record<string, unknown>> {
  const res = await fetch(url, { headers: { 'user-agent': 'qbicle-kennis-bijwerken' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} voor ${url}`);
  return (await res.json()) as Record<string, unknown>;
}

async function main() {
  const out = process.argv[2] ?? fileURLToPath(new URL('./wordpress-org-snapshot.json', import.meta.url));
  const snap: WpSnapshot = { stand: new Date().toISOString().slice(0, 10), bron: 'https://wordpress.org', plugins: {}, themas: {} };
  for (let page = 1; page <= PLUGIN_PAGES; page++) {
    const r = await json(
      `https://api.wordpress.org/plugins/info/1.2/?action=query_plugins&request[browse]=popular&request[per_page]=250&request[page]=${page}&${fields(['last_updated'])}`,
    );
    const items = naarItems((r.plugins as Ruw[] | undefined) ?? []);
    if (!Object.keys(items).length) throw new Error(`plug-ins pagina ${page}: leeg antwoord`);
    Object.assign(snap.plugins, items);
    console.log(`plug-ins pagina ${page}: ${Object.keys(items).length}`);
  }
  for (let page = 1; page <= THEME_PAGES; page++) {
    const r = await json(
      `https://api.wordpress.org/themes/info/1.2/?action=query_themes&request[browse]=popular&request[per_page]=100&request[page]=${page}&${fields(['last_updated'])}`,
    );
    const items = naarItems((r.themes as Ruw[] | undefined) ?? []);
    if (!Object.keys(items).length) throw new Error(`thema's pagina ${page}: leeg antwoord`);
    Object.assign(snap.themas, items);
    console.log(`thema's pagina ${page}: ${Object.keys(items).length}`);
  }
  writeFileSync(out, JSON.stringify(snap) + '\n');
  console.log(`Geschreven: ${out} (stand ${snap.stand}, ${Object.keys(snap.plugins).length} plug-ins, ${Object.keys(snap.themas).length} thema's)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(`Bijwerken mislukt, niets overschreven: ${(e as Error).message}`);
    process.exit(1);
  });
}
