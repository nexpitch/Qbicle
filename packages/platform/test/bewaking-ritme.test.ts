import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addDomain,
  bewakingRitme,
  bewakingVoor,
  createOrganization,
  many,
  nieuwsIntervalUur,
  one,
  poortSignaal,
  porShodanAdres,
  ritmeTekst,
  verifyDomainByDns,
  voegShodanAdressenToe,
  type IpBron,
  bevestigShodanEigenAdres,
  shodanOverzicht,
} from '../src/index.ts';
import { shodanRonde } from '../../worker/src/shodan.ts';
import { syncShodanMonitor } from '../../worker/src/shodan-monitor.ts';
import { controleerBereikbaar, runBereikbaarheid } from '../../worker/src/bereikbaarheid.ts';
import type { WorkerContext } from '../../worker/src/worker.ts';
import { geenGegevens, vanShodanHost, type ApiInfo, type MonitorApi, type ShodanBron, type Waarneming } from '@qbicle/shodan';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

describe('ritme van de bewaking', () => {
  it('standaard snel; dagelijks en wekelijks via de omgeving', () => {
    expect(bewakingRitme({})).toBe('snel');
    expect(bewakingRitme({ QBICLE_BEWAKING_RITME: 'dagelijks' })).toBe('dagelijks');
    expect(bewakingRitme({ QBICLE_BEWAKING_DAGELIJKS: '0' })).toBe('wekelijks');
    expect(nieuwsIntervalUur('snel')).toBe(1);
    expect(nieuwsIntervalUur('dagelijks')).toBe(20);
    expect(ritmeTekst('snel', 'mail')).toBe('Elk uur');
    expect(ritmeTekst('snel', 'bereikbaar')).toBe('Elke 5 minuten');
    expect(ritmeTekst('snel', 'poorten')).toMatch(/paar dagen/);
  });

  it('nieuwe open poort: overname op afstand is direct nakijken, de rest beoordelen', () => {
    expect(poortSignaal('203.0.113.24', { poort: 3389 })).toMatchObject({ feit: 'poort.3389', ernst: 'crit', titel: expect.stringMatching(/extern bureaublad/) });
    expect(poortSignaal('203.0.113.24', { poort: 8443, product: 'nginx' })).toMatchObject({ feit: 'poort.8443', ernst: 'warn' });
    expect(poortSignaal('203.0.113.24', { poort: 22 }).ernst).toBe('warn');
    expect(poortSignaal('203.0.113.24', { poort: 3389 }).uitleg).toMatch(/niet geprobeerd/);
  });

  it('bereikbaarheid: 5xx en geen antwoord zijn niet bereikbaar, een doorverwijzing wel', async () => {
    const antw = (status: number) => (async () => new Response(null, { status })) as unknown as typeof fetch;
    expect((await controleerBereikbaar('https://www.voorbeeld.nl', antw(301))).ok).toBe(true);
    expect((await controleerBereikbaar('https://www.voorbeeld.nl', antw(403))).ok).toBe(true);
    expect(await controleerBereikbaar('https://www.voorbeeld.nl', antw(503))).toMatchObject({ ok: false, status: 503 });
    const stuk = (async () => {
      throw new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND www.voorbeeld.nl') });
    }) as unknown as typeof fetch;
    expect(await controleerBereikbaar('https://www.voorbeeld.nl', stuk)).toMatchObject({ ok: false, fout: 'Het adres is niet te vinden (DNS).' });
  });
});

const ib: IpBron = {
  rdap: async () => ({ netnaam: 'NOORDNET', organisatie: 'Netwerkbedrijf Noord B.V.', bereik: null, contactMails: [] }), // zonder RDAP telt dns niet als bewijs
  ptr: async () => [],
  adressenVan: async (n) => (n === 'www.bakkerij.nl' || n === 'bakkerij.nl' ? ['81.204.1.10'] : []),
  webbestand: async () => null,
};

class NepShodan implements ShodanBron {
  poorten = [443];
  async host(ip: string): Promise<Waarneming> {
    return ip === '81.204.1.10'
      ? vanShodanHost({ ports: this.poorten, data: this.poorten.map((port) => ({ port, transport: 'tcp', timestamp: '2026-12-01T08:00:00' })) })
      : geenGegevens('shodan');
  }
  async internetDb(): Promise<Waarneming> {
    return geenGegevens('internetdb');
  }
  async apiInfo(): Promise<ApiInfo> {
    return { plan: 'freelancer', queryCredits: 10000, scanCredits: 5120, monitoredIps: 0, limietQueryCredits: 10000, limietScanCredits: 5120, limietMonitoredIps: 5120 };
  }
}

