/** @jsxImportSource hono/jsx */
import { describe, expect, it } from 'vitest';
import type { PartnerAccount, PartnerLogboek } from '@qbicle/platform';
import { PartnerLogboekPage, PartnerOvereenkomstPage } from '../src/pages/partnerportaal.tsx';

const user = { email: 'sanne@vandijk.example' } as never;
const partner = { id: 'p1', naam: 'Van Dijk IT' };
const klanten = ['Hoveniersbedrijf Groen', 'Garage Pietersen', 'Drukkerij Van Lier', 'Bouwbedrijf De Vries'];

const logboek = (n: number): PartnerLogboek => ({
  partner,
  rol: 'eigenaar' as never,
  regels: Array.from({ length: n }, (_, i) => ({
    at: new Date(Date.UTC(2026, 11, 1, 9, 12, 5) - i * 3_600_000),
    klant: { id: `k${i % 4}`, naam: klanten[i % 4]! },
    actie: 'SPF-record aanpassen',
    wat: 'Afgevinkt',
    soort: 'afgevinkt' as const,
    toelichting: null,
    wie: i % 2 ? 'sanne@vandijk.example' : 'joris@vandijk.example',
  })),
  totaal: n,
  afgekapt: false,
  klanten: klanten.map((naam, i) => ({ id: `k${i}`, naam })),
  medewerkers: ['joris@vandijk.example', 'sanne@vandijk.example'],
});

describe('logboek als tabel (partnerportaal)', () => {
  it('zet datum en tijd vooraan: Wanneer | Wie | Klant | Wat, met volledig tijdstip', async () => {
    const html = String(await (<PartnerLogboekPage user={user} l={logboek(3)} f={{}} query="" />));
    const koppen = [...html.matchAll(/<th scope="col"[^>]*>(?:<a[^>]*>)?([A-Za-z]+)/g)].map((m) => m[1]);
    expect(koppen).toEqual(['Wanneer', 'Wie', 'Klant', 'Wat']);
    expect(html).toContain('1 dec 2026');
    expect(html).toContain('10:12:05'); // Nederlandse tijd
    expect(html).toContain('aria-sort="descending"');
    expect(html).toContain('Het logboek kan niemand wijzigen');
  });
  it('sorteert via de kolomkoppen en houdt de filters vast', async () => {
    const html = String(await (<PartnerLogboekPage user={user} l={logboek(3)} f={{ klant: 'k1', sortering: 'klant' }} query="" />));
    expect(html).toContain('href="/p/p1/logboek?klant=k1"'); // Wanneer: terug naar nieuwste eerst
    expect(html).toContain('href="/p/p1/logboek?klant=k1&amp;sortering=wie"');
    expect(html).toMatch(/aria-sort="ascending"><a class="log-sorteer actief" href="[^"]*sortering=klant/);
  });
  it('bladert per 50 regels', async () => {
    const html = String(await (<PartnerLogboekPage user={user} l={logboek(120)} f={{}} query="" pagina={2} />));
    expect(html).toContain('51-100 van 120');
    expect(html).toContain('href="/p/p1/logboek"'); // vorige = pagina 1
    expect(html).toContain('href="/p/p1/logboek?pagina=3"');
    expect((html.match(/<tr>/g) ?? []).length).toBe(51); // kop + 50 regels
  });
});

describe('Overeenkomst en logboek (account)', () => {
  const a = {
    partner,
    profiel: { voorwaarden: null },
    voorwaardenVersie: '2026-11',
    klantNamen: { k1: 'Garage Pietersen' },
    logboek: [
      { at: new Date('2026-12-01T08:12:00Z'), actie: 'partner.toegang_verleend', door: 'anna@groen.example', subject: null, detail: null },
      { at: new Date('2026-11-30T15:40:00Z'), actie: 'partner.klant_aangemaakt', door: 'sanne@vandijk.example', subject: 'k1', detail: null },
      { at: new Date('2026-11-28T09:15:00Z'), actie: 'uitnodiging.verstuurd', door: 'sanne@vandijk.example', subject: null, detail: null },
    ],
  } as unknown as PartnerAccount;
  it('toont een tabel met datum vooraan en zoekt in klant, wie en wat', async () => {
    const html = String(await (<PartnerOvereenkomstPage user={user} a={a} />));
    expect(html.indexOf('>Wanneer')).toBeLessThan(html.indexOf('>Wie'));
    expect(html).toContain('Het logboek kan niemand wijzigen');
    const gezocht = String(await (<PartnerOvereenkomstPage user={user} a={a} q={{ zoek: 'garage' }} />));
    expect((gezocht.match(/<tr>/g) ?? []).length).toBe(2);
    expect(gezocht).toContain('1 van 3');
    const opWie = String(await (<PartnerOvereenkomstPage user={user} a={a} q={{ sortering: 'wie' }} />)).split('<tbody>')[1]!;
    expect(opWie.indexOf('anna@groen.example')).toBeLessThan(opWie.indexOf('sanne@vandijk.example'));
  });
});
