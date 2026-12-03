import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BRONNEN_BESTAND, bronnenOverzicht, laadBronnenRegister, type Bron, type BronnenRegister } from './bronnen.ts';

/**
 * Wekelijkse bronnencontrole (zie docs/bronnen.md en .github/workflows/bronnen.yml).
 *
 *   npm run bronnen:bijwerken
 *   npm run bronnen:bijwerken -- --samenvatting s.md --uitkomst u.json
 *
 * Voor elke snapshot-bron met een bijwerken-script:
 *  1. licentie bij de bron controleren (GitHub-licentie, als ingesteld);
 *  2. de nieuwe versie ophalen in een tijdelijk bestand;
 *  3. oud en nieuw vergelijken: aantal, verdwenen, gewijzigd, steekproef, gevoelige wijzigingen;
 *  4. alleen bij een echte wijziging het bestand vervangen; de controledatum altijd bijwerken.
 *
 * Uitkomst per bron en in totaal: 'geen' (niets veranderd), 'automatisch' (veranderd en alle
 * validaties gehaald: mag zonder inhoudelijke review) of 'mens' (validatie geeft reden tot
 * kijken). Een mislukte ophaling of een gewijzigde licentie verandert nooit een bestand.
 */

export type Klasse = 'geen' | 'automatisch' | 'mens';

/** Eén entry van een snapshot: waarde (alles wat telt als wijziging) en gevoelig deel. */
export interface Entry {
  waarde: string;
  /** Wijzigt dit bij een bestaande entry, dan altijd naar een mens (bijv. categorie, einddatum). */
  gevoelig: string;
}

type Extractor = (json: any) => Map<string, Entry>;

/**
 * Per bron: hoe we het snapshotbestand lezen. Een nieuwe snapshot-bron met een bijwerken-script
 * krijgt hier een extractor; anders weigert de controle hem (liever geen dan een blinde verversing).
 */
export const EXTRACTORS: Record<string, Extractor> = {
  'open-cookie-database': (j) => {
    const m = new Map<string, Entry>();
    for (const e of j?.cookies ?? []) m.set(`${e.n}|${e.w ?? 0}|${(e.d ?? []).join(',')}`, { waarde: `${e.p}|${e.c}|${e.o ?? ''}`, gevoelig: e.c });
    return m;
  },
  'endoflife-date': (j) => {
    const m = new Map<string, Entry>();
    for (const [slug, cycles] of Object.entries<any[]>(j?.producten ?? {}))
      for (const c of cycles) m.set(`${slug}|${c.cycle}`, { waarde: JSON.stringify(c), gevoelig: String(c.eol) });
    return m;
  },
  'wordpress-org': (j) => {
    const m = new Map<string, Entry>();
    for (const [slug, p] of Object.entries<any>(j?.plugins ?? {})) m.set(`plugin|${slug}`, { waarde: `${p.versie}|${p.bijgewerkt}`, gevoelig: '' });
    for (const [slug, p] of Object.entries<any>(j?.themas ?? {})) m.set(`thema|${slug}`, { waarde: `${p.versie}|${p.bijgewerkt}`, gevoelig: '' });
    return m;
  },
};

export interface Vergelijking {
  oud: number;
  nieuw: number;
  toegevoegd: string[];
  verwijderd: string[];
  gewijzigd: string[];
  /** Bestaande entries waarvan het gevoelige deel veranderde: `sleutel: oud → nieuw`. */
  gevoelig: string[];
}

export function vergelijk(oud: Map<string, Entry>, nieuw: Map<string, Entry>): Vergelijking {
  const v: Vergelijking = { oud: oud.size, nieuw: nieuw.size, toegevoegd: [], verwijderd: [], gewijzigd: [], gevoelig: [] };
  for (const [k, e] of nieuw) {
    const o = oud.get(k);
    if (!o) v.toegevoegd.push(k);
    else if (o.waarde !== e.waarde) {
      v.gewijzigd.push(k);
      if (o.gevoelig !== e.gevoelig) v.gevoelig.push(`${k}: ${o.gevoelig} → ${e.gevoelig}`);
    }
  }
  for (const k of oud.keys()) if (!nieuw.has(k)) v.verwijderd.push(k);
  return v;
}

export interface Beoordeling {
  klasse: Klasse;
  /** Redenen om een mens te laten kijken; leeg bij 'geen' of 'automatisch'. */
  redenen: string[];
  /** true = het nieuwe bestand mag het oude vervangen. */
  overnemen: boolean;
}

const pct = (n: number, van: number) => (van === 0 ? (n ? 100 : 0) : (n / van) * 100);

