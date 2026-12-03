import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bronnenOverzicht, bronStatus, laadBronnenRegister, parseBronnenRegister, type Bron } from '../src/bronnen.ts';
import { beoordeel, controleerBronnen, EXTRACTORS, samenvatting, vergelijk, type Entry } from '../src/bronnen-bijwerken.ts';

const ROOT = resolve(import.meta.dirname, '../../..');

describe('bronnenregister (config/bronnen.json)', () => {
  const reg = laadBronnenRegister();

  it('is geldig en elke bron staat in docs/bronnen.md', () => {
    const doc = readFileSync(join(ROOT, 'docs/bronnen.md'), 'utf8');
    expect(reg.bronnen.length).toBeGreaterThan(10);
    for (const b of reg.bronnen) expect(doc, `docs/bronnen.md noemt ${b.id} niet`).toContain(`\`${b.id}\``);
  });

  it('elke automatische bron heeft een extractor, een bestaand bestand en een steekproef die nu klopt', () => {
    for (const b of reg.bronnen.filter((x) => x.bijwerken)) {
      const extract = EXTRACTORS[b.id];
      expect(extract, b.id).toBeTypeOf('function');
      const entries = extract!(JSON.parse(readFileSync(join(ROOT, b.bestanden[0]!), 'utf8')));
      expect(entries.size, b.id).toBeGreaterThanOrEqual(b.limieten!.minAantal!);
      for (const [k, verwacht] of Object.entries(b.steekproef ?? {})) {
        expect(entries.has(k), `${b.id}: steekproef ${k}`).toBe(true);
        if (verwacht) expect(entries.get(k)!.gevoelig, `${b.id}: ${k}`).toBe(verwacht);
      }
    }
  });

  it('de bestanden van eigen lijsten bestaan', () => {
    for (const b of reg.bronnen)
      for (const f of b.bestanden) expect(() => readFileSync(join(ROOT, f.endsWith('/src') ? `${f}/index.ts` : f)), `${b.id}: ${f}`).not.toThrow();
  });

  it('weigert onveilige instellingen', () => {
    const basis = reg.bronnen.find((b) => b.id === 'trackers-eigen')!;
    expect(() => parseBronnenRegister({ bronnen: [{ ...basis, automatisch: true }] })).toThrow(/alleen een snapshot/);
    const shodan = reg.bronnen.find((b) => b.id === 'shodan')!;
    expect(() => parseBronnenRegister({ bronnen: [{ ...shodan, soort: 'snapshot', automatisch: true, bijwerken: 'x' }] })).toThrow(/kosten nooit/);
    expect(() => parseBronnenRegister({ bronnen: [basis, basis] })).toThrow(/dubbel/);
    expect(() => parseBronnenRegister({ bronnen: [{ ...basis, laatsteControle: '2-12-2026' }] })).toThrow(/JJJJ-MM-DD/);
  });
});

const bron = (over: Partial<Bron> = {}): Bron => ({
  id: 'open-cookie-database',
  naam: 'Test',
  soort: 'snapshot',
  url: 'https://voorbeeld.nl',
  licentie: 'Apache-2.0',
  waarvoor: 'test',
  bestanden: ['data/test.json'],
  eigenaar: 'test',
  frequentieDagen: 7,
  laatsteControle: '2026-12-01',
  impact: 'data',
  automatisch: true,
  valideerregel: 'test',
  bijwerken: 'test',
  limieten: { minAantal: 3, maxVerwijderdProcent: 20, maxGewijzigdProcent: 20 },
  ...over,
});

const map = (o: Record<string, [string, string]>) => new Map<string, Entry>(Object.entries(o).map(([k, [waarde, gevoelig]]) => [k, { waarde, gevoelig }]));

describe('vergelijken en beoordelen', () => {
  const oud = map({ a: ['A|m', 'm'], b: ['B|a', 'a'], c: ['C|f', 'f'], d: ['D|f', 'f'], e: ['E|f', 'f'] });

  it('geen wijziging', () => {
    const v = vergelijk(oud, oud);
    expect(beoordeel(bron(), v, oud)).toEqual({ klasse: 'geen', redenen: [], overnemen: false });
  });

  it('kleine toevoeging binnen de grenzen mag automatisch', () => {
    const nieuw = new Map(oud).set('f', { waarde: 'F|m', gevoelig: 'm' });
    const v = vergelijk(oud, nieuw);
    expect(v.toegevoegd).toEqual(['f']);
    expect(beoordeel(bron(), v, nieuw)).toEqual({ klasse: 'automatisch', redenen: [], overnemen: true });
  });

  it('een bestaande entry die van categorie wisselt gaat naar een mens', () => {
    const nieuw = new Map(oud).set('a', { waarde: 'A|f', gevoelig: 'f' });
    const b = beoordeel(bron(), vergelijk(oud, nieuw), nieuw);
    expect(b.klasse).toBe('mens');
    expect(b.redenen.join()).toMatch(/gevoelige/);
  });

  it('te veel verdwenen of een kapotte steekproef gaat naar een mens', () => {
    const nieuw = map({ a: ['A|m', 'm'], b: ['B|a', 'a'], c: ['C|f', 'f'] });
    const b = beoordeel(bron({ steekproef: { d: 'f' } }), vergelijk(oud, nieuw), nieuw);
    expect(b.klasse).toBe('mens');
    expect(b.redenen.join(' ')).toMatch(/verdwenen.*steekproef: d ontbreekt/);
  });

  it('te klein wordt niet overgenomen', () => {
    const nieuw = map({ a: ['A|m', 'm'] });
    expect(beoordeel(bron(), vergelijk(oud, nieuw), nieuw)).toMatchObject({ klasse: 'mens', overnemen: false });
  });
});

