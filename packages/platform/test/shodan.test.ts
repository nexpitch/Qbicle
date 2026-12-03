import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDomain,
  bevestigShodanEigenAdres,
  controleerShodanBewijs,
  createOrganization,
  meldShodanLimiet,
  shodanGebruik,
  shodanOverzicht,
  shodanSuggesties,
  herControleerShodanBewijs,
  telShodanVerzoek,
  verifyDomainByDns,
  verwijderShodanAdres,
  voegShodanAdressenToe,
  type IpBron,
} from '../src/index.ts';
import { shodanRonde } from '../../worker/src/shodan.ts';
import type { RdapGegevens } from '@qbicle/poortscan';
import { geenGegevens, vanShodanHost, type ApiInfo, type ShodanBron, type Waarneming } from '@qbicle/shodan';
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

/** Shodan zonder netwerk: per adres een antwoord, en een lijst van wat gevraagd is. */
class NepShodan implements ShodanBron {
  antwoorden = new Map<string, Waarneming>();
  gevraagd: string[] = [];
  async host(ip: string) {
    this.gevraagd.push(ip);
    return this.antwoorden.get(ip) ?? geenGegevens('shodan');
  }
  async internetDb(ip: string) {
    return geenGegevens('internetdb');
  }
  async apiInfo(): Promise<ApiInfo> {
    return { plan: 'freelancer', queryCredits: 10000, scanCredits: 5120, monitoredIps: 0, limietQueryCredits: 10000, limietScanCredits: 5120, limietMonitoredIps: 5120 };
  }
}

const rdap = (netnaam: string, organisatie: string, contactMails: string[] = []): RdapGegevens => ({ netnaam, organisatie, bereik: null, contactMails });
const RDP = vanShodanHost({ ports: [3389, 443], data: [{ port: 3389, product: 'Remote Desktop Protocol' }, { port: 443, product: 'nginx', version: '1.24.0' }] });

