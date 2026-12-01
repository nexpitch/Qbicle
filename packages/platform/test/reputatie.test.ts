import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDomain,
  bewakingVoor,
  createOrganization,
  ipsUitSpf,
  isGroteMailpartij,
  leesSpamhausDomein,
  leesSpamhausIp,
  leesWebRisk,
  many,
  one,
  reputatieInstelling,
  spamhausDomeinVraag,
  spamhausIpVraag,
  verifyDomainByDns,
  webRiskUrl,
  zwarteLijstMailTekst,
} from '../src/index.ts';
import { runReputatie, type DnsAntwoord, type ReputatieDns } from '../../worker/src/reputatie.ts';
import { tijdNl } from '../../worker/src/bereikbaarheid.ts';
import type { WorkerContext } from '../../worker/src/worker.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

const SLEUTEL = 'testsleutel123';

describe('zwarte lijsten en Google: lezen van de antwoorden', () => {
  it('instelling: standaard uit, sleutels alleen als ze er geldig uitzien', () => {
    expect(reputatieInstelling({})).toMatchObject({ aan: false, spamhausSleutel: null, webRiskSleutel: null, lijstMinuten: 60, webRiskMinuten: 240 });
    const aan = reputatieInstelling({ QBICLE_REPUTATIE: 'aan', QBICLE_SPAMHAUS_DQS_KEY: SLEUTEL, QBICLE_WEBRISK_KEY: 'x y', QBICLE_REPUTATIE_LIJST_MINUTEN: '5' });
    expect(aan).toMatchObject({ aan: true, spamhausSleutel: SLEUTEL, webRiskSleutel: null, lijstMinuten: 60 });
  });

  it('Spamhaus: vraagnamen met sleutel, alleen publieke adressen', () => {
    expect(spamhausIpVraag('81.204.1.10', SLEUTEL)).toBe(`10.1.204.81.${SLEUTEL}.zen.dq.spamhaus.net`);
    expect(spamhausIpVraag('192.168.1.10', SLEUTEL)).toBeNull();
    expect(spamhausIpVraag('2001:db8::1', SLEUTEL)).toBeNull();
    expect(spamhausDomeinVraag('Bakkerij.NL.', SLEUTEL)).toBe(`bakkerij.nl.${SLEUTEL}.dbl.dq.spamhaus.net`);
  });

  it('Spamhaus ZEN: geen antwoord is schoon; een weigering of storing is nooit schoon', () => {
    expect(leesSpamhausIp('nxdomain')).toEqual({ stand: 'schoon', lijsten: [] });
    expect(leesSpamhausIp(['127.0.0.2'])).toMatchObject({ stand: 'gelijst', ernst: 'crit', lijsten: [expect.stringMatching(/SBL/)] });
    expect(leesSpamhausIp(['127.0.0.4', '127.0.0.10'])).toMatchObject({ stand: 'gelijst', ernst: 'crit' });
    expect(leesSpamhausIp(['127.0.0.10'])).toMatchObject({ stand: 'gelijst', ernst: 'warn', lijsten: [expect.stringMatching(/PBL/)] });
    // 127.255.255.254: vraag via publieke DNS; 127.255.255.250: sleutel ongeldig.
    expect(leesSpamhausIp(['127.255.255.254']).stand).toBe('niet_gecontroleerd');
    expect(leesSpamhausIp(['127.255.255.250']).stand).toBe('niet_gecontroleerd');
    expect(leesSpamhausIp('fout').stand).toBe('niet_gecontroleerd');
    expect(leesSpamhausIp(['1.2.3.4']).stand).toBe('niet_gecontroleerd');
  });

  it('Spamhaus DBL: phishing is gelijst, foutcode 127.0.1.255 niet gecontroleerd', () => {
    expect(leesSpamhausDomein(['127.0.1.4'])).toMatchObject({ stand: 'gelijst', lijsten: ['Spamhaus DBL (phishingdomein)'] });
    expect(leesSpamhausDomein(['127.0.1.255']).stand).toBe('niet_gecontroleerd');
    expect(leesSpamhausDomein('nxdomain').stand).toBe('schoon');
  });

  it('welke adressen: grote mailpartijen niet, vaste SPF-adressen wel, reeksen niet', () => {
    expect(isGroteMailpartij('bakkerij-nl.mail.protection.outlook.com')).toBe(true);
    expect(isGroteMailpartij('aspmx.l.google.com.')).toBe(true);
    expect(isGroteMailpartij('mail.bakkerij.nl')).toBe(false);
    expect(ipsUitSpf(['google-site-verification=x', 'v=spf1 ip4:81.204.1.20 ip4:81.204.2.0/24 ip4:10.0.0.1 +ip4:81.204.1.21/32 include:spf.protection.outlook.com -all'])).toEqual([
      '81.204.1.20',
      '81.204.1.21',
    ]);
    expect(ipsUitSpf(['iets anders'])).toEqual([]);
  });

  it('Google Web Risk: leeg antwoord is schoon, een fout nooit', () => {
    expect(webRiskUrl('https://www.bakkerij.nl', 'k')).toBe(
      'https://webrisk.googleapis.com/v1/uris:search?threatTypes=MALWARE&threatTypes=SOCIAL_ENGINEERING&threatTypes=UNWANTED_SOFTWARE&uri=https%3A%2F%2Fwww.bakkerij.nl&key=k',
    );
    expect(leesWebRisk(200, {})).toEqual({ stand: 'schoon', lijsten: [] });
    expect(leesWebRisk(200, { threat: { threatTypes: ['SOCIAL_ENGINEERING'], expireTime: '2026-12-02T00:00:00Z' } })).toMatchObject({
      stand: 'gelijst',
      lijsten: ['Google (misleiding of phishing)'],
    });
    expect(leesWebRisk(429, null).stand).toBe('niet_gecontroleerd');
    expect(leesWebRisk(200, { threat: {} }).stand).toBe('niet_gecontroleerd');
  });

  it('teksten in gewone taal, met wat je nu doet', () => {
    const t = zwarteLijstMailTekst('bakkerij.nl', [{ ip: '81.204.1.20', uitkomst: leesSpamhausIp(['127.0.0.3']) }]);
    expect(t.titel).toBe('Jullie mailserver staat op een spamlijst, mail van bakkerij.nl komt mogelijk niet aan');
    expect(t.watNu).toMatch(/IT-partner/);
    expect(tijdNl(new Date('2026-12-01T08:12:00Z'), new Date('2026-12-01T10:00:00Z'))).toBe('09:12');
    expect(tijdNl(new Date('2026-11-30T08:12:00Z'), new Date('2026-12-01T10:00:00Z'))).toBe('30 november 09:12');
  });
});