/** Beoordeelt een vergelijking tegen de limieten en de steekproef van de bron. */
export function beoordeel(bron: Bron, v: Vergelijking, nieuw: Map<string, Entry>): Beoordeling {
  const l = bron.limieten ?? {};
  const redenen: string[] = [];
  if (l.minAantal !== undefined && v.nieuw < l.minAantal)
    return { klasse: 'mens', overnemen: false, redenen: [`maar ${v.nieuw} entries (minimaal ${l.minAantal}); nieuwe versie niet overgenomen`] };
  const veranderd = v.toegevoegd.length + v.verwijderd.length + v.gewijzigd.length > 0;
  if (!veranderd) return { klasse: 'geen', redenen: [], overnemen: false };
  const vp = pct(v.verwijderd.length, v.oud);
  if (l.maxVerwijderdProcent !== undefined && vp > l.maxVerwijderdProcent)
    redenen.push(`${v.verwijderd.length} entries verdwenen (${vp.toFixed(1)}%, grens ${l.maxVerwijderdProcent}%)`);
  const gp = pct(v.gewijzigd.length, v.oud);
  if (l.maxGewijzigdProcent !== undefined && gp > l.maxGewijzigdProcent)
    redenen.push(`${v.gewijzigd.length} entries gewijzigd (${gp.toFixed(1)}%, grens ${l.maxGewijzigdProcent}%)`);
  if (v.gevoelig.length) redenen.push(`${v.gevoelig.length} gevoelige wijziging(en) van bestaande entries`);
  for (const [k, verwacht] of Object.entries(bron.steekproef ?? {})) {
    const e = nieuw.get(k);
    if (!e) redenen.push(`steekproef: ${k} ontbreekt`);
    else if (verwacht && e.gevoelig !== verwacht) redenen.push(`steekproef: ${k} is nu ${e.gevoelig} (verwacht ${verwacht})`);
  }
  if (!bron.automatisch) redenen.push('bron staat niet op automatisch');
  return { klasse: redenen.length ? 'mens' : 'automatisch', redenen, overnemen: true };
}

export interface BronUitkomst {
  id: string;
  naam: string;
  klasse: Klasse | 'fout';
  redenen: string[];
  vergelijking?: Omit<Vergelijking, 'toegevoegd' | 'verwijderd' | 'gewijzigd' | 'gevoelig'> & {
    toegevoegd: number;
    verwijderd: number;
    gewijzigd: number;
    voorbeelden: { toegevoegd: string[]; verwijderd: string[]; gevoelig: string[] };
  };
}

export interface Uitkomst {
  datum: string;
  /** Totaal: 'mens' als één bron 'mens' of 'fout' is, anders 'automatisch' bij een wijziging, anders 'geen'. */
  klasse: Klasse;
  bronnen: BronUitkomst[];
  /** Bronnen zonder automatische verversing waarvan de controle verlopen is of binnenkort moet. */
  handmatig: { id: string; naam: string; eigenaar: string; volgende: string; stand: string }[];
}