describe.skipIf(!hasDb)('Shodan-koppeling', () => {
  let p: TestPlatform;
  let ib: NepIpBron;
  let anna: Awaited<ReturnType<typeof loginAs>>;
  let kees: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  let org2: string;
  const omgeving = { ...process.env };
  const env = () => ({ ...process.env, QBICLE_SHODAN: 'aan' });

  beforeAll(async () => {
    p = await createTestPlatform();
    ib = new NepIpBron();
    p.ipbron = ib;
    process.env.QBICLE_SHODAN = 'aan';
    anna = await loginAs(p, 'anna@bakkerij.nl');
    kees = await loginAs(p, 'kees@slagerij.nl');
    org = (await createOrganization(p, anna, { name: 'Bakkerij Jansen', kind: 'klant' })).id;
    org2 = (await createOrganization(p, kees, { name: 'Slagerij Kees', kind: 'klant' })).id;
    for (const [actor, o, naam] of [
      [anna, org, 'bakkerij.nl'],
      [kees, org2, 'slagerij.nl'],
    ] as const) {
      const d = await addDomain(p, actor, o, { name: naam });
      p.dns.set(`_qbicle-verificatie.${naam}`, [d.instructions.dns.value]);
      expect((await verifyDomainByDns(p, actor, o, d.id)).verified).toBe(true);
    }
    // www.bakkerij.nl wijst naar 81.204.1.10: dat telt als dns-bewijs.
    ib.namen.set('www.bakkerij.nl', ['81.204.1.10']);
    ib.namen.set('bakkerij.nl', ['81.204.1.10']);
    // 104.16.1.1: Cloudflare.
    ib.rdaps.set('104.16.1.1', rdap('CLOUDFLARENET', 'Cloudflare, Inc.'));
    // 37.97.1.1: TransIP; vpn.bakkerij.nl wijst ernaar.
    ib.rdaps.set('37.97.1.1', rdap('TRANSIP-NET', 'TransIP B.V.'));
    ib.namen.set('vpn.bakkerij.nl', ['37.97.1.1']);
    ib.rdaps.set('81.204.1.10', rdap('NOORDNET', 'Netwerkbedrijf Noord B.V.'));
    // 5.5.5.5: onbekend, geen bewijs.
    ib.rdaps.set('5.5.5.5', rdap('SOMENET', 'Some Network Ltd'));
  });
  afterAll(async () => {
    process.env = omgeving;
    await p.close();
  });
  beforeEach(() => {
    process.env.QBICLE_SHODAN = 'aan';
    delete process.env.QBICLE_SHODAN_IP_LIMIET;
    delete process.env.QBICLE_SHODAN_MAX_PER_ORG;
  });

  it('vlag uit: alles geweigerd', async () => {
    process.env.QBICLE_SHODAN = '';
    await expect(shodanOverzicht(p, anna.userId, org)).rejects.toThrow(/nog niet beschikbaar/);
    await expect(voegShodanAdressenToe(p, anna, org, { adressen: '81.204.1.10', bevestigd: true })).rejects.toThrow(/nog niet beschikbaar/);
  });

  it('zonder bevestiging of zonder sterk bevestigd domein: geweigerd', async () => {
    await expect(voegShodanAdressenToe(p, anna, org, { adressen: '81.204.1.10', bevestigd: false })).rejects.toThrow(/Bevestig dat/);
    const zonder = (await createOrganization(p, anna, { name: 'Zonder domein', kind: 'klant' })).id;
    await expect(voegShodanAdressenToe(p, anna, zonder, { adressen: '81.204.1.10', bevestigd: true })).rejects.toThrow(/Bevestig eerst een domein/);
  });

  it('stelt de adressen voor waar het domein naar wijst', async () => {
    expect(await shodanSuggesties(p, anna.userId, org)).toEqual(['81.204.1.10']);
  });

  it('stelt nooit gedeelde adressen voor, en ook geen adres waarvan we niet weten van wie het is', async () => {
    // Website achter Cloudflare (adres uit Eriks voorbeeld, geen RDAP nodig), op Wix, en een adres zonder RDAP-antwoord.
    ib.namen.set('bakkerij.nl', ['81.204.1.10', '172.66.3.8', '185.230.63.107', '9.9.9.200']);
    ib.rdaps.set('185.230.63.107', rdap('WIX-NET', 'Wix.com Ltd.'));
    try {
      expect(await shodanSuggesties(p, anna.userId, org)).toEqual(['81.204.1.10']);
    } finally {
      ib.namen.set('bakkerij.nl', ['81.204.1.10']);
    }
  });

  it('zonder RDAP-antwoord telt "domein wijst hierheen" niet als bewijs, Cloudflare blijft uitgesloten', async () => {
    const o3 = (await createOrganization(p, anna, { name: 'Bakkerij Twee', kind: 'klant' })).id;
    const d = await addDomain(p, anna, o3, { name: 'bakkerij2.nl' });
    p.dns.set(`_qbicle-verificatie.bakkerij2.nl`, [d.instructions.dns.value]);
    expect((await verifyDomainByDns(p, anna, o3, d.id)).verified).toBe(true);
    ib.namen.set('bakkerij2.nl', ['172.66.3.8', '9.9.9.201']);
    const r = await voegShodanAdressenToe(p, anna, o3, { adressen: '172.66.3.8 9.9.9.201', bevestigd: true });
    expect(r).toEqual({ toegevoegd: 2, actief: 0, uitgesloten: 1 });
    const per = Object.fromEntries((await shodanOverzicht(p, anna.userId, o3)).adressen.map((a) => [a.adres, a]));
    expect(per['172.66.3.8']).toMatchObject({ soort: 'cdn', regel: 'uitsluiten', actief: false });
    expect(per['9.9.9.201']).toMatchObject({ soort: 'onbekend', actief: false, bewijsNodig: true });
    // Achteraf blijkt het Wix: dns telt dan nooit.
    ib.rdaps.set('9.9.9.201', rdap('WIX-NET', 'Wix.com Ltd.'));
    expect(await controleerShodanBewijs(p, anna, o3, per['9.9.9.201']!.id, 'dns')).toMatchObject({ ok: false, melding: expect.stringMatching(/gedeelde dienst/) });
    // Dat is meteen vastgelegd: uitgesloten.
    expect((await shodanOverzicht(p, anna.userId, o3)).adressen.find((a) => a.adres === '9.9.9.201')).toMatchObject({ soort: 'cdn', regel: 'uitsluiten' });
    // Ook het webbestand telt dan niet.
    ib.bestanden.set('9.9.9.201', 'qbicle');
    expect(await controleerShodanBewijs(p, anna, o3, per['9.9.9.201']!.id, 'webbestand')).toMatchObject({ ok: false, melding: expect.stringMatching(/niet mee/) });
    ib.bestanden.delete('9.9.9.201');

    // Een rij van vóór de herkenning: Cloudflare-adres als 'onbekend' met dns-bewijs. De verversing sluit het uit.
    await p.pool.query(`UPDATE shodan_adres SET soort = 'onbekend', partij = NULL, regel = 'bewijs', bewijs_methode = 'dns', bewijs_at = now() WHERE id = $1`, [per['172.66.3.8']!.id]);
    const rij = { id: per['172.66.3.8']!.id, organizationId: o3, adres: '172.66.3.8', bewijsMethode: 'dns', bewijsDetail: { naam: 'bakkerij2.nl' } } as unknown as Parameters<typeof herControleerShodanBewijs>[2];
    expect(await herControleerShodanBewijs(p.pool, ib, rij)).toBe(false);
    expect((await shodanOverzicht(p, anna.userId, o3)).adressen.find((a) => a.adres === '172.66.3.8')).toMatchObject({ soort: 'cdn', regel: 'uitsluiten', actief: false });

    // Een oude rij 'onbekend' met alleen dns-bewijs: bij de verversing is nu ook "vast adres, alleen van ons" nodig.
    await p.pool.query(`UPDATE shodan_adres SET soort = 'onbekend', regel = 'bewijs', bewijs_methode = 'dns', bewijs_at = now(), eigen_adres_bevestigd = false WHERE id = $1`, [per['9.9.9.201']!.id]);
    const oud = { id: per['9.9.9.201']!.id, organizationId: o3, adres: '9.9.9.201', soort: 'onbekend', regel: 'bewijs', bewijsMethode: 'dns', bewijsDetail: { naam: 'bakkerij2.nl' } } as unknown as Parameters<typeof herControleerShodanBewijs>[2];
    expect(await herControleerShodanBewijs(p.pool, ib, oud)).toBe(false);
    expect((await shodanOverzicht(p, anna.userId, o3)).adressen.find((a) => a.adres === '9.9.9.201')).toMatchObject({ regel: 'bevestiging', actief: false });

    // Een oude Wix-rij van vóór de nieuwe herkenning (als hosting, met bevestiging en dns-bewijs): meteen niet actief,
    // en de verversing sluit hem uit op basis van de bewaarde RDAP-gegevens.
    await p.pool.query(
      `UPDATE shodan_adres SET soort = 'hosting', partij = NULL, regel = 'bevestiging', eigen_adres_bevestigd = true, bewijs_methode = 'dns', bewijs_at = now(),
              bron = $2 WHERE id = $1`,
      [per['9.9.9.201']!.id, JSON.stringify({ rdap: rdap('WIX-NET', 'Wix.com Ltd.'), ptr: [] })],
    );
    expect((await shodanOverzicht(p, anna.userId, o3)).adressen.find((a) => a.adres === '9.9.9.201')!.actief).toBe(false);
    const wix = { id: per['9.9.9.201']!.id, organizationId: o3, adres: '9.9.9.201', soort: 'hosting', regel: 'bevestiging', bewijsMethode: 'dns', bewijsDetail: { naam: 'bakkerij2.nl' } } as unknown as Parameters<typeof herControleerShodanBewijs>[2];
    expect(await herControleerShodanBewijs(p.pool, ib, wix)).toBe(false);
    expect((await shodanOverzicht(p, anna.userId, o3)).adressen.find((a) => a.adres === '9.9.9.201')).toMatchObject({ soort: 'cdn', regel: 'uitsluiten' });

    // Opruimen: deze adressen tellen anders mee in de limiettest verderop.
    for (const a of Object.values(per)) await verwijderShodanAdres(p, anna, o3, a.id);
    ib.rdaps.delete('9.9.9.201');
  });

  it('deelt in: dns-bewijs automatisch, CDN uitgesloten, hosting wacht op bevestiging, onbekend wacht op bewijs', async () => {
    const r = await voegShodanAdressenToe(p, anna, org, { adressen: '81.204.1.10 104.16.1.1 37.97.1.1 5.5.5.5', bevestigd: true });
    expect(r).toEqual({ toegevoegd: 4, actief: 0, uitgesloten: 1 });
    const eerst = (await shodanOverzicht(p, anna.userId, org)).adressen.find((a) => a.adres === '81.204.1.10')!;
    expect(eerst).toMatchObject({ regel: 'bevestiging', bewijsMethode: 'dns', actief: false });
    expect(eerst.wachtOp).toMatch(/vast adres/);
    // Onbekende partij + dns-bewijs: ook "vast adres, alleen van ons" nodig (Erik 3-12-2026).
    await bevestigShodanEigenAdres(p, anna, org, (await shodanOverzicht(p, anna.userId, org)).adressen.find((a) => a.adres === '81.204.1.10')!.id, true);
    const o = await shodanOverzicht(p, anna.userId, org);
    const per = Object.fromEntries(o.adressen.map((a) => [a.adres, a]));
    expect(per['81.204.1.10']).toMatchObject({ soort: 'onbekend', bewijsMethode: 'dns', actief: true });
    expect(per['104.16.1.1']).toMatchObject({ regel: 'uitsluiten', actief: false });
    expect(per['37.97.1.1']).toMatchObject({ regel: 'bevestiging', bewijsMethode: 'dns', actief: false });
    expect(per['37.97.1.1']!.wachtOp).toMatch(/vast adres/);
    expect(per['5.5.5.5']).toMatchObject({ actief: false, bewijsNodig: true });
    expect(o.samenvatting).toMatchObject({ getal: null, soort: 'unk' });

    await bevestigShodanEigenAdres(p, anna, org, per['37.97.1.1']!.id, true);
    expect((await shodanOverzicht(p, anna.userId, org)).adressen.find((a) => a.adres === '37.97.1.1')!.actief).toBe(true);
  });

  it('bewijs achteraf: dns zodra de naam er is, webbestand met de juiste code', async () => {
    const id = (await shodanOverzicht(p, anna.userId, org)).adressen.find((a) => a.adres === '5.5.5.5')!.id;
    expect(await controleerShodanBewijs(p, anna, org, id, 'dns')).toMatchObject({ ok: false });
    const code = (await shodanOverzicht(p, anna.userId, org)).adressen.find((a) => a.id === id)!.webbestand.inhoud;
    ib.bestanden.set('5.5.5.5', 'iets anders');
    expect(await controleerShodanBewijs(p, anna, org, id, 'webbestand')).toMatchObject({ ok: false });
    ib.bestanden.set('5.5.5.5', code);
    expect(await controleerShodanBewijs(p, anna, org, id, 'webbestand')).toEqual({ ok: true, methode: 'webbestand' });
  });

  it('een andere organisatie ziet of wijzigt niets van deze adressen', async () => {
    const id = (await shodanOverzicht(p, anna.userId, org)).adressen[0]!.id;
    await expect(shodanOverzicht(p, kees.userId, org)).rejects.toThrow();
    await expect(controleerShodanBewijs(p, kees, org2, id, 'dns')).rejects.toThrow(/niet gevonden|bestaat niet|Dit adres/);
    await expect(verwijderShodanAdres(p, kees, org2, id)).rejects.toThrow();
    expect((await shodanOverzicht(p, kees.userId, org2)).adressen).toEqual([]);
  });

  it('ronde: haalt op, bewaart, ziet verschil, en vraagt hetzelfde IP maar één keer', async () => {
    // Slagerij heeft hetzelfde adres (gedeeld kantoorpand), via mail.slagerij.nl.
    ib.namen.set('mail.slagerij.nl', ['81.204.1.10']);
    await voegShodanAdressenToe(p, kees, org2, { adressen: '81.204.1.10', bevestigd: true });
    // Onbekende partij + dns-bewijs: ook "vast adres, alleen van ons" nodig (Erik 3-12-2026).
    await bevestigShodanEigenAdres(p, kees, org2, (await shodanOverzicht(p, kees.userId, org2)).adressen.find((a) => a.adres === '81.204.1.10')!.id, true);

    const shodan = new NepShodan();
    shodan.antwoorden.set('81.204.1.10', RDP);
    let nu = new Date();
    const r1 = await shodanRonde({ pool: p.pool, mailer: p.mailer, shodan, ipbron: ib, nu: () => nu, env: env() });
    expect(r1.status).toBe('klaar');
    expect(shodan.gevraagd.filter((x) => x === '81.204.1.10')).toHaveLength(1);
    expect(shodan.gevraagd).not.toContain('104.16.1.1');

    const o = await shodanOverzicht(p, anna.userId, org);
    expect(o.samenvatting).toMatchObject({ soort: 'crit', getal: 1 });
    expect(o.adressen.find((a) => a.adres === '81.204.1.10')!.waarneming!.diensten[0]!.poort).toBe(3389);

    // Nog niet aan de beurt: niets gevraagd.
    shodan.gevraagd = [];
    await shodanRonde({ pool: p.pool, mailer: p.mailer, shodan, ipbron: ib, nu: () => nu, env: env() });
    expect(shodan.gevraagd).toEqual([]);

    // Een week later, zelfde beeld: geen nieuwe regel.
    nu = new Date(nu.getTime() + 8 * 86_400_000);
    await shodanRonde({ pool: p.pool, mailer: p.mailer, shodan, ipbron: ib, nu: () => nu, env: env() });
    const n = await p.pool.query(`SELECT count(*)::int AS n FROM shodan_waarneming w JOIN shodan_adres a ON a.id = w.adres_id WHERE a.organization_id = $1 AND host(a.adres) = '81.204.1.10'`, [org]);
    expect(n.rows[0].n).toBe(1);

    // Daarna gaat RDP dicht en komt VNC erbij.
    shodan.antwoorden.set('81.204.1.10', vanShodanHost({ ports: [443, 5900], data: [{ port: 443, product: 'nginx', version: '1.24.0' }, { port: 5900, product: 'VNC' }] }));
    nu = new Date(nu.getTime() + 8 * 86_400_000);
    await shodanRonde({ pool: p.pool, mailer: p.mailer, shodan, ipbron: ib, nu: () => nu, env: env() });
    const a = (await shodanOverzicht(p, anna.userId, org)).adressen.find((x) => x.adres === '81.204.1.10')!;
    expect(a.historie).toHaveLength(2);
    expect(a.historie[0]!.zin).toMatch(/1 nieuw \(5900\).*niet meer gezien \(3389\)/);

    // Elk verzoek telt mee (de teller loopt via de client; hier tellen we met de hand).
    await telShodanVerzoek(p.pool, 'host', true);
    await telShodanVerzoek(p.pool, 'host', false);
    const g = await shodanGebruik(p.pool);
    expect(g.verzoekenVandaag).toBe(2);
    expect(g.foutenMaand).toBe(1);
    expect(g.api?.gegevens).toMatchObject({ plan: 'freelancer' });
  });

  it('wijst de naam niet meer naar het adres, dan vervalt het bewijs en halen we niets op', async () => {
    ib.namen.set('www.bakkerij.nl', ['81.204.9.9']);
    ib.namen.set('bakkerij.nl', ['81.204.9.9']);
    await p.pool.query(`UPDATE shodan_adres SET volgende_op = now() - interval '1 minute' WHERE organization_id = $1`, [org]);
    const shodan = new NepShodan();
    const r = await shodanRonde({ pool: p.pool, mailer: p.mailer, shodan, ipbron: ib, env: env() });
    expect(r.overgeslagen).toBeGreaterThanOrEqual(1);
    const a = (await shodanOverzicht(p, anna.userId, org)).adressen.find((x) => x.adres === '81.204.1.10')!;
    expect(a).toMatchObject({ actief: false, bewijsMethode: null });
    // De historie blijft bewaard voor de klant zelf.
    expect(a.waarneming).not.toBeNull();
    const log = await p.pool.query(`SELECT 1 FROM audit_log WHERE action = 'shodan.bewijs_vervallen' AND organization_id = $1`, [org]);
    expect(log.rowCount).toBeGreaterThan(0);
  });

  it('limiet over alle klanten samen: waarschuwing bij geel en rood, en vol is vol', async () => {
    const inGebruik = (await shodanGebruik(p.pool)).limiet.inGebruik;
    // Precies 75% van de limiet: geel.
    process.env.QBICLE_SHODAN_IP_LIMIET = String(Math.ceil(inGebruik / 0.75));
    process.env.QBICLE_SHODAN_MELDING_AAN = 'erik@qbicle.test';
    expect((await shodanGebruik(p.pool)).limiet.niveau).toBe('geel');
    expect(await meldShodanLimiet(p, process.env)).toBe('geel');
    expect(p.mailer.last('erik@qbicle.test')!.subject).toMatch(/Let op: Shodan-limiet \d+%/);
    // Niet elke dag opnieuw dezelfde mail.
    expect(await meldShodanLimiet(p, process.env)).toBeNull();

    // Vol: geen nieuwe adressen, voor geen enkele klant.
    process.env.QBICLE_SHODAN_IP_LIMIET = String(inGebruik);
    ib.namen.set('kantoor.slagerij.nl', ['81.204.2.2']);
    await expect(voegShodanAdressenToe(p, kees, org2, { adressen: '81.204.2.2', bevestigd: true })).rejects.toThrow(/geen nieuwe adressen/);
    expect((await shodanOverzicht(p, kees.userId, org2)).tijdelijkVol).toBe(true);
    expect(await meldShodanLimiet(p, process.env)).toBe('vol');
    // Klanten zien het totaal niet, alleen dat het tijdelijk vol is.
    expect(JSON.stringify(await shodanOverzicht(p, kees.userId, org2))).not.toMatch(/"limiet"|inGebruik/);
  });

  it('maximum per organisatie', async () => {
    process.env.QBICLE_SHODAN_MAX_PER_ORG = '1';
    await expect(voegShodanAdressenToe(p, kees, org2, { adressen: '81.204.2.3', bevestigd: true })).rejects.toThrow(/hooguit 1 adressen/);
  });

  it('verwijderen haalt ook de bewaarde waarnemingen weg', async () => {
    const a = (await shodanOverzicht(p, kees.userId, org2)).adressen[0]!;
    await verwijderShodanAdres(p, kees, org2, a.id);
    const r = await p.pool.query(`SELECT count(*)::int AS n FROM shodan_waarneming WHERE adres_id = $1`, [a.id]);
    expect(r.rows[0].n).toBe(0);
  });
});
