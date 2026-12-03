import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addDomain,
  bewaarShodanApiStand,
  createOrganization,
  meldShodanCredits,
  shodanCredits,
  shodanGebruik,
  shodanOverzicht,
  shodanSubdomeinen,
  telShodanVerzoek,
  verifyDomainByDns,
  voegShodanAdressenToe,
  type IpBron,
  bevestigShodanEigenAdres,
} from '../src/index.ts';
import { shodanRonde } from '../../worker/src/shodan.ts';
import { geenGegevens, vanShodanHistorie, vanShodanHost, type ApiInfo, type HostHistorie, type ShodanBron, type Waarneming } from '@qbicle/shodan';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

const ib: IpBron = {
  // Zonder RDAP-antwoord telt dns niet als bewijs; daarom een bekend netwerk.
  rdap: async () => ({ netnaam: 'NOORDNET', organisatie: 'Netwerkbedrijf Noord B.V.', bereik: null, contactMails: [] }),
  ptr: async () => [],
  adressenVan: async (n) => (n === 'www.bakkerij.nl' || n === 'bakkerij.nl' ? ['81.204.1.10'] : []),
  webbestand: async () => null,
};

class NepShodan implements ShodanBron {
  dnsGevraagd: string[] = [];
  historieGevraagd: string[] = [];
  dnsFout = false;
  async host(ip: string): Promise<Waarneming> {
    return ip === '81.204.1.10' ? vanShodanHost({ ports: [3389], data: [{ port: 3389, transport: 'tcp', timestamp: '2026-11-30T08:00:00' }] }) : geenGegevens('shodan');
  }
  async internetDb(): Promise<Waarneming> {
    return geenGegevens('internetdb');
  }
  async apiInfo(): Promise<ApiInfo> {
    return { plan: 'freelancer', queryCredits: 10000, scanCredits: 5120, monitoredIps: 0, limietQueryCredits: 10000, limietScanCredits: 5120, limietMonitoredIps: 5120 };
  }
  async dnsDomein(domein: string) {
    this.dnsGevraagd.push(domein);
    if (this.dnsFout) throw new Error('storing');
    return { namen: [`mail.${domein}`, `vpn.${domein}`], meer: false };
  }
  async hostHistorie(ip: string): Promise<HostHistorie | null> {
    this.historieGevraagd.push(ip);
    return vanShodanHistorie({
      data: [
        { port: 3389, transport: 'tcp', timestamp: '2024-03-02T10:00:00', product: 'Remote Desktop Protocol' },
        { port: 3389, transport: 'tcp', timestamp: '2026-11-30T08:00:00', product: 'Remote Desktop Protocol' },
      ],
    });
  }
}

