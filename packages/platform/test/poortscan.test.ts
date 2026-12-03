import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  acceptInvitation,
  addDomain,
  bevestigEigenServer,
  bevestigScanadres,
  confirmEmailVerification,
  startEmailVerification,
  sterkBevestigdeDomeinen,
  controleerBewijs,
  createOrganization,
  extractToken,
  getScanopdracht,
  inviteMember,
  listAudit,
  maakScanopdracht,
  tekenScanopdracht,
  trekScanopdrachtIn,
  verifyDomainByDns,
  type IpBron,
  type ScanopdrachtInvoer,
} from '../src/index.ts';
import { planPoortscans, voerVolgendePoortscanUit } from '../../worker/src/poortscan.ts';
import type { RdapGegevens, Verbind } from '@qbicle/poortscan';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

class NepIpBron implements IpBron {
  rdaps = new Map<string, RdapGegevens>();
  ptrs = new Map<string, string[]>();
  namen = new Map<string, string[]>();
  bestanden = new Map<string, string>();
  async rdap(ip: string) {
    return this.rdaps.get(ip) ?? null;
  }
  async ptr(ip: string) {
    return this.ptrs.get(ip) ?? [];
  }
  async adressenVan(n: string) {
    return this.namen.get(n) ?? [];
  }
  async webbestand(ip: string) {
    return this.bestanden.get(ip) ?? null;
  }
}

const rdap = (netnaam: string, organisatie: string, contactMails: string[] = []): RdapGegevens => ({ netnaam, organisatie, bereik: null, contactMails });

