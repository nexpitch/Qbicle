import { describe, expect, it } from 'vitest';
import { bronnenVoor, maakArtikelBestand, verzamelBronnen, voegTrefwoordenToe } from '../../../scripts/helpagent-concepten.ts';
import { leesArtikel, risicoVanWijziging } from '../src/index.ts';

describe('helpagent: conceptagent', () => {
  const alle = verzamelBronnen();
  const tekst = 'Qbicle kijkt alleen van buitenaf naar je systemen. '.repeat(6);
  const voorstel = (extra: Record<string, unknown> = {}) => ({
    actie: 'nieuw' as const, reden: '', artikel_slug: '', nieuwe_trefwoorden: [], slug: 'van-buitenaf-kijken', titel: 'Kijkt Qbicle van buitenaf?', samenvatting: 'Ja.',
    onderwerp: 'qbicle', trefwoorden: ['buitenaf', 'scan'], tekst, bronnen: ['packages/help/artikelen/wat-scant-qbicle.md'], ...extra,
  });
  const bron = alle.filter((b) => b.id === 'packages/help/artikelen/wat-scant-qbicle.md');

  it('gebruikt alleen bronnen uit de repository, bij prijsvragen ook de pakketconfiguratie', () => {
    expect(alle.every((b) => !/^https?:/.test(b.id))).toBe(true);
    expect(bronnenVoor('Wat kost een extra domein?', alle).map((b) => b.id)).toContain('config/abonnementen.json');
    expect(bronnenVoor('Hoe stel ik DMARC in?', alle).map((b) => b.id)).toContain('packages/help/artikelen/dmarc.md');
  });

  it('maakt een geldig artikel met bronverwijzing, en het is minstens oranje', () => {
    const a = maakArtikelBestand(voorstel(), bron);
    expect(leesArtikel(a.slug, a.bestand).bronnen).toEqual(['packages/help/artikelen/wat-scant-qbicle.md']);
    expect(risicoVanWijziging(a.slug, undefined, a.bestand).risico).not.toBe('groen');
  });

  it.each([
    ['zonder bron', { bronnen: [] }, /geen bronnen/],
    ['met een bron die niet is meegegeven', { bronnen: ['docs/verzonnen.md'] }, /niet zijn meegegeven/],
    ['met een verzonnen bedrag', { tekst: `${tekst} Dit kost €17 per maand.` }, /waarden staan niet/],
    ['met HTML', { tekst: `${tekst}<script>x</script>` }, /HTML/],
    ['met een bestaande slug', { slug: 'dmarc' }, /bestaat al/],
    ['met een rare slug', { slug: '../etc/passwd' }, /ongeldige slug/],
  ])('weigert een artikel %s', (_n, extra, fout) => {
    expect(() => maakArtikelBestand(voorstel(extra), bron)).toThrow(fout);
  });

  it('voegt zoekwoorden toe aan de kop (groen), zonder dubbele', () => {
    const oud = '---\ntitel: T\nsamenvatting: S\nonderwerp: qbicle\ntrefwoorden: a1, b2\n---\nTekst.\n';
    const nieuw = voegTrefwoordenToe(oud, ['Excel', 'b2', 'export: csv'])!;
    expect(nieuw).toContain('trefwoorden: a1, b2, excel, export csv');
    expect(risicoVanWijziging('t', oud, nieuw).risico).toBe('groen');
    expect(voegTrefwoordenToe(oud, ['a1'])).toBeNull();
  });
});