/** Licentie (SPDX) van een GitHub-repository, of undefined als het niet lukt. */
async function githubLicentie(repo: string): Promise<string | undefined> {
  const headers: Record<string, string> = { 'user-agent': 'qbicle-bronnen-bijwerken', accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com/repos/${repo}/license`, { headers });
  if (!res.ok) return undefined;
  return ((await res.json()) as { license?: { spdx_id?: string } }).license?.spdx_id;
}

export interface Opties {
  root: string;
  register: BronnenRegister;
  nu: Date;
  /** Haalt een snapshot op naar `uit`; standaard het npm-script van de bron. */
  haalOp?: (bron: Bron, uit: string) => Promise<void> | void;
  licentie?: (repo: string) => Promise<string | undefined>;
}

export async function controleerBronnen(o: Opties): Promise<Uitkomst> {
  const datum = o.nu.toISOString().slice(0, 10);
  const haalOp = o.haalOp ?? ((bron: Bron, uit: string) => void execFileSync('npm', ['run', '-s', bron.bijwerken!, '--', uit], { cwd: o.root, stdio: 'inherit' }));
  const licentie = o.licentie ?? githubLicentie;
  const tmp = mkdtempSync(join(tmpdir(), 'qbicle-bronnen-'));
  const bronnen: BronUitkomst[] = [];

  for (const bron of o.register.bronnen.filter((b) => b.soort === 'snapshot' && b.bijwerken)) {
    const basis = { id: bron.id, naam: bron.naam };
    const extract = EXTRACTORS[bron.id];
    const bestand = bron.bestanden[0];
    if (!extract || !bestand) {
      bronnen.push({ ...basis, klasse: 'fout', redenen: ['geen extractor of bestand voor deze bron (zie EXTRACTORS)'] });
      continue;
    }
    try {
      if (bron.licentieGithub) {
        const spdx = await licentie(bron.licentieGithub);
        if (!spdx) throw new Error('licentie niet op te halen bij GitHub; niets overgenomen');
        if (spdx !== bron.licentie) {
          bronnen.push({ ...basis, klasse: 'mens', redenen: [`licentie gewijzigd: ${bron.licentie} → ${spdx}; niets overgenomen, eerst laten beoordelen`] });
          continue;
        }
      }
      const uit = join(tmp, `${bron.id}.json`);
      await haalOp(bron, uit);
      const pad = resolve(o.root, bestand);
      const oud = existsSync(pad) ? extract(JSON.parse(readFileSync(pad, 'utf8'))) : new Map<string, Entry>();
      const nieuw = extract(JSON.parse(readFileSync(uit, 'utf8')));
      const v = vergelijk(oud, nieuw);
      const b = beoordeel(bron, v, nieuw);
      if (b.overnemen) copyFileSync(uit, pad);
      // Ook zonder wijziging is de bron gecontroleerd; bij een geweigerde versie niet.
      if (b.overnemen || b.klasse === 'geen') bron.laatsteControle = datum;
      bronnen.push({
        ...basis,
        klasse: b.klasse,
        redenen: b.redenen,
        vergelijking: {
          oud: v.oud,
          nieuw: v.nieuw,
          toegevoegd: v.toegevoegd.length,
          verwijderd: v.verwijderd.length,
          gewijzigd: v.gewijzigd.length,
          voorbeelden: { toegevoegd: v.toegevoegd.slice(0, 10), verwijderd: v.verwijderd.slice(0, 10), gevoelig: v.gevoelig.slice(0, 20) },
        },
      });
    } catch (e) {
      bronnen.push({ ...basis, klasse: 'fout', redenen: [(e as Error).message] });
    }
  }

  const klasse: Klasse = bronnen.some((b) => b.klasse === 'mens' || b.klasse === 'fout')
    ? 'mens'
    : bronnen.some((b) => b.klasse === 'automatisch')
      ? 'automatisch'
      : 'geen';
  const handmatig = bronnenOverzicht(o.register, o.nu)
    .lijst.filter((s) => s.stand !== 'actueel' && !(s.bron.soort === 'snapshot' && s.bron.bijwerken))
    .map((s) => ({ id: s.bron.id, naam: s.bron.naam, eigenaar: s.bron.eigenaar, volgende: s.volgende, stand: s.stand }));
  return { datum, klasse, bronnen, handmatig };
}

const KLASSE_TEKST: Record<BronUitkomst['klasse'], string> = {
  geen: 'geen wijziging',
  automatisch: 'bijgewerkt, alle validaties gehaald',
  mens: 'menselijke validatie nodig',
  fout: 'mislukt, niets veranderd',
};

/** Korte samenvatting in gewone taal, voor de PR-tekst en de workflow-samenvatting. */
export function samenvatting(u: Uitkomst): string {
  const kop =
    u.klasse === 'mens'
      ? 'Een mens moet kijken: minstens één bron haalt de automatische validatie niet.'
      : u.klasse === 'automatisch'
        ? 'Alle validaties gehaald: deze verversing mag zonder inhoudelijke review naar main.'
        : 'Alle bronnen gecontroleerd, geen inhoudelijke wijziging (alleen controledatums).';
  const r: string[] = [`## Bronnencontrole ${u.datum}`, '', `**${kop}**`, ''];
  for (const b of u.bronnen) {
    const v = b.vergelijking;
    r.push(`- **${b.naam}**: ${KLASSE_TEKST[b.klasse]}${v ? ` (${v.oud} → ${v.nieuw}; +${v.toegevoegd} / −${v.verwijderd} / ~${v.gewijzigd})` : ''}`);
    for (const reden of b.redenen) r.push(`  - ${reden}`);
    if (v?.voorbeelden.gevoelig.length) r.push(`  - Gevoelig: ${v.voorbeelden.gevoelig.map((g) => `\`${g}\``).join(', ')}`);
    if (v?.voorbeelden.verwijderd.length && b.klasse === 'mens') r.push(`  - Verdwenen (eerste 10): ${v.voorbeelden.verwijderd.map((g) => `\`${g}\``).join(', ')}`);
  }
  if (u.handmatig.length) {
    r.push('', '### Handmatig of door de agent na te lopen');
    for (const h of u.handmatig) r.push(`- ${h.naam}: ${h.stand === 'verlopen' ? 'verlopen' : 'binnenkort'} (uiterlijk ${h.volgende}), eigenaar: ${h.eigenaar}`);
  }
  r.push('', 'Werkwijze en goedkeuringsregels: docs/bronnen.md.');
  return r.join('\n') + '\n';
}

function arg(naam: string): string | undefined {
  const i = process.argv.indexOf(naam);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const root = resolve(BRONNEN_BESTAND, '../..');
  const register = laadBronnenRegister();
  const u = await controleerBronnen({ root, register, nu: new Date() });
  writeFileSync(BRONNEN_BESTAND, JSON.stringify(register, null, 2) + '\n');
  const tekst = samenvatting(u);
  console.log(tekst);
  const s = arg('--samenvatting');
  if (s) writeFileSync(s, tekst);
  const j = arg('--uitkomst');
  if (j) writeFileSync(j, JSON.stringify(u, null, 2) + '\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => {
    console.error(`Bronnencontrole mislukt: ${(e as Error).message}`);
    process.exit(1);
  });
}