describe.skipIf(!hasDb)('poortscan met scanopdracht', () => {
  let p: TestPlatform;
  let ib: NepIpBron;
  let anna: Awaited<ReturnType<typeof loginAs>>;
  let bert: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  const oudeVlag = process.env.QBICLE_POORTSCAN;

  const invoer = (adressen: string): ScanopdrachtInvoer => ({
    naam: 'Kantoor',
    adressen,
    frequentie: 'maandelijks',
    profiel: 'basis',
    vanaf: new Date().toISOString().slice(0, 10),
    tot: new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10),
    uurVan: 0,
    uurTot: 0,
  });

  beforeAll(async () => {
    p = await createTestPlatform();
    ib = new NepIpBron();
    p.ipbron = ib;
    process.env.QBICLE_POORTSCAN = 'aan';
    anna = await loginAs(p, 'anna@bakkerij.nl');
    bert = await loginAs(p, 'bert@bakkerij.nl');
    org = (await createOrganization(p, anna, { name: 'Bakkerij Jansen', kind: 'klant' })).id;
    await inviteMember(p, anna, org, { email: bert.email, role: 'beheerder' });
    await acceptInvitation(p, bert, extractToken(p.mailer.last(bert.email)!.text, 'qbu_')!);
    const d = await addDomain(p, anna, org, { name: 'bakkerij.nl' });
    p.dns.set('_qbicle-verificatie.bakkerij.nl', [d.instructions.dns.value]);
    expect((await verifyDomainByDns(p, anna, org, d.id)).verified).toBe(true);

    // 81.204.1.10: eigen bereik, PTR onder bakkerij.nl die terugwijst.
    ib.rdaps.set('81.204.1.10', rdap('BAKKERIJ-NET', 'Bakkerij Jansen B.V.', ['abuse@isp-voorbeeld.nl']));
    ib.ptrs.set('81.204.1.10', ['server.bakkerij.nl']);
    ib.namen.set('server.bakkerij.nl', ['81.204.1.10']);
    // 104.16.1.1: Cloudflare.
    ib.rdaps.set('104.16.1.1', rdap('CLOUDFLARENET', 'Cloudflare, Inc.'));
    // 37.97.1.1: TransIP (hosting).
    ib.rdaps.set('37.97.1.1', rdap('TRANSIP-NET', 'TransIP B.V.'));
    // 77.1.1.1: KPN-aansluiting.
    ib.rdaps.set('77.1.1.1', rdap('KPN-ZAKELIJK', 'KPN B.V.'));
    // 5.5.5.5: onbekend, met RIPE-contact.
    ib.rdaps.set('5.5.5.5', rdap('SOMENET', 'Some Network Ltd', ['noc@somenet.example']));
  });
  afterAll(async () => {
    process.env.QBICLE_POORTSCAN = oudeVlag;
    await p.close();
  });
  beforeEach(() => {
    process.env.QBICLE_POORTSCAN = 'aan';
  });
  afterEach(() => {
    process.env.QBICLE_POORTSCAN = 'aan';
  });

  it('vlag uit: alles geweigerd', async () => {
    process.env.QBICLE_POORTSCAN = '';
    await expect(maakScanopdracht(p, anna, org, invoer('81.204.1.10'))).rejects.toThrow(/nog niet beschikbaar/);
  });

  it('deelt adressen in, sluit CDN en provider uit, en vindt automatisch bewijs via PTR', async () => {
    const o = await maakScanopdracht(p, anna, org, invoer('81.204.1.10 104.16.1.1 37.97.1.1 77.1.1.1 5.5.5.5'));
    const per = Object.fromEntries(o.doelen.map((d) => [d.adres, d]));
    expect(per['81.204.1.10']).toMatchObject({ soort: 'eigen', regel: 'bewijs', bewijsMethode: 'ptr', klaar: true });
    expect(per['104.16.1.1']).toMatchObject({ soort: 'cdn', regel: 'uitsluiten', klaar: false });
    expect(per['77.1.1.1']).toMatchObject({ soort: 'provider', regel: 'uitsluiten' });
    expect(per['37.97.1.1']).toMatchObject({ soort: 'hosting', regel: 'bevestiging', klaar: false });
    expect(per['5.5.5.5']).toMatchObject({ soort: 'onbekend', klaar: false });
  });

  it('uitgesloten adres kan geen bewijs krijgen; hosting pas na bevestiging en webbestand', async () => {
    const o = await maakScanopdracht(p, anna, org, invoer('104.16.1.1 37.97.1.1'));
    const cdn = o.doelen.find((d) => d.adres === '104.16.1.1')!;
    const host = o.doelen.find((d) => d.adres === '37.97.1.1')!;
    expect((await controleerBewijs(p, anna, org, o.id, cdn.id, { methode: 'webbestand' })).ok).toBe(false);

    ib.bestanden.set('37.97.1.1', `${host.webbestand.inhoud}\n`);
    expect(await controleerBewijs(p, anna, org, o.id, host.id, { methode: 'webbestand' })).toEqual({ ok: true, methode: 'webbestand' });
    // Nog niet klaar zonder bevestiging eigen server.
    let d = await getScanopdracht(p, anna.userId, org, o.id);
    expect(d.doelen.find((x) => x.id === host.id)!.klaar).toBe(false);
    expect(d.nietKlaar).toMatch(/Nog geen enkel adres/);
    await bevestigEigenServer(p, anna, org, o.id, host.id, true);
    d = await getScanopdracht(p, anna.userId, org, o.id);
    expect(d.doelen.find((x) => x.id === host.id)!.klaar).toBe(true);
    expect(d.nietKlaar).toBeNull();
  });

  it('RIPE-contact bevestigt per mail; alleen adressen uit RIPE', async () => {
    const o = await maakScanopdracht(p, anna, org, invoer('5.5.5.5'));
    const d = o.doelen[0]!;
    expect((await controleerBewijs(p, anna, org, o.id, d.id, { methode: 'ripe-mail', mailNaar: 'hacker@evil.example' })).ok).toBe(false);
    expect(await controleerBewijs(p, anna, org, o.id, d.id, { methode: 'ripe-mail', mailNaar: 'noc@somenet.example' })).toEqual({ ok: 'mail', naar: 'noc@somenet.example' });
    const token = extractToken(p.mailer.last('noc@somenet.example')!.text, 'qbp_')!;
    expect(await bevestigScanadres(p, token, { userId: null })).toEqual({ adres: '5.5.5.5', organisatie: 'Bakkerij Jansen' });
    await expect(bevestigScanadres(p, token, { userId: null })).rejects.toThrow(/niet \(meer\) geldig/);
    expect((await getScanopdracht(p, anna.userId, org, o.id)).doelen[0]).toMatchObject({ klaar: true, bewijsMethode: 'ripe-mail' });
  });

  it('alleen een eigenaar tekent, met alle verklaringen; daarna gepland, gescand en gelogd', async () => {
    const o = await maakScanopdracht(p, anna, org, invoer('81.204.1.10 104.16.1.1'));
    const teken = { naam: 'Anna Jansen', functie: 'Directeur', bevoegd: true, impactGelezen: true, akkoord: true };
    await expect(tekenScanopdracht(p, bert, org, o.id, teken)).rejects.toThrow(/Alleen een eigenaar/);
    await expect(tekenScanopdracht(p, anna, org, o.id, { ...teken, impactGelezen: false })).rejects.toThrow(/drie/);
    const getekend = await tekenScanopdracht(p, anna, org, o.id, teken);
    expect(getekend.status).toBe('actief');
    expect(getekend.tekst).toContain('81.204.1.10');
    expect(getekend.tekst).toMatch(/Niet in deze opdracht.*104\.16\.1\.1/);
    expect(p.mailer.last(anna.email)!.subject).toMatch(/Scanopdracht getekend/);
    await expect(tekenScanopdracht(p, anna, org, o.id, teken)).rejects.toThrow(/al getekend/);

    const gezien: string[] = [];
    const verbind: Verbind = async (adres, poort) => {
      gezien.push(adres);
      return poort === 3389 ? { uitkomst: 'open', ms: 3 } : { uitkomst: 'dicht', ms: 1 };
    };
    // Andere geplande runs (eerdere tests) eerst wegwerken.
    let r;
    do r = await voerVolgendePoortscanUit({ pool: p.pool, ipbron: ib, verbind, slaap: async () => {} });
    while (r.status !== 'geen' && !('runId' in r && (await p.pool.query(`SELECT 1 FROM poortscan_run WHERE id = $1 AND opdracht_id = $2`, [r.runId, o.id])).rowCount));
    expect(r.status).toBe('klaar');
    expect(new Set(gezien)).toEqual(new Set(['81.204.1.10'])); // nooit de CDN
    const detail = await getScanopdracht(p, anna.userId, org, o.id);
    expect(detail.runs[0]!.bevindingen[0]).toMatchObject({ poort: 3389, urgentie: 'crit' });
    // Bewaking: RDP open bij de eerste scan moet direct dicht, dus een signaal op het IP-asset.
    const sig = await p.pool.query(
      `SELECT s.feit, s.ernst, a.type, a.value FROM bewaking_signaal s JOIN asset a ON a.id = s.asset_id WHERE s.organization_id = $1 AND s.feit LIKE 'poort.%'`,
      [org],
    );
    expect(sig.rows).toEqual([{ feit: 'poort.3389', ernst: 'crit', type: 'ip-adres', value: '81.204.1.10' }]);
    const log = await p.pool.query(`SELECT count(*)::int AS n FROM poortscan_log WHERE run_id = $1`, [detail.runs[0]!.id]);
    expect(log.rows[0].n).toBe(detail.runs[0]!.pogingen);
    // Logboek is alleen aan te vullen.
    await expect(p.pool.query(`UPDATE poortscan_log SET poort = 1 WHERE run_id = $1`, [detail.runs[0]!.id])).rejects.toThrow(/niet gewijzigd/);
    await expect(p.pool.query(`DELETE FROM poortscan_log WHERE run_id = $1`, [detail.runs[0]!.id])).rejects.toThrow(/niet los verwijderd/);

    // Volgende maand gepland.
    expect(await planPoortscans(p.pool)).toBeGreaterThanOrEqual(1);
    const audit = await listAudit(p.pool, org);
    expect(audit.map((a) => a.action)).toContain('poortscan.opdracht_getekend');
  });

  it('PTR weg: bewijs vervalt bij de volgende run en het adres wordt overgeslagen', async () => {
    const o = await maakScanopdracht(p, anna, org, invoer('81.204.1.10'));
    await tekenScanopdracht(p, anna, org, o.id, { naam: 'Anna Jansen', functie: 'Directeur', bevoegd: true, impactGelezen: true, akkoord: true });
    await p.pool.query(`UPDATE poortscan_run SET status = 'overgeslagen' WHERE status = 'gepland' AND opdracht_id <> $1`, [o.id]);
    ib.ptrs.set('81.204.1.10', ['81-204-1-10.static.isp.nl']);
    let n = 0;
    const r = await voerVolgendePoortscanUit({ pool: p.pool, ipbron: ib, verbind: async () => (n++, { uitkomst: 'dicht', ms: 1 }), slaap: async () => {} });
    expect(r.status).toBe('overgeslagen');
    expect(n).toBe(0);
    ib.ptrs.set('81.204.1.10', ['server.bakkerij.nl']);
  });

  it('een eerder ingedeeld adres in een gedeeld bereik (Cloudflare) wordt nooit gescand, ook met bewijs', async () => {
    const o = await maakScanopdracht(p, anna, org, invoer('81.204.1.10'));
    await tekenScanopdracht(p, anna, org, o.id, { naam: 'Anna Jansen', functie: 'Directeur', bevoegd: true, impactGelezen: true, akkoord: true });
    await p.pool.query(`UPDATE poortscan_run SET status = 'overgeslagen' WHERE status = 'gepland' AND opdracht_id <> $1`, [o.id]);
    // Zoals een rij van vóór de herkenning: Cloudflare-adres als gewoon doel met geldig bewijs.
    await p.pool.query(`UPDATE scandoel SET adres = '172.66.3.8', regel = 'bewijs', bewijs_methode = 'ptr', bewijs_at = now() WHERE opdracht_id = $1`, [o.id]);
    let n = 0;
    const r = await voerVolgendePoortscanUit({ pool: p.pool, ipbron: ib, verbind: async () => (n++, { uitkomst: 'dicht', ms: 1 }), slaap: async () => {} });
    expect(r.status).toBe('overgeslagen');
    expect(n).toBe(0);
    const t = await p.pool.query(`SELECT toetsing FROM poortscan_run WHERE opdracht_id = $1 AND status = 'overgeslagen' ORDER BY finished_at DESC LIMIT 1`, [o.id]);
    expect(JSON.stringify(t.rows[0].toetsing)).toMatch(/Cloudflare, een gedeelde dienst/);
  });

  it('domein bevestigd via een willekeurig eigen mailadres telt niet als basis voor IP-bewijs; via beheermailbox wel', async () => {
    const zwak = await addDomain(p, anna, org, { name: 'bakkerij-shop.nl' });
    await startEmailVerification(p, anna, org, zwak.id, 'stagiair@bakkerij-shop.nl');
    await confirmEmailVerification(p, extractToken(p.mailer.last('stagiair@bakkerij-shop.nl')!.text, 'qbd_')!, { userId: null });
    const sterk = await addDomain(p, anna, org, { name: 'bakkerij-zakelijk.nl' });
    await startEmailVerification(p, anna, org, sterk.id, 'postmaster@bakkerij-zakelijk.nl');
    await confirmEmailVerification(p, extractToken(p.mailer.last('postmaster@bakkerij-zakelijk.nl')!.text, 'qbd_')!, { userId: null });
    expect(await sterkBevestigdeDomeinen(p.pool, org)).toEqual(['bakkerij-zakelijk.nl', 'bakkerij.nl']);

    // PTR onder het zwak bevestigde domein geeft geen bewijs.
    ib.rdaps.set('81.204.1.20', rdap('X-NET', 'Iets B.V.'));
    ib.ptrs.set('81.204.1.20', ['server.bakkerij-shop.nl']);
    ib.namen.set('server.bakkerij-shop.nl', ['81.204.1.20']);
    const o = await maakScanopdracht(p, anna, org, invoer('81.204.1.20'));
    expect(o.doelen[0]).toMatchObject({ klaar: false, bewijsMethode: null });
  });

  it('vlag uit of ingetrokken: runner scant niet', async () => {
    const o = await maakScanopdracht(p, anna, org, invoer('81.204.1.10'));
    await tekenScanopdracht(p, anna, org, o.id, { naam: 'Anna Jansen', functie: 'Directeur', bevoegd: true, impactGelezen: true, akkoord: true });
    process.env.QBICLE_POORTSCAN = 'uit';
    expect((await voerVolgendePoortscanUit({ pool: p.pool, ipbron: ib, verbind: async () => ({ uitkomst: 'open', ms: 1 }), slaap: async () => {} })).status).toBe('wacht');
    process.env.QBICLE_POORTSCAN = 'aan';
    // Intrekken werkt altijd, ook met de vlag uit.
    process.env.QBICLE_POORTSCAN = 'uit';
    await trekScanopdrachtIn(p, bert, org, o.id);
    process.env.QBICLE_POORTSCAN = 'aan';
    const runs = await p.pool.query(`SELECT status FROM poortscan_run WHERE opdracht_id = $1`, [o.id]);
    expect(runs.rows.every((x) => x.status === 'overgeslagen')).toBe(true);
  });
});
