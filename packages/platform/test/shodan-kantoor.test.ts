import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AsnGegevens } from '@qbicle/aansluiting';
import type { RdapGegevens } from '@qbicle/poortscan';
import {
  addDomain,
  bevestigKantooradres,
  createClientForPartner,
  createOrganization,
  getLogboek,
  herControleerShodanBewijs,
  shodanOverzicht,
  shodanVoorstel,
  trekKantooradresIn,
  verifyDomainByDns,
  voegKantoorToeAanShodan,
  type AansluitingBron,
  type IpBron,
} from '../src/index.ts';
import { shodanRonde } from '../../worker/src/shodan.ts';
import { geenGegevens, vanShodanHistorie, vanShodanHost, type ApiInfo, type ShodanBron } from '@qbicle/shodan';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

const rdap = (netnaam: string, organisatie: string): RdapGegevens => ({ netnaam, organisatie, bereik: null, contactMails: [] });
const KANTOOR = '86.80.1.10';
const MOBIEL = '62.140.1.1';
const ZIGGO = '84.24.1.1';
const KANTOOR2 = '86.80.1.20';
/** Netwerknummer en PTR zeggen "KPN-aansluiting", maar RIPE (zoals Van buiten gezien het leest) zegt "hosting". */
const HOSTING = '86.80.1.30';
/** Zet de PTR van KANTOOR op "dynamic": de verbinding lijkt dan een wisselend adres. */
let kantoorDynamisch = false;

const registers = new Map<string, RdapGegevens>([
  [KANTOOR, rdap('KPN-ZAKELIJK', 'KPN B.V.')],
  [MOBIEL, rdap('KPN-MOBILE', 'KPN B.V.')],
  ['185.230.63.107', rdap('WIX-NET', 'Wix.com Ltd.')],
  [ZIGGO, rdap('ZIGGO-CM', 'Vodafone Libertel B.V.')],
  [KANTOOR2, rdap('KPN-ZAKELIJK', 'KPN B.V.')],
]);

class NepAansluiting implements AansluitingBron {
  async rdap(ip: string) {
    return registers.get(ip) ?? (ip === HOSTING ? rdap('KPN-ZAKELIJK', 'KPN B.V.') : null);
  }
  async ptr(ip: string) {
    if (ip === KANTOOR2) return ['x86-80-1-20.static.ftth.kpn.example'];
    if (ip === HOSTING) return ['x86-80-1-30.static.ftth.kpn.example'];
    if (ip === KANTOOR && kantoorDynamisch) return ['x86-80-1-10.dynamic.ftth.kpn.example'];
    return ip === KANTOOR ? ['x86-80-1-10.static.ftth.kpn.example'] : ip === ZIGGO ? ['54181801.dynamic.ziggo.example'] : [];
  }
  async asn(ip: string): Promise<AsnGegevens | null> {
    if (ip === ZIGGO) return { nummer: 33915, naam: 'TNF-AS Vodafone Libertel B.V., NL' };
    return ip === KANTOOR || ip === KANTOOR2 || ip === HOSTING || ip === MOBIEL ? { nummer: 1136, naam: ip === MOBIEL ? 'KPN-MOBILE KPN Mobile, NL' : 'KPN KPN National, NL' } : null;
  }
}

const ipbron: IpBron = {
  rdap: async (ip) => (ip === HOSTING ? rdap('TRANSIP-NET', 'TransIP B.V.') : registers.get(ip) ?? null),
  ptr: async (ip) => (ip === KANTOOR ? ['x86-80-1-10.static.ftth.kpn.example'] : []),
  adressenVan: async (n) => (n === 'bakkerij.nl' || n === 'www.bakkerij.nl' ? ['172.66.3.8', '185.230.63.107'] : []),
  webbestand: async () => null,
};

