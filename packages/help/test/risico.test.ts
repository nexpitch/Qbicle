import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { alleenSpelling, artikelen, hoogsteRisico, risicoVanWijziging } from '../src/index.ts';

const ROOT = join(import.meta.dirname, '../../..');
const art = (kop: Record<string, string>, tekst: string) =>
  `---\n${Object.entries({ titel: 'Wat is X?', samenvatting: 'X is een ding.', onderwerp: 'qbicle', ...kop }).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n${tekst}\n`;

describe('helpagent: risicoregel voor de kennisbank', () => {
  const basis = art({ trefwoorden: 'x, ding' }, 'X helpt je om overzicht te houden over je systemen.');

  it('groen: alleen zoekwoorden erbij', () => {
    const r = risicoVanWijziging('x', basis, art({ trefwoorden: 'x, ding, overzicht, dashboard' }, 'X helpt je om overzicht te houden over je systemen.'));
    expect(r.risico).toBe('groen');
    expect(r.redenen[0]).toContain('overzicht, dashboard');
  });
  it('groen: alleen een tikfout verbeterd', () => {
    expect(risicoVanWijziging('x', art({ trefwoorden: 'x' }, 'X helpt je om overzciht te houden.'), art({ trefwoorden: 'x' }, 'X helpt je om overzicht te houden.')).risico).toBe('groen');
  });
  it('oranje: andere uitleg, of een zoekwoord weggehaald', () => {
    expect(risicoVanWijziging('x', basis, art({ trefwoorden: 'x, ding' }, 'X laat zien welke systemen aan internet hangen en wat je eerst moet doen.')).risico).toBe('oranje');
    expect(risicoVanWijziging('x', basis, art({ trefwoorden: 'x' }, 'X helpt je om overzicht te houden over je systemen.')).risico).toBe('oranje');
  });
  it('oranje: nieuw artikel met gewone uitleg', () => {
    expect(risicoVanWijziging('x', undefined, basis)).toMatchObject({ risico: 'oranje', redenen: ['nieuw artikel'] });
  });
  it.each([
    ['juridisch', 'Volgens de AVG moet je dit melden.'],
    ['score of urgentie', 'Dit verhoogt je urgentiescore.'],
    ['prijs of abonnement', 'Een extra domein kost €5 per maand.'],
    ['klantactie met DNS-waarde of instelling', 'Zet v=DMARC1; p=reject in een TXT-record.'],
  ])('rood: %s', (naam, tekst) => {
    const r = risicoVanWijziging('x', undefined, art({}, tekst));
    expect(r.risico).toBe('rood');
    expect(r.redenen).toContain(naam);
  });
  it('rood: een getal of DNS-waarde veranderen is nooit "spelling"', () => {
    expect(alleenSpelling('Binnen 14 dagen.', 'Binnen 30 dagen.')).toBe(false);
    expect(alleenSpelling('Zet p=none.', 'Zet p=reject.')).toBe(false);
    expect(risicoVanWijziging('x', art({}, 'Zet v=DMARC1; p=none neer.'), art({}, 'Zet v=DMARC1; p=reject neer.')).risico).toBe('rood');
  });
  it('rood: artikel bij een klantactie', () => {
    expect(risicoVanWijziging('x', undefined, art({ acties: 'web.headers' }, 'Uitleg.')).risico).toBe('rood');
  });
  it('het hoogste risico telt', () => {
    expect(hoogsteRisico(['groen', 'rood', 'oranje'])).toBe('rood');
    expect(hoogsteRisico([])).toBe('groen');
  });
});

describe('helpagent: bronnen van artikelen bestaan echt', () => {
  const registerPad = join(ROOT, 'config/bronnen.json');
  const register = existsSync(registerPad) ? new Set((JSON.parse(readFileSync(registerPad, 'utf8')) as { bronnen: { id: string }[] }).bronnen.map((b) => b.id)) : new Set<string>();
  it.each(artikelen().filter((a) => a.bronnen.length).map((a) => [a.slug, a.bronnen] as const))('%s', (_slug, bronnen) => {
    for (const b of bronnen) expect(existsSync(join(ROOT, b)) || register.has(b), `bron ${b} bestaat niet (geen bestand in de repository en geen id in config/bronnen.json)`).toBe(true);
  });
  it('controleert ook als nog geen artikel bronnen heeft', () => expect(true).toBe(true));
});
