import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AsnGegevens } from '@qbicle/aansluiting';
import type { RdapGegevens } from '@qbicle/poortscan';
import {
  bevestigKantooradres,
  controleerKantoorBereikbaarheid,
  createClientForPartner,
  createOrganization,
  cymruNaam,
  getKantooraansluiting,
  kiesModem,
  listAudit,
  ruimKantooraansluitingenOp,
  trekKantooradresIn,
  type AansluitingBron,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

class NepBron implements AansluitingBron {
  rdaps = new Map<string, RdapGegevens>();
  ptrs = new Map<string, string[]>();
  asns = new Map<string, AsnGegevens>();
  gevraagd: string[] = [];
  async rdap(ip: string) {
    this.gevraagd.push(ip);
    return this.rdaps.get(ip) ?? null;
  }
  async ptr(ip: string) {
    return this.ptrs.get(ip) ?? [];
  }
  async asn(ip: string) {
    return this.asns.get(ip) ?? null;
  }
}

const rdap = (netnaam: string, organisatie: string): RdapGegevens => ({ netnaam, organisatie, bereik: null, contactMails: [] });

describe('Team Cymru-namen', () => {
  it('IPv4 en IPv6 omgekeerd', () => {
    expect(cymruNaam('86.80.1.10')).toBe('10.1.80.86.origin.asn.cymru.com');
    expect(cymruNaam('2a02:a400::1')).toBe(`1.0.0.0.${'0.0.0.0.'.repeat(5)}0.0.4.a.2.0.a.2.origin6.asn.cymru.com`);
    expect(cymruNaam('geen-ip')).toBeNull();
  });
});

describe.skipIf(!hasDb)('internetaansluiting herkennen', () => {
  let p: TestPlatform;
  let bron: NepBron;
  let anna: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  const oud = { a: process.env.QBICLE_AANSLUITING, b: process.env.QBICLE_AANSLUITING_BEREIKBAAR };
  const KANTOOR = '86.80.1.10';
  const nu = new Date('2026-12-01T09:00:00Z');
  const opKantoor = () => ({ ...anna, ip: `::ffff:${KANTOOR}` });

  beforeAll(async () => {
    p = await createTestPlatform();
    bron = new NepBron();
    p.aansluitingBron = bron;
    anna = await loginAs(p, 'anna@kantoor.nl');
    org = (await createOrganization(p, anna, { name: 'Kantoor Jansen', kind: 'klant' })).id;
    bron.rdaps.set(KANTOOR, rdap('KPN-RETAIL', 'KPN B.V.'));
    bron.ptrs.set(KANTOOR, ['x86-80-1-10.ftth.kpn.example']);
    bron.asns.set(KANTOOR, { nummer: 1136, naam: 'KPN KPN National, NL' });
    bron.rdaps.set('52.28.1.1', rdap('AMAZON-FRA', 'Amazon Data Services'));
  });
  afterAll(async () => {
    process.env.QBICLE_AANSLUITING = oud.a;
    process.env.QBICLE_AANSLUITING_BEREIKBAAR = oud.b;
    await p?.close();
  });

  it('vlag uit: alles geweigerd', async () => {
    delete process.env.QBICLE_AANSLUITING;
    await expect(bevestigKantooradres(p, opKantoor(), org, { vastAlleenWij: true }, nu)).rejects.toThrow(/staat nog niet aan/);
    await expect(getKantooraansluiting(p, anna.userId, org)).rejects.toThrow(/staat nog niet aan/);
  });

  it('bevestigen: adres van de verbinding, passief herkend, 7 dagen geldig, in het logboek', async () => {
    process.env.QBICLE_AANSLUITING = 'aan';
    const k = await bevestigKantooradres(p, opKantoor(), org, { vastAlleenWij: true }, nu);
    expect(k.adres).toBe(KANTOOR);
    expect(k.herkenning.provider.id).toBe('kpn');
    expect(k.herkenning.lijn.waarde).toBe('glasvezel');
    expect(k.geldigTot.toISOString()).toBe('2026-12-08T09:00:00.000Z');
    expect(k.vastAlleenWij).toBe(true);
    expect(bron.gevraagd).toEqual([KANTOOR]);
    const log = await listAudit(p.pool, org);
    expect(log.some((r) => r.action === 'aansluiting.bevestigd')).toBe(true);
    // Na 7 dagen niet meer geldig.
    const later = await getKantooraansluiting(p, anna.userId, org, new Date('2026-12-08T09:00:01Z'));
    expect(later?.geldig).toBe(false);
  });

  it('modemkeuze: alleen uit de lijst; blijft staan bij opnieuw bevestigen vanaf hetzelfde adres', async () => {
    await expect(kiesModem(p, anna, org, 'iets-anders')).rejects.toThrow(/uit de lijst/);
    await kiesModem(p, anna, org, 'kpn-box-12');
    const k = await bevestigKantooradres(p, opKantoor(), org, { vastAlleenWij: true }, nu);
    expect(k.modemKeuze).toBe('kpn-box-12');
    const n = await p.pool.query('SELECT count(*)::int AS n FROM kantooraansluiting WHERE organization_id = $1', [org]);
    expect(n.rows[0].n).toBe(2); // de vorige is vervangen, niet overschreven
  });

  it('via een VPN/cloud: vastgelegd als geen kantooraansluiting; intern adres geweigerd', async () => {
    const k = await bevestigKantooradres(p, { ...anna, ip: '52.28.1.1' }, org, { vastAlleenWij: false }, nu);
    expect(k.herkenning.soortAdres).toBe('cloud');
    expect(k.modemKeuze).toBeNull();
    await expect(bevestigKantooradres(p, { ...anna, ip: '192.168.1.20' }, org, { vastAlleenWij: false }, nu)).rejects.toThrow(/intern adres/);
    await expect(bevestigKantooradres(p, { ...anna, ip: null }, org, { vastAlleenWij: false }, nu)).rejects.toThrow(/niet bepalen/);
    // Terug naar kantoor.
    await bevestigKantooradres(p, opKantoor(), org, { vastAlleenWij: true }, nu);
  });

  it('IT-partner kan het kantooradres niet bevestigen (dan legt die zijn eigen adres vast)', async () => {
    const piet = await loginAs(p, 'piet@itpartner.nl');
    const partner = (await createOrganization(p, piet, { name: 'IT Partner', kind: 'it-partner' })).id;
    const klant = (await createClientForPartner(p, piet, partner, { name: 'Klant van Piet' })).id;
    await expect(bevestigKantooradres(p, { ...piet, ip: KANTOOR }, klant, { vastAlleenWij: true }, nu)).rejects.toThrow(/IT-partner/);
  });

  it('bereikbaarheid: eigen vlag, één keer per 24 uur, alleen poort 443 en 80 van het bevestigde adres', async () => {
    const gevraagd: string[] = [];
    p.aansluitingProber = async (a, poort) => (gevraagd.push(`${a}:${poort}`), 'stil');
    delete process.env.QBICLE_AANSLUITING_BEREIKBAAR;
    await expect(controleerKantoorBereikbaarheid(p, anna, org, nu)).rejects.toThrow(/juridische toets/);
    process.env.QBICLE_AANSLUITING_BEREIKBAAR = 'aan';
    const u = await controleerKantoorBereikbaarheid(p, anna, org, nu);
    expect(u.uitkomst).toBe('stil');
    expect(gevraagd).toEqual([`${KANTOOR}:443`, `${KANTOOR}:80`]);
    await expect(controleerKantoorBereikbaarheid(p, anna, org, new Date(nu.getTime() + 3_600_000))).rejects.toThrow(/24 uur/);
    const k = await getKantooraansluiting(p, anna.userId, org, nu);
    expect(k?.bereikbaar?.uitkomst).toBe('stil');
  });

  it('intrekken en opruimen na 30 dagen', async () => {
    await trekKantooradresIn(p, anna, org, nu);
    expect(await getKantooraansluiting(p, anna.userId, org, nu)).toBeNull();
    expect(await ruimKantooraansluitingenOp(p.pool, new Date('2026-12-20T00:00:00Z'))).toBe(0);
    expect(await ruimKantooraansluitingenOp(p.pool, new Date('2027-01-01T00:00:00Z'))).toBeGreaterThan(0);
    const n = await p.pool.query('SELECT count(*)::int AS n FROM kantooraansluiting WHERE organization_id = $1', [org]);
    expect(n.rows[0].n).toBe(0);
  });
});