describe('controleerBronnen', () => {
  function opzet(oudeCookies: unknown[]) {
    const root = mkdtempSync(join(tmpdir(), 'bronnen-test-'));
    mkdirSync(join(root, 'data'));
    writeFileSync(join(root, 'data/test.json'), JSON.stringify({ cookies: oudeCookies }));
    return root;
  }
  const cookies = [
    { p: 'GA', c: 'a', n: '_ga' },
    { p: 'FB', c: 'm', n: '_fbp', d: ['facebook.com'] },
    { p: 'X', c: 'f', n: 'xyz1' },
  ];

  it('neemt een geldige verversing over en zet de controledatum', async () => {
    const root = opzet(cookies);
    const register = { bronnen: [bron({ limieten: { minAantal: 3, maxVerwijderdProcent: 50 } })] };
    const u = await controleerBronnen({
      root,
      register,
      nu: new Date('2026-12-07T04:00:00Z'),
      licentie: async () => 'Apache-2.0',
      haalOp: (_b, uit) => writeFileSync(uit, JSON.stringify({ cookies: [...cookies, { p: 'TT', c: 'm', n: '_ttp' }] })),
    });
    expect(u.klasse).toBe('automatisch');
    expect(register.bronnen[0]!.laatsteControle).toBe('2026-12-07');
    expect(JSON.parse(readFileSync(join(root, 'data/test.json'), 'utf8')).cookies).toHaveLength(4);
    expect(samenvatting(u)).toMatch(/Alle validaties gehaald/);
  });

  it('een gewijzigde licentie verandert niets en vraagt een mens', async () => {
    const root = opzet(cookies);
    const register = { bronnen: [bron({ licentieGithub: 'voorbeeld/repo' })] };
    let opgehaald = false;
    const u = await controleerBronnen({
      root,
      register,
      nu: new Date('2026-12-07T04:00:00Z'),
      licentie: async () => 'CC-BY-NC-SA-4.0',
      haalOp: () => void (opgehaald = true),
    });
    expect(opgehaald).toBe(false);
    expect(u.klasse).toBe('mens');
    expect(u.bronnen[0]!.redenen[0]).toMatch(/licentie gewijzigd: Apache-2.0 → CC-BY-NC-SA-4.0/);
    expect(register.bronnen[0]!.laatsteControle).toBe('2026-12-01');
  });

  it('een mislukte ophaling verandert niets', async () => {
    const root = opzet(cookies);
    const register = { bronnen: [bron()] };
    const u = await controleerBronnen({
      root,
      register,
      nu: new Date('2026-12-07T04:00:00Z'),
      licentie: async () => 'Apache-2.0',
      haalOp: () => {
        throw new Error('HTTP 500');
      },
    });
    expect(u.bronnen[0]).toMatchObject({ klasse: 'fout', redenen: ['HTTP 500'] });
    expect(u.klasse).toBe('mens');
    expect(JSON.parse(readFileSync(join(root, 'data/test.json'), 'utf8')).cookies).toHaveLength(3);
  });
});

describe('stand van bronnen', () => {
  it('actueel, binnenkort en verlopen', () => {
    const nu = new Date('2026-12-10T08:00:00Z');
    expect(bronStatus(bron({ laatsteControle: '2026-12-09' }), nu).stand).toBe('actueel');
    expect(bronStatus(bron({ laatsteControle: '2026-12-03' }), nu).stand).toBe('binnenkort');
    expect(bronStatus(bron({ laatsteControle: '2026-12-01' }), nu)).toMatchObject({ stand: 'verlopen', volgende: '2026-12-08' });
    const o = bronnenOverzicht({ bronnen: [bron({ laatsteControle: '2026-12-09' }), bron({ id: 'x', laatsteControle: '2026-11-01' })] }, nu);
    expect(o).toMatchObject({ totaal: 2, actueel: 1, verlopen: 1 });
    expect(o.lijst[0]!.bron.id).toBe('x');
  });
});
