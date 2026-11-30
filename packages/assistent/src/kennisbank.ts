import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * De kennisbank: korte artikelen in gewone taal (packages/assistent/kennisbank/*.md).
 * Ze staan in de repository, zodat elke wijziging net als code wordt nagekeken.
 * Zoeken gebeurt met simpele woordtelling: met tientallen artikelen is dat
 * voorspelbaar, snel en goed te testen (geen vectordatabase nodig).
 */
export interface Artikel {
  id: string;
  titel: string;
  /** Actiesleutels uit het scoremodel waar dit artikel bij hoort. */
  acties: string[];
  trefwoorden: string[];
  tekst: string;
}

export interface Kennisbank {
  artikelen: Artikel[];
  zoek(vraag: string, max?: number): Artikel[];
  voorActie(actionKey: string): Artikel[];
  get(id: string): Artikel | undefined;
}

const DEFAULT_DIR = join(dirname(fileURLToPath(import.meta.url)), '../kennisbank');

export function parseArtikel(id: string, raw: string): Artikel {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw.replace(/\r\n/g, '\n'));
  if (!m) throw new Error(`kennisbank/${id}.md: kop (---) ontbreekt`);
  const kop: Record<string, string> = {};
  for (const regel of m[1]!.split('\n')) {
    const i = regel.indexOf(':');
    if (i > 0) kop[regel.slice(0, i).trim()] = regel.slice(i + 1).trim();
  }
  if (!kop.titel) throw new Error(`kennisbank/${id}.md: titel ontbreekt`);
  const lijst = (s: string | undefined) => (s ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  return { id, titel: kop.titel, acties: lijst(kop.acties), trefwoorden: lijst(kop.trefwoorden), tekst: m[2]!.trim() };
}

function woorden(s: string): string[] {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9.]+/)
    .filter((w) => w.length >= 3);
}

export function maakKennisbank(artikelen: Artikel[]): Kennisbank {
  const index = artikelen.map((a) => ({
    a,
    titel: new Set(woorden(a.titel)),
    trefwoorden: a.trefwoorden.map((t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '')),
    tekst: new Set(woorden(a.tekst)),
  }));
  return {
    artikelen,
    get: (id) => artikelen.find((a) => a.id === id),
    voorActie: (key) => artikelen.filter((a) => a.acties.includes(key.toLowerCase())),
    zoek(vraag, max = 3) {
      const q = vraag.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      const qw = woorden(vraag);
      const scored = index.map((x) => {
        let s = 0;
        for (const t of x.trefwoorden) if (t && q.includes(t)) s += 5 + t.split(' ').length;
        for (const w of qw) {
          if (x.titel.has(w)) s += 3;
          if (x.tekst.has(w)) s += 1;
        }
        return { a: x.a, s };
      });
      return scored
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s || a.a.id.localeCompare(b.a.id))
        .slice(0, max)
        .map((x) => x.a);
    },
  };
}

export function laadKennisbank(dir = DEFAULT_DIR): Kennisbank {
  const files = readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
  return maakKennisbank(files.map((f) => parseArtikel(f.replace(/\.md$/, ''), readFileSync(join(dir, f), 'utf8'))));
}