describe.skipIf(!hasDb)('Shodan: subdomeinen, historie en querycredits', () => {
  let p: TestPlatform;
  let anna: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  const omgeving = { ...process.env };
  const env = (extra: Record<string, string> = {}) => ({ ...process.env, QBICLE_SHODAN: 'aan', QBICLE_SHODAN_DNS: 'aan', QBICLE_SHODAN_HISTORIE: 'aan', ...extra });

  beforeAll(async () => {
    p = await createTestPlatform();
    p.ipbron = ib;
    process.env.QBICLE_SHODAN = 'aan';
    delete process.env.QBICLE_SHODAN_CREDITS;
    anna = await loginAs(p, 'anna@bakkerij.nl');
    org = (await createOrganization(p, anna, { name: 'Bakkerij Jansen', kind: 'klant' })).id;
    const d = await addDomain(p, anna, org, { name: 'bakkerij.nl' });
    p.dns.set('_qbicle-verificatie.bakkerij.nl', [d.instructions.dns.value]);
    expect((await verifyDomainByDns(p, anna, org, d.id)).verified).toBe(true);
  });
  afterAll(async () => {
    process.env = omgeving;
    await p.close();
  });

  it('subdomeinen: vlag uit of niet-bevestigd domein = geen verzoek', async () => {
    const s = new NepShodan();
    expect(await shodanSubdomeinen(p.pool, s, 'bakkerij.nl', { env: { ...env(), QBICLE_SHODAN_DNS: '' } })).toBeNull();
    expect(await shodanSubdomeinen(p.pool, s, 'iemand-anders.nl', { env: env() })).toBeNull();
    expect(s.dnsGevraagd).toEqual([]);
  });

  it('subdomeinen: één verzoek per domein per week, daarna uit de opslag', async () => {
    const s = new NepShodan();
    const nu = new Date();
    expect(await shodanSubdomeinen(p.pool, s, 'Bakkerij.nl', { env: env(), nu })).toEqual({ namen: ['mail.bakkerij.nl', 'vpn.bakkerij.nl'] });
    await shodanSubdomeinen(p.pool, s, 'bakkerij.nl', { env: env(), nu: new Date(nu.getTime() + 3 * 86_400_000) });
    expect(s.dnsGevraagd).toEqual(['bakkerij.nl']);
    // Na een week opnieuw; gaat dat mis, dan de bewaarde lijst.
    s.dnsFout = true;
    expect(await shodanSubdomeinen(p.pool, s, 'bakkerij.nl', { env: env(), nu: new Date(nu.getTime() + 8 * 86_400_000) })).toEqual({
      namen: ['mail.bakkerij.nl', 'vpn.bakkerij.nl'],
    });
    expect(s.dnsGevraagd).toHaveLength(2);
  });

  it('credits: eigen telling en /api-info, de hoogste telt; boven rood geen nieuwe verzoeken', async () => {
    await telShodanVerzoek(p.pool, 'dns', true);
    await telShodanVerzoek(p.pool, 'host', true); // kost geen credits
    await telShodanVerzoek(p.pool, 'historie', true); // kost ook geen credits (meting 1-12-2026)
    expect((await shodanCredits(p.pool, env())).inGebruik).toBeGreaterThanOrEqual(1);
    await bewaarShodanApiStand(p.pool, { plan: 'freelancer', queryCredits: 2500, limietQueryCredits: 10000 });
    const c = await shodanCredits(p.pool, env());
    expect(c).toMatchObject({ inGebruik: 7500, limiet: 10000, niveau: 'geel' });

    expect(await meldShodanCredits(p, { ...env(), QBICLE_SHODAN_MELDING_AAN: 'erik@nexpitch.test' })).toBe('geel');
    expect(await meldShodanCredits(p, { ...env(), QBICLE_SHODAN_MELDING_AAN: 'erik@nexpitch.test' })).toBeNull();
    expect(p.mailer.last('erik@nexpitch.test')?.subject).toMatch(/querycredits 75% gebruikt/);

    await bewaarShodanApiStand(p.pool, { plan: 'freelancer', queryCredits: 500, limietQueryCredits: 10000 });
    const s = new NepShodan();
    await p.pool.query(`UPDATE shodan_dns_domein SET opgehaald_at = now() - interval '30 days'`);
    expect(await shodanSubdomeinen(p.pool, s, 'bakkerij.nl', { env: env() })).toEqual({ namen: ['mail.bakkerij.nl', 'vpn.bakkerij.nl'] });
    expect(s.dnsGevraagd).toEqual([]);
    const g = await shodanGebruik(p.pool);
    expect(g.credits.niveau).toBe('rood');
    expect(g.meldingen[0]).toMatchObject({ soort: 'credits', niveau: 'geel' });
    await bewaarShodanApiStand(p.pool, { plan: 'freelancer', queryCredits: 10000, limietQueryCredits: 10000 });
    await p.pool.query(`DELETE FROM shodan_verzoek_dag`);
  });

  it('historie: één keer per adres, daarna "voor het eerst gezien" per dienst', async () => {
    await voegShodanAdressenToe(p, anna, org, { adressen: '81.204.1.10', bevestigd: true });
    // Onbekende partij + dns-bewijs: ook "vast adres, alleen van ons" nodig (Erik 3-12-2026).
    await bevestigShodanEigenAdres(p, anna, org, (await shodanOverzicht(p, anna.userId, org)).adressen.find((a) => a.adres === '81.204.1.10')!.id, true);
    const s = new NepShodan();
    const r = await shodanRonde({ pool: p.pool, mailer: p.mailer, shodan: s, ipbron: ib, env: env() });
    expect(r).toMatchObject({ status: 'klaar', opgehaald: 1, historie: 1 });
    const a = (await shodanOverzicht(p, anna.userId, org)).adressen[0]!;
    expect(a.sindsWanneer?.poorten[0]).toMatchObject({ poort: 3389, eersteKeer: '2024-03-02T10:00:00.000Z', keren: 2 });

    await p.pool.query(`UPDATE shodan_adres SET volgende_op = now() - interval '1 minute'`);
    const r2 = await shodanRonde({ pool: p.pool, mailer: p.mailer, shodan: s, ipbron: ib, env: env() });
    expect(r2).toMatchObject({ opgehaald: 1, historie: 0 });
    expect(s.historieGevraagd).toEqual(['81.204.1.10']);
  });

  it('historie staat uit zonder vlag', async () => {
    await p.pool.query(`UPDATE shodan_adres SET historie = NULL, historie_opgehaald_at = NULL, volgende_op = now() - interval '1 minute'`);
    const s = new NepShodan();
    const r = await shodanRonde({ pool: p.pool, mailer: p.mailer, shodan: s, ipbron: ib, env: env({ QBICLE_SHODAN_HISTORIE: '' }) });
    expect(r).toMatchObject({ opgehaald: 1, historie: 0 });
    expect(s.historieGevraagd).toEqual([]);
  });
});
