import { readFileSync } from 'node:fs';
import type { Category } from './types.ts';

/**
 * Open Cookie Database (https://github.com/jkwakman/Open-Cookie-Database),
 * licentie Apache 2.0, door Jaap Kwakman en bijdragers. Een open lijst van
 * ruim 2.000 cookienamen met platform en categorie. We gebruiken alleen naam,
 * platform, categorie, domein en of de naam een voorvoegsel is; de
 * beschrijvingen nemen we niet over (we leggen in eigen woorden uit).
 *
 * Bijwerken: `npm run cookies:bijwerken` haalt de nieuwste versie op en
 * schrijft data/open-cookie-database.json (met bron, commit en datum).
 *
 * Omdat dit een lijst van anderen is, telt een herkenning alleen hierop als
 * "mogelijk", nooit als "vastgesteld".
 */

export interface CookieDbEntry {
  /** Platform, bijv. "Adform". */
  p: string;
  /** Categorie: m = marketing, a = analytisch, f = functioneel (ook security en voorkeuren). */
  c: 'm' | 'a' | 'f';
  /** Cookienaam of -voorvoegsel. */
  n: string;
  /** 1 = voorvoegsel (wildcard). */
  w?: 1;
  /** Domeinen waarop de cookie hoort, als de database die noemt. */
  d?: string[];
  /** Partij achter de cookie (Data Controller). */
  o?: string;
}

export interface CookieDbFile {
  bron: string;
  licentie: string;
  commit?: string;
  opgehaald: string;
  aantal: number;
  cookies: CookieDbEntry[];
}

export interface CookieDbMatch {
  platform: string;
  controller?: string;
  category: Category;
}

const CAT: Record<CookieDbEntry['c'], Category> = { m: 'marketing', a: 'analytisch', f: 'functioneel' };

// ── CSV omzetten (gebruikt door het bijwerkscript en de tests) ─────────────

/** Eenvoudige CSV-parser (RFC 4180: komma's, aanhalingstekens, regeleinden in velden). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

const HOST_RE = /[a-z0-9-]+(?:\.[a-z0-9-]+)+/g;

/** Zet de CSV van de Open Cookie Database om naar onze compacte vorm. */
export function cookieDbFromCsv(csv: string): CookieDbEntry[] {
  const [header, ...rows] = parseCsv(csv.replace(/^﻿/, ''));
  if (!header) return [];
  const col = (name: string) => header.findIndex((h) => h.trim().toLowerCase().startsWith(name));
  const iP = col('platform');
  const iC = col('category');
  const iN = col('cookie');
  const iD = col('domain');
  const iO = col('data controller');
  const iW = col('wildcard');
  if ([iP, iC, iN, iD, iW].some((i) => i < 0)) throw new Error('Onverwachte kolommen in de Open Cookie Database');
  const out: CookieDbEntry[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const n = (r[iN] ?? '').trim();
    const p = (r[iP] ?? '').trim();
    if (!n || !p) continue;
    const cat = (r[iC] ?? '').trim().toLowerCase();
    const c: CookieDbEntry['c'] = cat === 'marketing' ? 'm' : cat === 'analytics' ? 'a' : 'f';
    const domains = [...new Set(((r[iD] ?? '').toLowerCase().match(HOST_RE) ?? []).map((h) => h.replace(/^\.+/, '')))];
    const e: CookieDbEntry = { p, c, n };
    if ((r[iW] ?? '').trim() === '1') e.w = 1;
    if (domains.length) e.d = domains;
    const o = iO >= 0 ? (r[iO] ?? '').trim() : '';
    if (o && o !== p) e.o = o;
    const key = `${n}|${e.w ?? 0}|${(e.d ?? []).join(',')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out;
}

// ── Opzoeken ───────────────────────────────────────────────────────────────

let loaded: CookieDbFile | null | undefined;
let exact: Map<string, CookieDbEntry[]>;
let prefixes: CookieDbEntry[];

function index(file: CookieDbFile | null) {
  loaded = file;
  exact = new Map();
  prefixes = [];
  for (const e of file?.cookies ?? []) {
    if (e.w) prefixes.push(e);
    else {
      const list = exact.get(e.n) ?? [];
      list.push(e);
      exact.set(e.n, list);
    }
  }
  // Langste voorvoegsel eerst: het meest specifieke wint.
  prefixes.sort((a, b) => b.n.length - a.n.length);
}

/** De geladen database (of null als het bestand ontbreekt). */
export function cookieDatabase(): CookieDbFile | null {
  if (loaded === undefined) {
    try {
      index(JSON.parse(readFileSync(new URL('../data/open-cookie-database.json', import.meta.url), 'utf8')) as CookieDbFile);
    } catch {
      index(null);
    }
  }
  return loaded ?? null;
}

/** Alleen voor tests: een eigen database gebruiken (null = geen). */
export function setCookieDatabase(file: CookieDbFile | null | undefined): void {
  if (file === undefined) loaded = undefined;
  else index(file);
}

function domainOk(e: CookieDbEntry, cookieDomain?: string): boolean {
  if (!e.d) return true;
  if (!cookieDomain) return false;
  const cd = cookieDomain.toLowerCase().replace(/^\./, '');
  return e.d.some((d) => cd === d || cd.endsWith(`.${d}`));
}

/**
 * Korte, algemene namen ("id", "uid", "s") komen ook bij gewone websites voor.
 * Zonder domein uit de database tellen die daarom niet.
 */
const TOO_GENERIC = new Set(['europe', 'recs-', 'ucid', 'auid', 'gmid']);

function specificEnough(e: CookieDbEntry): boolean {
  if (e.d) return true;
  if (TOO_GENERIC.has(e.n)) return false;
  return e.w ? e.n.length >= 3 : e.n.length >= 4;
}

export function cookieDatabaseMatch(name: string, cookieDomain?: string): CookieDbMatch | undefined {
  cookieDatabase();
  const hit =
    (exact.get(name) ?? []).find((e) => domainOk(e, cookieDomain) && specificEnough(e)) ??
    prefixes.find((e) => name.startsWith(e.n) && domainOk(e, cookieDomain) && specificEnough(e));
  return hit ? { platform: hit.p, controller: hit.o, category: CAT[hit.c] } : undefined;
}
