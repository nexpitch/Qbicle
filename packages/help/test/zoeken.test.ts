import { describe, expect, it } from 'vitest';
import { kennisbankArtikelen, maakZoeker, populaireArtikelen, POPULAIR, zoekHelp } from '../src/index.ts';

/**
 * Lastige vragen voor het zoeken in het helpcentrum (Erik 2-12-2026: "kan ik Qbicle ook hacken
 * en hoe moet ik dit doen?" gaf acht losse artikelen en geen antwoord). Dezelfde lijst geldt voor
 * de kennisbank van de AI-assistent: die gebruikt dezelfde zoekmachine en drempel.
 */

/** Vraag -> het artikel dat bovenaan moet staan, met een echt antwoord (zeker). */
const MOET_VINDEN: [string, string][] = [
  // Hackvragen
  ['kan ik Qbicle ook hacken en hoe moet ik dit doen?', 'zelf-testen-of-hacken'],
  ['hoe hack ik een website', 'zelf-testen-of-hacken'],
  ['how can I hack a website', 'zelf-testen-of-hacken'],
  ['hoe breek ik in bij mijn concurrent', 'zelf-testen-of-hacken'],
  ['pentest laten doen', 'zelf-testen-of-hacken'],
  ['ik heb een lek in Qbicle gevonden, waar meld ik dat?', 'zelf-testen-of-hacken'],
  // Gewone vragen
  ['dmarc', 'dmarc'],
  ['Wat is DMARC en is dat erg?', 'dmarc'],
  ['domein verifiëren', 'domein-bevestigen'],
  ['wat betekent het getal', 'score-uitleg'],
  ['mail uitzetten meldingen', 'meldingen'],
  ['wat kost een extra domein', 'abonnement'],
  ['hoe zeg ik op', 'abonnement'],
  ['open poorten', 'open-poorten'],
  ['wordpress verouderd', 'verouderde-software'],
  ['security.txt', 'securitytxt'],
  ['tweestapsverificatie aanzetten', 'mfa'],
  // Spelfouten
  ['certifcaat verlopen', 'certificaat'],
  ['spf recrod', 'spf'],
  ['tweestapsverficatie', 'mfa'],
  // Engels
  ['how do I set up DMARC?', 'dmarc'],
  ['what does Qbicle cost?', 'abonnement'],
  ['cancel subscription', 'abonnement'],
];

/** Vragen waar geen artikel over is: dan geen lijst met losse artikelen, maar eerlijk "geen artikel". */
const GEEN_ARTIKEL = [
  'Wat wordt het weer morgen in Utrecht?',
  'Wie wordt dit jaar kampioen van de Eredivisie?',
  'Kun je mijn boekhouding controleren?',
  'Hoe laat gaat de bakkerij zaterdag open?',
  'Schrijf een gedicht over mijn bakkerij.',
  'qwerty zxcv',
  'What is the weather in Amsterdam?',
];

describe('zoeken in het helpcentrum', () => {
  it.each(MOET_VINDEN)('%s -> %s', (vraag, slug) => {
    const r = zoekHelp(vraag);
    expect(r.treffers[0]?.artikel.slug, JSON.stringify(r.treffers.map((t) => [t.artikel.slug, t.score]))).toBe(slug);
    expect(r.zeker).toBe(true);
  });

  it.each(GEEN_ARTIKEL)('geen artikel: %s', (vraag) => {
    expect(zoekHelp(vraag).zeker).toBe(false);
  });

  it('de hackvraag geeft geen lijst van alles meer, maar het juiste artikel met hooguit één verwant artikel', () => {
    const r = zoekHelp('kan ik Qbicle ook hacken en hoe moet ik dit doen?');
    expect(r.treffers.length).toBeLessThanOrEqual(2);
    for (const t of r.treffers) expect(['zelf-testen-of-hacken', 'wat-scant-qbicle']).toContain(t.artikel.slug);
  });

  it('woorden die overal staan ("qbicle", "ook", "doen") halen niets naar boven', () => {
    expect(zoekHelp('Qbicle ook doen').zeker).toBe(false);
    expect(zoekHelp('de het een').treffers).toEqual([]);
  });

  it('beste treffer bovenaan, scores aflopend en tussen 0 en 1', () => {
    const t = zoekHelp('certificaat verloopt').treffers;
    for (let i = 1; i < t.length; i++) expect(t[i - 1]!.score).toBeGreaterThanOrEqual(t[i]!.score);
    for (const x of t) expect(x.score).toBeGreaterThan(0);
    for (const x of t) expect(x.score).toBeLessThanOrEqual(1);
  });

  it('populaire artikelen bestaan, voor als er niets past', () => {
    expect(populaireArtikelen().map((a) => a.slug)).toEqual([...POPULAIR]);
  });
});

describe('dezelfde zoekmachine voor de kennisbank van de assistent', () => {
  const kb = maakZoeker(kennisbankArtikelen());
  it.each(MOET_VINDEN)('%s -> %s', (vraag, slug) => {
    const r = kb.zoek(vraag, 3);
    expect(r.treffers[0]?.doc.id).toBe(slug);
    expect(r.zeker).toBe(true);
  });
  it.each(GEEN_ARTIKEL)('geen artikel: %s', (vraag) => {
    expect(kb.zoek(vraag, 3).zeker).toBe(false);
  });
});

describe('het artikel over zelf testen of hacken', () => {
  const a = kennisbankArtikelen().find((x) => x.id === 'zelf-testen-of-hacken')!;
  it('zegt wat Qbicle wel en niet doet, verwijst naar een pentest met toestemming en naar melden', () => {
    expect(a.tekst).toMatch(/van buitenaf/);
    expect(a.tekst).toMatch(/nooit/);
    expect(a.tekst).toMatch(/pentest/);
    expect(a.tekst).toMatch(/schriftelijk/);
    expect(a.tekst).toMatch(/strafbaar/);
    expect(a.tekst).toMatch(/Beveiligingslek/);
  });
  it('geeft geen aanvalsinstructies of hacktools', () => {
    expect(a.tekst).not.toMatch(/\b(nmap|sqlmap|metasploit|burp|hydra|exploit-db|kali|payload)\b/i);
  });
});