/** Nep-DNS: per naam een antwoord, standaard "bestaat niet". */
class NepDns implements ReputatieDns {
  a_: Record<string, DnsAntwoord> = {};
  mx_: Record<string, DnsAntwoord> = {};
  txt_: Record<string, DnsAntwoord> = {};
  vragen: string[] = [];
  async a(n: string) {
    this.vragen.push(n);
    return this.a_[n] ?? 'nxdomain';
  }
  async mx(d: string) {
    return this.mx_[d] ?? 'nxdomain';
  }
  async txt(d: string) {
    return this.txt_[d] ?? 'nxdomain';
  }
}

describe.skipIf(!hasDb)('website en mail bereikbaar: zwarte lijsten, Google en mailservers', () => {
  let p: TestPlatform;
  let org: string;
  let domainId: string;
  let dns: NepDns;
  let webrisk: { status: number; body: unknown; vragen: number };
  const t0 = Date.parse('2026-12-01T08:00:00Z');
  const om = (min: number) => new Date(t0 + min * 60_000);
  const env = (extra: Record<string, string> = {}) => ({ QBICLE_REPUTATIE: 'aan', QBICLE_SPAMHAUS_DQS_KEY: SLEUTEL, QBICLE_WEBRISK_KEY: 'webrisksleutel', ...extra });
  const f = (async () => {
    webrisk.vragen++;
    return new Response(JSON.stringify(webrisk.body), { status: webrisk.status });
  }) as unknown as typeof fetch;
  const gemaild: string[] = [];
  const ctx = () => ({ pool: p.pool, mailer: { send: async (m: { subject: string }) => void gemaild.push(m.subject) } }) as unknown as WorkerContext;
  const ronde = (min: number, extra: Record<string, string> = {}) => runReputatie(ctx(), { dns, fetch: f, now: om(min), env: env(extra) });
  const signalen = () => many<{ feit: string; ernst: string; status: string; titel: string }>(p.pool, `SELECT feit, ernst, status, titel FROM bewaking_signaal ORDER BY feit, created_at`);

  beforeAll(async () => {
    p = await createTestPlatform();
    const anna = await loginAs(p, 'anna@bakkerij.nl');
    org = (await createOrganization(p, anna, { name: 'Bakkerij Jansen', kind: 'klant' })).id;
    const d = await addDomain(p, anna, org, { name: 'bakkerij.nl' });
    domainId = d.id;
    p.dns.set('_qbicle-verificatie.bakkerij.nl', [d.instructions.dns.value]);
    expect((await verifyDomainByDns(p, anna, org, d.id)).verified).toBe(true);
    await p.pool.query(
      `INSERT INTO subscription (organization_id, plan, billing_interval, monthly_price_cents, status) VALUES ($1, 'mkb', 'jaar', 4900, 'actief')`,
      [org],
    );
  });
  afterAll(async () => {
    await p.close();
  });
  beforeEach(async () => {
    await p.pool.query('TRUNCATE bewaking_signaal, reputatie_stand, reputatie_ronde');
    await p.pool.query(`DELETE FROM asset WHERE organization_id = $1`, [org]);
    gemaild.length = 0;
    dns = new NepDns();
    dns.mx_['bakkerij.nl'] = ['mail.bakkerij.nl', 'bakkerij-nl.mail.protection.outlook.com'];
    dns.a_['mail.bakkerij.nl'] = ['81.204.1.20'];
    dns.a_['bakkerij-nl.mail.protection.outlook.com'] = ['52.101.68.1'];
    dns.txt_['bakkerij.nl'] = ['v=spf1 ip4:81.204.1.21 include:spf.protection.outlook.com -all'];
    webrisk = { status: 200, body: {}, vragen: 0 };
  });
  const metAssets = async () => {
    await p.pool.query(
      `INSERT INTO asset (organization_id, domain_id, type, value, source, visibility) VALUES
         ($1, $2, 'domein', 'bakkerij.nl', 'opgegeven', 'primair'),
         ($1, $2, 'website', 'https://www.bakkerij.nl', 'dns', 'primair')`,
      [org, domainId],
    );
  };

  it('uit zonder vlag; zonder eerste scan (geen domein-asset) nog niets', async () => {
    expect(await runReputatie(ctx(), { dns, fetch: f, now: om(0), env: {} })).toMatchObject({ uit: true });
    expect(await ronde(0)).toMatchObject({ domeinen: 0 });
    expect(dns.vragen).toEqual([]);
  });

  it('alles schoon: geen melding, alleen eigen adressen gevraagd, Google één keer per website', async () => {
    await metAssets();
    expect(await ronde(0)).toMatchObject({ domeinen: 1, vragen: { spamhaus: 3, webrisk: 1 }, gelijst: 0, gemeld: 0 });
    expect(dns.vragen).toContain(`20.1.204.81.${SLEUTEL}.zen.dq.spamhaus.net`);
    expect(dns.vragen).toContain(`21.1.204.81.${SLEUTEL}.zen.dq.spamhaus.net`);
    expect(dns.vragen.some((v) => v.startsWith('1.68.101.52.'))).toBe(false); // Microsoft: niet onze zaak
    expect(await signalen()).toEqual([]);
    expect(gemaild).toEqual([]);
    // Nog niet aan de beurt: geen nieuwe vragen.
    expect(await ronde(30)).toMatchObject({ domeinen: 0 });
    // Na een uur de lijsten wel, Google pas na vier uur.
    expect(await ronde(61)).toMatchObject({ domeinen: 1, vragen: { spamhaus: 3, webrisk: 0 } });
    const b = await bewakingVoor(p.pool, org, { ritme: 'snel', reputatie: reputatieInstelling(env()) });
    expect(b.agents.find((a) => a.key === 'reputatie')).toMatchObject({ status: 'actief', open: 0, ritme: 'Elk uur, Google elke 4 uur', controles: 5 });
  });

  it('mailserver op een spamlijst: één melding, blijft open, vanzelf opgelost als hij eraf is', async () => {
    await metAssets();
    dns.a_[`20.1.204.81.${SLEUTEL}.zen.dq.spamhaus.net`] = ['127.0.0.3'];
    expect(await ronde(0)).toMatchObject({ gelijst: 1, gemeld: 1 });
    expect(await signalen()).toEqual([
      { feit: 'mail.zwartelijst', ernst: 'crit', status: 'nieuw', titel: 'Jullie mailserver staat op een spamlijst, mail van bakkerij.nl komt mogelijk niet aan' },
    ]);
    expect(gemaild).toEqual(['Belangrijk: Jullie mailserver staat op een spamlijst, mail van bakkerij.nl komt mogelijk niet aan']);
    expect(await ronde(61)).toMatchObject({ gelijst: 1, gemeld: 0 }); // geen tweede mail

    // Spamhaus weigert de vraag: geen "opgelost", het signaal blijft staan.
    dns.a_[`20.1.204.81.${SLEUTEL}.zen.dq.spamhaus.net`] = ['127.255.255.254'];
    expect(await ronde(122)).toMatchObject({ hersteld: 0 });
    expect((await signalen())[0]!.status).toBe('nieuw');

    delete dns.a_[`20.1.204.81.${SLEUTEL}.zen.dq.spamhaus.net`];
    expect(await ronde(183)).toMatchObject({ hersteld: 1 });
    expect((await signalen())[0]!.status).toBe('vanzelf_hersteld');
  });

  it('"Dit klopt" bij een PBL-melding: niet opnieuw openen zolang het hetzelfde is', async () => {
    await metAssets();
    dns.a_[`21.1.204.81.${SLEUTEL}.zen.dq.spamhaus.net`] = ['127.0.0.10'];
    expect(await ronde(0)).toMatchObject({ gemeld: 1 });
    expect((await signalen())[0]).toMatchObject({ ernst: 'warn' });
    await p.pool.query(`UPDATE bewaking_signaal SET status = 'verwacht', afgehandeld_at = now()`);
    expect(await ronde(61)).toMatchObject({ gelijst: 1, gemeld: 0 });
    expect((await signalen()).length).toBe(1);
  });

  it('Google waarschuwt en domein op DBL: twee meldingen in één mail', async () => {
    await metAssets();
    webrisk.body = { threat: { threatTypes: ['MALWARE'] } };
    dns.a_[`bakkerij.nl.${SLEUTEL}.dbl.dq.spamhaus.net`] = ['127.0.1.5'];
    expect(await ronde(0)).toMatchObject({ gemeld: 2 });
    expect((await signalen()).map((s) => s.titel)).toEqual(['bakkerij.nl staat op een lijst van verdachte domeinen', 'Google waarschuwt bezoekers voor www.bakkerij.nl']);
    expect(gemaild).toEqual(['Belangrijk: 2 problemen met je website of mail']);
    const b = await bewakingVoor(p.pool, org, { ritme: 'snel', reputatie: reputatieInstelling(env()) });
    expect(b.agents.find((a) => a.key === 'reputatie')).toMatchObject({ open: 2 });

    webrisk.body = {};
    expect(await ronde(241)).toMatchObject({ hersteld: 1 }); // Google weer schoon, DBL nog niet
  });

  it('mailserver niet te vinden: pas na twee keer op rij, en een DNS-storing telt niet', async () => {
    await metAssets();
    dns.mx_['bakkerij.nl'] = ['mail.oude-hoster.nl'];
    expect(await ronde(0, { QBICLE_SPAMHAUS_DQS_KEY: '' })).toMatchObject({ gemeld: 0 });
    dns.a_['mail.oude-hoster.nl'] = 'fout';
    expect(await ronde(61, { QBICLE_SPAMHAUS_DQS_KEY: '' })).toMatchObject({ gemeld: 0 });
    delete dns.a_['mail.oude-hoster.nl'];
    expect(await ronde(122, { QBICLE_SPAMHAUS_DQS_KEY: '' })).toMatchObject({ gemeld: 1 });
    expect((await signalen())[0]).toMatchObject({ feit: 'mail.onvindbaar', titel: 'Mail aan bakkerij.nl komt niet aan: de mailserver is niet te vinden' });
    dns.a_['mail.oude-hoster.nl'] = ['81.204.1.30'];
    expect(await ronde(183, { QBICLE_SPAMHAUS_DQS_KEY: '' })).toMatchObject({ hersteld: 1 });
  });

  it('zonder licentiesleutels: alleen de mailserver, en de tegel zegt eerlijk wat niet gecontroleerd is', async () => {
    await metAssets();
    const zonder = { QBICLE_SPAMHAUS_DQS_KEY: '', QBICLE_WEBRISK_KEY: '' };
    expect(await ronde(0, zonder)).toMatchObject({ domeinen: 1, vragen: { spamhaus: 0, webrisk: 0 } });
    expect(webrisk.vragen).toBe(0);
    const b = await bewakingVoor(p.pool, org, { ritme: 'snel', reputatie: reputatieInstelling(env(zonder)) });
    expect(b.agents.find((a) => a.key === 'reputatie')).toMatchObject({
      status: 'deels',
      nodig: { tekst: 'We controleren nu alleen of je mailserver te vinden is. Spamlijsten en waarschuwingen van Google: nog niet gecontroleerd.' },
    });
    const uit = await bewakingVoor(p.pool, org, { ritme: 'snel', reputatie: reputatieInstelling({}) });
    expect(uit.agents.find((a) => a.key === 'reputatie')).toMatchObject({ status: 'niet_actief' });
    expect((await one<{ n: number }>(p.pool, `SELECT count(*)::int AS n FROM reputatie_stand WHERE stand = 'schoon'`))!.n).toBe(1);
  });
});