describe.skipIf(!hasDb)('Van buiten gezien: eenvoudige flow (kantoor met één klik)', () => {
  let p: TestPlatform;
  let anna: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  const omgeving = { ...process.env };

  beforeAll(async () => {
    p = await createTestPlatform();
    p.ipbron = ipbron;
    p.aansluitingBron = new NepAansluiting();
    process.env.QBICLE_SHODAN = 'aan';
    process.env.QBICLE_AANSLUITING = 'aan';
    process.env.QBICLE_VANBUITEN_EENVOUDIG = 'aan';
    anna = await loginAs(p, 'anna@bakkerij.nl');
    org = (await createOrganization(p, anna, { name: 'Bakkerij Jansen', kind: 'klant' })).id;
    const d = await addDomain(p, anna, org, { name: 'bakkerij.nl' });
    p.dns.set('_qbicle-verificatie.bakkerij.nl', [d.instructions.dns.value]);
    expect((await verifyDomainByDns(p, anna, org, d.id)).verified).toBe(true);
  });
  afterAll(async () => {
    process.env = omgeving;
    await p?.close();
  });

  it('website achter Cloudflare en Wix: uitleg in gewone taal, niets voorgesteld', async () => {
    const v = await shodanVoorstel(p, anna.userId, org);
    expect(v.websites).toEqual([{ domein: 'bakkerij.nl', partij: 'Cloudflare', adressen: ['172.66.3.8', '185.230.63.107'], zeker: true }]);
    expect(v.suggesties).toEqual([]);
  });

  it('mobiel internet telt niet als kantoor', async () => {
    const r = await voegKantoorToeAanShodan(p, { ...anna, ip: MOBIEL }, org, { vastAlleenWij: true });
    expect(r).toMatchObject({ ok: false, melding: expect.stringMatching(/mobiel internet/) });
  });

  it('een verbinding via Cloudflare (bijv. WARP) telt niet als kantoor', async () => {
    const r = await voegKantoorToeAanShodan(p, { ...anna, ip: '104.28.1.1' }, org, { vastAlleenWij: true });
    expect(r).toMatchObject({ ok: false });
  });

  it('wisselend adres (bijv. Ziggo dynamic) telt niet: niets vast te controleren, en de kantoorbevestiging blijft onaangeroerd', async () => {
    const r = await voegKantoorToeAanShodan(p, { ...anna, ip: ZIGGO }, org, { vastAlleenWij: true });
    expect(r).toMatchObject({ ok: false, melding: expect.stringMatching(/vast internetadres/) });
    expect((await p.pool.query(`SELECT count(*)::int AS n FROM kantooraansluiting WHERE organization_id = $1`, [org])).rows[0].n).toBe(0);
  });

  it('registers verschillen (aansluiting volgens het netwerk, hosting volgens RIPE): nooit via de kantoorklik', async () => {
    const r = await voegKantoorToeAanShodan(p, { ...anna, ip: HOSTING }, org, { vastAlleenWij: true });
    expect(r).toMatchObject({ ok: false, melding: expect.stringMatching(/niet automatisch/) });
    expect((await shodanOverzicht(p, anna.userId, org)).adressen.find((x) => x.adres === HOSTING)).toBeUndefined();
    expect((await p.pool.query(`SELECT count(*)::int AS n FROM kantooraansluiting WHERE organization_id = $1`, [org])).rows[0].n).toBe(0);
  });

  it('zonder vinkje: geweigerd', async () => {
    await expect(voegKantoorToeAanShodan(p, { ...anna, ip: KANTOOR }, org, { vastAlleenWij: false })).rejects.toThrow(/Bevestig/);
  });

  it('IT-partner kan het niet vanaf zijn eigen kantoor', async () => {
    const piet = await loginAs(p, 'piet@itpartner.nl');
    const partner = (await createOrganization(p, piet, { name: 'IT Partner', kind: 'it-partner' })).id;
    const klant = (await createClientForPartner(p, piet, partner, { name: 'Klant van Piet' })).id;
    await expect(voegKantoorToeAanShodan(p, { ...piet, ip: KANTOOR }, klant, { vastAlleenWij: true })).rejects.toThrow();
  });

  it('op kantoor: één klik, adres van de verbinding, meteen actief met bewijs "aansluiting"', async () => {
    const r = await voegKantoorToeAanShodan(p, { ...anna, ip: `::ffff:${KANTOOR}` }, org, { vastAlleenWij: true });
    expect(r).toEqual({ ok: true, adres: KANTOOR, actief: true });
    const a = (await shodanOverzicht(p, anna.userId, org)).adressen.find((x) => x.adres === KANTOOR)!;
    expect(a).toMatchObject({ soort: 'provider', bewijsMethode: 'aansluiting', actief: true });
    // Nog een keer klikken: geen dubbel adres.
    await voegKantoorToeAanShodan(p, { ...anna, ip: KANTOOR }, org, { vastAlleenWij: true });
    expect((await shodanOverzicht(p, anna.userId, org)).adressen.filter((x) => x.adres === KANTOOR)).toHaveLength(1);
  });

  it('kantoorbevestiging verlopen: bewijs vervalt bij de verversing', async () => {
    const a = (await shodanOverzicht(p, anna.userId, org)).adressen.find((x) => x.adres === KANTOOR)!;
    const rij = { id: a.id, organizationId: org, adres: KANTOOR, soort: 'provider', regel: 'bevestiging', bewijsMethode: 'aansluiting', bewijsDetail: null } as unknown as Parameters<typeof herControleerShodanBewijs>[2];
    expect(await herControleerShodanBewijs(p.pool, ipbron, rij)).toBe(true);
    await p.pool.query(`UPDATE kantooraansluiting SET bevestigd_at = now() - interval '8 days', geldig_tot = now() - interval '1 day' WHERE organization_id = $1`, [org]);
    expect(await herControleerShodanBewijs(p.pool, ipbron, rij)).toBe(false);
    expect((await shodanOverzicht(p, anna.userId, org)).adressen.find((x) => x.adres === KANTOOR)).toMatchObject({ actief: false, bewijsNodig: true });
  });
});

