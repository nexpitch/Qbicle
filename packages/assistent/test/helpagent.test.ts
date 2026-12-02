import { describe, expect, it } from 'vitest';
import { bevatGeheim, controleerWaarden, gaatOverEigenSituatie, hardeWaarden, laadKennisbank, schoonVraag, vraagSleutel, weekVan } from '../src/index.ts';

describe('helpagent: vragen schonen voor de leercyclus', () => {
  it('vervangt domeinen, e-mail, IP, telefoon, links en lange nummers', () => {
    expect(schoonVraag('Waarom faalt DMARC voor bakkerij-dekorst.nl en mail.bakkerij.nl?')).toBe('Waarom faalt DMARC voor [domein] en [domein]?');
    expect(schoonVraag('Mail anna@bakkerij.nl werkt niet vanaf 192.168.1.10')).toBe('Mail [e-mail] werkt niet vanaf [ip]');
    expect(schoonVraag('Bel me op 06-12345678 of +31 20 123 4567')).toBe('Bel me op [telefoon] of [telefoon]');
    expect(schoonVraag('Zie https://example.com/x?y=1 klantnummer 12345678')).toBe('Zie [link] klantnummer [nummer]');
  });
  it('laat onderwerpen als v=spf1 staan', () => {
    expect(schoonVraag('Wat betekent ~all in v=spf1?')).toBe('Wat betekent ~all in v=spf1?');
  });
  it('bewaart een vraag met een wachtwoord, sleutel of token helemaal niet', () => {
    for (const v of ['mijn wachtwoord is Zomer2026!', 'api key: abcdef123456', 'is sk-ant-api03-abcdefghijk geldig?', 'token ghp_abcdefghijklmnop123', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.x']) {
      expect(bevatGeheim(v)).toBe(true);
      expect(schoonVraag(v)).toBeNull();
    }
    expect(bevatGeheim('Hoe maak ik een sterk wachtwoord?')).toBe(false);
  });
  it('telt dezelfde vraag met andere hoofdletters en leestekens als één', () => {
    expect(vraagSleutel('Wat is DMARC?')).toBe(vraagSleutel('wat is dmarc'));
  });
  it('rekent de week vanaf maandag in Nederlandse tijd', () => {
    expect(weekVan(new Date('2026-12-02T11:00:00Z'))).toBe('2026-11-30');
    expect(weekVan(new Date('2026-12-06T23:30:00Z'))).toBe('2026-12-07'); // maandag 00:30 in Amsterdam
  });
});

describe('helpagent: citaatcontrole op harde waarden', () => {
  const bron = '{"oplos_stappen":"Zet een TXT-record op _dmarc met v=DMARC1; p=quarantine; rua=mailto:dmarc@voorbeeld.nl","prijs_cent":2900,"proef_dagen":14,"score":72}';
  it('vindt DNS-regels, bedragen, percentages, termijnen en poorten', () => {
    const w = hardeWaarden('Zet v=DMARC1; p=reject neer. Dat kost €29 per maand, 14 dagen proef, score 72%, poort 3389.');
    expect(w.map((x) => x.soort).sort()).toEqual(['bedrag', 'dns', 'dns', 'percentage', 'poort', 'termijn'].sort());
  });
  it('keurt goed wat letterlijk in de bron staat (ook bedragen in centen)', () => {
    expect(controleerWaarden('Zet v=DMARC1; p=quarantine; rua=mailto:dmarc@voorbeeld.nl neer. Start kost €29, met 14 dagen proef. Je score is 72%.', [bron]).ok).toBe(true);
  });
  it('keurt af wat verzonnen is', () => {
    const c = controleerWaarden('Zet p=reject neer. Het kost €39 en je krijgt 30 dagen proef.', [bron]);
    expect(c.ok).toBe(false);
    expect(c.ontbrekend.map((x) => x.tekst)).toEqual(['p=reject', '€39', '30 dagen']);
  });
  it('een waarde uit de vraag zelf mag herhaald worden', () => {
    expect(controleerWaarden('Poort 8443 staat open.', [bron], 'Is poort 8443 gevaarlijk?').ok).toBe(true);
  });
  it('gewone getallen zonder eenheid tellen niet', () => {
    expect(controleerWaarden('Volg deze 3 stappen.', ['']).ok).toBe(true);
  });
});

describe('helpagent: welke vragen gaan over de eigen situatie', () => {
  it.each([
    ['Wat moet ik als eerste doen?', true],
    ['Staat DMARC bij mij goed?', true],
    ['Wat kost een extra domein?', true],
    ['Hoe gaat het met voorbeeld.nl?', true],
    ['Verloopt er binnenkort een certificaat?', true],
    ['Wat is DMARC?', false],
    ['Hoe stel ik SPF in?', false],
    ['Kan ik Qbicle zelf hacken?', false],
  ])('%s → %s', (vraag, eigen) => {
    expect(gaatOverEigenSituatie(vraag)).toBe(eigen);
  });
  it('met een asset, een vervolgvraag of op de abonnementspagina altijd de volledige assistent', () => {
    expect(gaatOverEigenSituatie('Wat is dit?', { assetId: '00000000-0000-0000-0000-000000000000' })).toBe(true);
    expect(gaatOverEigenSituatie('En dan?', { geschiedenis: [{ rol: 'klant', tekst: 'x' }] })).toBe(true);
    expect(gaatOverEigenSituatie('Hoe werkt het?', { plek: 'abonnement' })).toBe(true);
  });
});

describe('helpagent: ruim zoeken beslist of het model nodig is', () => {
  const kb = laadKennisbank();
  it('vindt het artikel ook als de vraag veel vulwoorden heeft', () => {
    expect(kb.zoekRuim('Leg SPF uit in gewone taal.').artikelen.map((a) => a.id)).toContain('spf');
  });
  it('vindt niets bij een vraag over iets heel anders (dan geen modelaanroep)', () => {
    expect(kb.zoekRuim('Wat wordt het weer morgen in Utrecht?')).toMatchObject({ artikelen: [] });
    expect(kb.zoekRuim('Wat wordt het weer morgen in Utrecht?').woorden).toBeGreaterThan(0);
  });
});