class NepMonitor implements MonitorApi {
  log: string[] = [];
  private n = 0;
  async maakAlert(naam: string, ips: string[]) {
    this.log.push(`maak ${naam.startsWith('qbicle-')} ${ips.join(',')}`);
    return `ALERT${++this.n}`;
  }
  async wijzigAlert(id: string, ips: string[]) {
    this.log.push(`wijzig ${id} ${ips.join(',')}`);
  }
  async verwijderAlert(id: string) {
    this.log.push(`verwijder ${id}`);
  }
  async zetTriggers(id: string, t: string[]) {
    this.log.push(`triggers ${id} ${t.includes('new_service')}`);
  }
  async maakWebhook() {
    this.log.push('webhook');
    return 'NOTIFIER1';
  }
  async koppelNotifier(a: string, n: string) {
    this.log.push(`koppel ${a} ${n}`);
  }
}

describe.skipIf(!hasDb)('vaker meekijken: open poorten, Shodan Monitor en bereikbaarheid', () => {
  let p: TestPlatform;
  let org: string;
  let domainId: string;
  const omgeving = { ...process.env };
  const env = (extra: Record<string, string> = {}) => ({ ...process.env, QBICLE_SHODAN: 'aan', ...extra });

  beforeAll(async () => {
    p = await createTestPlatform();
    p.ipbron = ib;
    process.env.QBICLE_SHODAN = 'aan';
    const anna = await loginAs(p, 'anna@bakkerij.nl');
    org = (await createOrganization(p, anna, { name: 'Bakkerij Jansen', kind: 'klant' })).id;
    const d = await addDomain(p, anna, org, { name: 'bakkerij.nl' });
    domainId = d.id;
    p.dns.set('_qbicle-verificatie.bakkerij.nl', [d.instructions.dns.value]);
    expect((await verifyDomainByDns(p, anna, org, d.id)).verified).toBe(true);
    await voegShodanAdressenToe(p, anna, org, { adressen: '81.204.1.10', bevestigd: true });
    // Onbekende partij + dns-bewijs: ook "vast adres, alleen van ons" nodig (Erik 3-12-2026).
    await bevestigShodanEigenAdres(p, anna, org, (await shodanOverzicht(p, anna.userId, org)).adressen.find((a) => a.adres === '81.204.1.10')!.id, true);
  });
  afterAll(async () => {
    process.env = omgeving;
    await p.close();
  });

  it('een nieuwe open poort wordt een signaal en één melding; de eerste waarneming niet', async () => {
    const s = new NepShodan();
    const gemeld: { org: string; titels: string[] }[] = [];
    const meld = async (o: string, m: { titel: string }[]) => void gemeld.push({ org: o, titels: m.map((x) => x.titel) });
    expect(await shodanRonde({ pool: p.pool, mailer: p.mailer, shodan: s, ipbron: ib, env: env(), meld })).toMatchObject({ opgehaald: 1, gemeld: 0 });

    s.poorten = [443, 3389];
    await p.pool.query(`UPDATE shodan_adres SET volgende_op = now() - interval '1 minute'`);
    expect(await shodanRonde({ pool: p.pool, mailer: p.mailer, shodan: s, ipbron: ib, env: env(), meld })).toMatchObject({ gemeld: 1 });
    expect(gemeld).toEqual([{ org, titels: ['Nieuwe open deur op 81.204.1.10: extern bureaublad (RDP)'] }]);

    // Niets veranderd: geen tweede melding.
    await p.pool.query(`UPDATE shodan_adres SET volgende_op = now() - interval '1 minute'`);
    expect(await shodanRonde({ pool: p.pool, mailer: p.mailer, shodan: s, ipbron: ib, env: env(), meld })).toMatchObject({ gemeld: 0 });

    const b = await bewakingVoor(p.pool, org, { ritme: 'snel' });
    expect(b.open).toEqual([expect.objectContaining({ feit: 'poort.3389', ernst: 'crit', asset: expect.objectContaining({ label: '81.204.1.10', type: 'adres' }) })]);
    expect(b.agents.find((a) => a.key === 'poorten')).toMatchObject({ status: 'actief', open: 1 });
    expect(b.agents.find((a) => a.key === 'apparaten')).toMatchObject({ status: 'niet_actief' });
    expect(b.laatstGekeken).toBeInstanceOf(Date);
  });

  it('Shodan Monitor: alleen met vlag en webhook; één melding per organisatie met de bevestigde adressen', async () => {
    const m = new NepMonitor();
    expect(await syncShodanMonitor(p.pool, m, { env: env() })).toBeNull(); // vlag uit
    const aan = env({ QBICLE_SHODAN_MONITOR: 'aan', QBICLE_SHODAN_WEBHOOK_URL: 'https://api.qbicle.test/api/v1/shodan/monitor/abcdefghijklmnopqrstuvwxyz123456' });
    expect(await syncShodanMonitor(p.pool, m, { env: aan })).toEqual({ aangemaakt: 1, bijgewerkt: 0, verwijderd: 0, fouten: 0 });
    expect(m.log).toEqual(['webhook', 'maak true 81.204.1.10', 'triggers ALERT1 true', 'koppel ALERT1 NOTIFIER1']);
    expect(await syncShodanMonitor(p.pool, m, { env: aan })).toEqual({ aangemaakt: 0, bijgewerkt: 0, verwijderd: 0, fouten: 0 });

    // Seintje: alleen het eigen adres onder de eigen melding schuift naar voren, en niet vaker dan eens per kwartier.
    await p.pool.query(`UPDATE shodan_adres SET volgende_op = now() + interval '1 day', laatst_opgehaald_at = now() - interval '1 hour'`);
    expect(await porShodanAdres(p.pool, 'ALERT1', '81.204.1.99')).toBe(0);
    expect(await porShodanAdres(p.pool, 'ANDERS', '81.204.1.10')).toBe(0);
    expect(await porShodanAdres(p.pool, 'ALERT1', '81.204.1.10')).toBe(1);
    await p.pool.query(`UPDATE shodan_adres SET laatst_opgehaald_at = now()`);
    expect(await porShodanAdres(p.pool, 'ALERT1', '81.204.1.10')).toBe(0);

    // Adres weg: melding weg.
    await p.pool.query(`UPDATE shodan_adres SET regel = 'uitsluiten'`);
    expect(await syncShodanMonitor(p.pool, m, { env: aan })).toMatchObject({ verwijderd: 1 });
    await p.pool.query(`UPDATE shodan_adres SET regel = 'bewijs'`);
  });

  it('bereikbaarheid: pas na twee keer op rij een signaal, één melding, vanzelf hersteld als hij weer werkt', async () => {
    await p.pool.query(
      `INSERT INTO subscription (organization_id, plan, billing_interval, monthly_price_cents, status) VALUES ($1, 'mkb', 'jaar', 4900, 'actief')`,
      [org],
    );
    await p.pool.query(
      `INSERT INTO asset (organization_id, domain_id, type, value, source, visibility) VALUES ($1, $2, 'website', 'https://www.bakkerij.nl', 'dns', 'primair')`,
      [org, domainId],
    );
    let status = 503;
    const f = (async () => new Response(null, { status })) as unknown as typeof fetch;
    const ctx = { pool: p.pool, mailer: p.mailer } as unknown as WorkerContext;
    const t0 = Date.now();
    const om = (min: number) => new Date(t0 + min * 60_000);

    expect(await runBereikbaarheid(ctx, { fetch: f, now: om(0) })).toMatchObject({ gecontroleerd: 1, neer: 1, gemeld: 0 });
    expect(await runBereikbaarheid(ctx, { fetch: f, now: om(2) })).toMatchObject({ gecontroleerd: 0 }); // nog niet aan de beurt
    expect(await runBereikbaarheid(ctx, { fetch: f, now: om(5) })).toMatchObject({ gecontroleerd: 1, gemeld: 1 });
    expect(await runBereikbaarheid(ctx, { fetch: f, now: om(10) })).toMatchObject({ gecontroleerd: 1, gemeld: 0 }); // al gemeld
    const sig = await many<{ ernst: string; status: string; titel: string }>(p.pool, `SELECT ernst, status, titel FROM bewaking_signaal WHERE feit = 'web.bereikbaar'`);
    expect(sig).toEqual([{ ernst: 'crit', status: 'nieuw', titel: 'www.bakkerij.nl is niet bereikbaar' }]);

    status = 200;
    expect(await runBereikbaarheid(ctx, { fetch: f, now: om(15) })).toMatchObject({ hersteld: 1 });
    expect((await one<{ status: string }>(p.pool, `SELECT status FROM bewaking_signaal WHERE feit = 'web.bereikbaar'`))!.status).toBe('vanzelf_hersteld');
    const st = (await one<{ controles_24u: number; mislukt_24u: number; fouten_op_rij: number }>(p.pool, `SELECT controles_24u, mislukt_24u, fouten_op_rij FROM website_bereikbaarheid`))!;
    expect(st).toEqual({ controles_24u: 4, mislukt_24u: 3, fouten_op_rij: 0 });
    const b = await bewakingVoor(p.pool, org, { ritme: 'snel' });
    expect(b.agents.find((a) => a.key === 'bereikbaar')).toMatchObject({ ritme: 'Elke 5 minuten', controles: 1 });
  });
});