describe.skipIf(!hasDb)('Van buiten gezien: kantoorbewijs volgt de kantoorbevestiging', () => {
  let p: TestPlatform;
  let anna: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  const omgeving = { ...process.env };
  beforeAll(async () => {
    p = await createTestPlatform();
    p.ipbron = ipbron;
    p.aansluitingBron = new NepAansluiting();
    process.env.QBICLE_SHODAN = 'aan';
    process.env.QBICLE_AANSLUITING = 'aan';
    process.env.QBICLE_VANBUITEN_EENVOUDIG = 'aan';
    anna = await loginAs(p, 'anna@bakkerij.nl');
    org = (await createOrganization(p, anna, { name: 'Bakkerij Jansen', kind: 'klant' })).id;
    const d = await addDomain(p, anna, org, { name: 'bakkerij.nl' });
    p.dns.set('_qbicle-verificatie.bakkerij.nl', [d.instructions.dns.value]);
    await verifyDomainByDns(p, anna, org, d.id);
    await voegKantoorToeAanShodan(p, { ...anna, ip: KANTOOR }, org, { vastAlleenWij: true });
  });
  afterAll(async () => {
    process.env = omgeving;
    await p?.close();
  });
  const kantoor = async () => (await shodanOverzicht(p, anna.userId, org)).adressen.find((x) => x.adres === KANTOOR)!;

  it('na 7 dagen meteen niet meer actief, ook vóór de verversing', async () => {
    expect((await kantoor()).actief).toBe(true);
    await p.pool.query(`UPDATE shodan_adres SET bewijs_at = now() - interval '8 days' WHERE organization_id = $1`, [org]);
    expect((await kantoor()).actief).toBe(false);
    await p.pool.query(`UPDATE shodan_adres SET bewijs_at = now() WHERE organization_id = $1`, [org]);
  });

  it('kantoorklik haalt de huidige stand op, maar nooit de historie', async () => {
    const historie: string[] = [];
    const shodan: ShodanBron = {
      host: async (ip) => (ip === KANTOOR ? vanShodanHost({ ports: [3389], data: [{ port: 3389, transport: 'tcp', timestamp: '2026-11-30T08:00:00' }] }) : geenGegevens('shodan')),
      internetDb: async () => geenGegevens('internetdb'),
      apiInfo: async (): Promise<ApiInfo> => ({ plan: 'freelancer', queryCredits: 10000, scanCredits: 5120, monitoredIps: 0, limietQueryCredits: 10000, limietScanCredits: 5120, limietMonitoredIps: 5120 }),
      dnsDomein: async () => ({ namen: [], meer: false }),
      hostHistorie: async (ip) => {
        historie.push(ip);
        return vanShodanHistorie({ data: [] });
      },
    };
    const r = await shodanRonde({ pool: p.pool, mailer: p.mailer, shodan, ipbron, env: { ...process.env, QBICLE_SHODAN_HISTORIE: 'aan' } });
    expect(r).toMatchObject({ opgehaald: 1, historie: 0 });
    expect(historie).toEqual([]);
  });

  it('een ander kantooradres binnen 30 dagen: geweigerd, het bestaande blijft staan', async () => {
    const r = await voegKantoorToeAanShodan(p, { ...anna, ip: KANTOOR2 }, org, { vastAlleenWij: true });
    expect(r).toMatchObject({ ok: false, melding: expect.stringMatching(/30 dagen/) });
    expect((await kantoor()).actief).toBe(true);
  });

  it('hetzelfde adres is al kantoor van een ander bedrijf: geweigerd', async () => {
    const bert = await loginAs(p, 'bert@slagerij.nl');
    const org2 = (await createOrganization(p, bert, { name: 'Slagerij Bos', kind: 'klant' })).id;
    const d = await addDomain(p, bert, org2, { name: 'slagerij.nl' });
    p.dns.set('_qbicle-verificatie.slagerij.nl', [d.instructions.dns.value]);
    expect((await verifyDomainByDns(p, bert, org2, d.id)).verified).toBe(true);
    const r = await voegKantoorToeAanShodan(p, { ...bert, ip: KANTOOR }, org2, { vastAlleenWij: true });
    expect(r).toMatchObject({ ok: false, melding: expect.stringMatching(/niet automatisch/) });
    expect((await shodanOverzicht(p, bert.userId, org2)).adressen).toHaveLength(0);
    // Niets herkenbaars in het logboek van Bert: de reden staat alleen intern.
    expect(JSON.stringify(await getLogboek(p, bert.userId, org2))).not.toMatch(/kantoor_geweigerd|andere_organisatie/);
    expect((await p.pool.query(`SELECT count(*)::int AS n FROM kantooraansluiting WHERE organization_id = $1`, [org2])).rows[0].n).toBe(0);
    expect((await kantoor()).actief).toBe(true);
  });

  it('aansluitingspagina verlengt het Shodan-bewijs nooit (alleen de kantoorklik, met al zijn controles)', async () => {
    await p.pool.query(`UPDATE shodan_adres SET bewijs_at = now() - interval '3 days' WHERE organization_id = $1 AND adres = $2::inet`, [org, KANTOOR]);
    await bevestigKantooradres(p, { ...anna, ip: KANTOOR }, org, { vastAlleenWij: true });
    const r = (await p.pool.query(`SELECT bewijs_methode, bewijs_at < now() - interval '2 days' AS oud FROM shodan_adres WHERE organization_id = $1 AND adres = $2::inet`, [org, KANTOOR])).rows[0];
    expect(r).toEqual({ bewijs_methode: 'aansluiting', oud: true });
    expect((await kantoor()).actief).toBe(true);
  });

  it('vlag uit = noodstop: kantoorbewijs telt meteen niet meer, ook niet bij de verversing', async () => {
    process.env.QBICLE_VANBUITEN_EENVOUDIG = 'uit';
    try {
      expect((await kantoor()).actief).toBe(false);
      const a = await kantoor();
      const rij = { id: a.id, organizationId: org, adres: KANTOOR, soort: 'provider', regel: 'bevestiging', bewijsMethode: 'aansluiting', bewijsDetail: null } as unknown as Parameters<typeof herControleerShodanBewijs>[2];
      expect(await herControleerShodanBewijs(p.pool, ipbron, rij)).toBe(false);
      expect((await kantoor()).bewijsMethode).toBeNull();
    } finally {
      process.env.QBICLE_VANBUITEN_EENVOUDIG = 'aan';
    }
    // Weer aan: opnieuw klikken op kantoor zet het terug (geen ander adres, dus geen grens van 30 dagen).
    expect(await voegKantoorToeAanShodan(p, { ...anna, ip: KANTOOR }, org, { vastAlleenWij: true })).toMatchObject({ ok: true });
  });

  it('aansluitingspagina met een adres dat nu wisselend lijkt: het Shodan-bewijs wordt niet verlengd maar weggehaald', async () => {
    kantoorDynamisch = true;
    p.aansluitingBron = new NepAansluiting(); // nieuwe bron: geen herkenning uit de cache
    try {
      await bevestigKantooradres(p, { ...anna, ip: KANTOOR }, org, { vastAlleenWij: true });
      expect(await kantoor()).toMatchObject({ actief: false, bewijsMethode: null });
    } finally {
      kantoorDynamisch = false;
      p.aansluitingBron = new NepAansluiting();
    }
  });

  it('intrekken van het kantooradres haalt het bewijs meteen weg', async () => {
    await trekKantooradresIn(p, anna, org);
    expect(await kantoor()).toMatchObject({ actief: false, bewijsMethode: null });
  });
});
