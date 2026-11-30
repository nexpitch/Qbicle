import { randomBytes } from 'node:crypto';
import type { LookupAddress } from 'node:dns';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMeldkanaal,
  adresHerkenning,
  afmeldenEmailKanaal,
  berichtVoor,
  bevestigEmailKanaal,
  controleerAdres,
  createOrganization,
  isPriveAdres,
  kluisUitSleutels,
  listMeldkanalen,
  MAX_PER_DAG,
  meldViaKanalen,
  one,
  onderteken,
  testMeldkanaal,
  veiligeLookup,
  wijzigMeldkanaal,
  type Poster,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

describe('webhook en e-mail: adressen controleren', () => {
  it('webhook: alleen https met een naam, geen interne adressen', () => {
    expect(controleerAdres('webhook', 'https://hooks.zapier.com/hooks/catch/1/abc/')).toBeNull();
    expect(controleerAdres('webhook', 'https://hook.eu1.make.com/abc')).toBeNull();
    expect(controleerAdres('webhook', 'http://hooks.zapier.com/x')).toContain('https');
    expect(controleerAdres('webhook', 'https://hooks.zapier.com:8443/x')).toContain('poort');
    expect(controleerAdres('webhook', 'https://user:pw@hooks.zapier.com/x')).toContain('inlognaam');
    expect(controleerAdres('webhook', 'https://169.254.169.254/latest/meta-data')).toContain('IP-adres');
    expect(controleerAdres('webhook', 'https://[::1]/x')).toContain('IP-adres');
    expect(controleerAdres('webhook', 'https://localhost/x')).toContain('internet');
    expect(controleerAdres('webhook', 'https://nas.local/x')).toContain('internet');
    expect(controleerAdres('webhook', 'https://intranet/x')).toContain('internet');
  });

  it('e-mail: een gewoon adres', () => {
    expect(controleerAdres('email', 'support@itpartner.nl')).toBeNull();
    expect(controleerAdres('email', 'geen-adres')).toContain('e-mailadres');
    expect(controleerAdres('email', 'a@b')).toContain('e-mailadres');
    expect(controleerAdres('email', 'a b@c.nl')).toContain('e-mailadres');
  });

  it('privé-adressen herkennen (v4 en v6)', () => {
    for (const ip of ['10.0.0.1', '127.0.0.1', '169.254.169.254', '172.16.5.4', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) {
      expect(isPriveAdres(ip), ip).toBe(true);
    }
    for (const ip of ['8.8.8.8', '52.1.2.3', '2a00:1450:4001::1']) expect(isPriveAdres(ip), ip).toBe(false);
  });

  it('DNS bij het verbinden weigert een naam die naar binnen wijst', async () => {
    const nep = (adressen: LookupAddress[]) => ((_h: string, _o: unknown, cb: (e: null, a: LookupAddress[]) => void) => cb(null, adressen)) as never;
    const vraag = (lookup: ReturnType<typeof veiligeLookup>, all: boolean) =>
      new Promise<{ err: NodeJS.ErrnoException | null; adres: unknown }>((resolve) => lookup('x.example', { all } as never, ((err: NodeJS.ErrnoException | null, adres: unknown) => resolve({ err, adres })) as never));
    const goed = await vraag(veiligeLookup(nep([{ address: '52.1.2.3', family: 4 }])), false);
    expect(goed).toEqual({ err: null, adres: '52.1.2.3' });
    const fout = await vraag(veiligeLookup(nep([{ address: '52.1.2.3', family: 4 }, { address: '10.0.0.5', family: 4 }])), true);
    expect(fout.err?.code).toBe('QBICLE_PRIVE_ADRES');
  });

  it('herkenning toont nooit het hele adres', () => {
    expect(adresHerkenning('email', 'support@itpartner.nl')).toBe('s…@itpartner.nl');
    expect(adresHerkenning('webhook', 'https://hooks.zapier.com/hooks/catch/1/geheim/')).toBe('hooks.zapier.com …eim/');
  });

  it('webhookbericht: vaste velden en een handtekening die je kunt narekenen', () => {
    const b = berichtVoor('webhook', { ernst: 'crit', titel: 'Lek', regels: ['a'], link: 'https://app.qbicle.test/x' }, { aard: 'test', tijd: new Date(0) });
    expect(b).toEqual({ versie: 1, bron: 'qbicle', aard: 'test', ernst: 'direct_nakijken', titel: 'Lek', regels: ['a'], link: 'https://app.qbicle.test/x', tijd: '1970-01-01T00:00:00.000Z' });
    expect(onderteken('geheim', 1700000000, '{}')).toBe(onderteken('geheim', 1700000000, '{}'));
    expect(onderteken('geheim', 1700000000, '{}')).not.toBe(onderteken('ander', 1700000000, '{}'));
    expect(onderteken('geheim', 1, '{}')).toMatch(/^sha256=[0-9a-f]{64}$/);
  });
});

describe.skipIf(!hasDb)('integraties: webhook, e-mail, testknop, pauze en spamregels', () => {
  let p: TestPlatform;
  let eigenaar: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  const posts: { url: string; headers: Record<string, string>; body: string }[] = [];
  let antwoord = 200;
  const nepPost: Poster = async (url, init) => {
    posts.push({ url, headers: init.headers, body: init.body });
    return { ok: antwoord < 300, status: antwoord };
  };
  const WEBHOOK = 'https://hooks.zapier.com/hooks/catch/123/geheimpad/';

  beforeAll(async () => {
    p = await createTestPlatform();
    p.kluis = kluisUitSleutels(`t1:${randomBytes(32).toString('base64')}`);
    eigenaar = await loginAs(p, 'eigenaar@integraties.nl');
    org = (await createOrganization(p, eigenaar, { name: 'Integraties BV', kind: 'klant' })).id;
  });
  afterAll(async () => p?.close());

  it('webhook staat uit zonder vlag', async () => {
    p.webhookAan = false;
    await expect(addMeldkanaal(p, eigenaar, org, { soort: 'webhook', adres: WEBHOOK }, { fetch: nepPost })).rejects.toThrow('binnenkort');
  });

  it('webhook: testbericht ondertekend, sleutel één keer zichtbaar, daarna alleen versleuteld', async () => {
    p.webhookAan = true;
    posts.length = 0;
    const k = await addMeldkanaal(p, eigenaar, org, { soort: 'webhook', adres: WEBHOOK, naam: 'Zapier' }, { fetch: nepPost });
    expect(k.tekensleutel).toMatch(/^qwh_/);
    expect(k).toMatchObject({ soort: 'webhook', drempel: 'crit', status: 'werkt', bevestigd: true });
    const post = posts.at(-1)!;
    expect(JSON.parse(post.body)).toMatchObject({ aard: 'test', bron: 'qbicle' });
    expect(post.headers['qbicle-handtekening']).toBe(onderteken(k.tekensleutel!, Number(post.headers['qbicle-tijd']), post.body));
    const row = await one<{ url_versleuteld: string; sleutel_versleuteld: string }>(p.pool, 'SELECT url_versleuteld, sleutel_versleuteld FROM meldkanaal WHERE id = $1', [k.id]);
    expect(row!.url_versleuteld).not.toContain('zapier');
    expect(row!.sleutel_versleuteld).not.toContain(k.tekensleutel!);
    const lijst = JSON.stringify(await listMeldkanalen(p, eigenaar.userId, org));
    expect(lijst).not.toContain('geheimpad');
    expect(lijst).not.toContain(k.tekensleutel!);
    // logboek en audit bevatten nooit het adres of de sleutel
    const audit = await one<{ t: string }>(p.pool, `SELECT string_agg(detail::text, ' ') AS t FROM audit_log WHERE organization_id = $1`, [org]);
    expect(audit!.t).not.toContain('geheimpad');
  });

  it('spamregels: dezelfde melding niet twee keer, en hooguit MAX_PER_DAG per dag', async () => {
    posts.length = 0;
    const m = { ernst: 'crit' as const, titel: 'Nieuw lek', regels: ['x'], link: 'https://app.qbicle.test/o/1' };
    expect(await meldViaKanalen(p.pool, p.kluis, org, m, { fetch: nepPost })).toMatchObject({ verstuurd: 1 });
    expect(await meldViaKanalen(p.pool, p.kluis, org, m, { fetch: nepPost })).toEqual({ verstuurd: 0, mislukt: 0, overgeslagen: 0 });
    for (let i = 1; i < MAX_PER_DAG; i++) await meldViaKanalen(p.pool, p.kluis, org, { ...m, titel: `Lek ${i}` }, { fetch: nepPost });
    expect(posts.length).toBe(MAX_PER_DAG);
    expect(await meldViaKanalen(p.pool, p.kluis, org, { ...m, titel: 'Eén te veel' }, { fetch: nepPost })).toMatchObject({ overgeslagen: 1 });
    expect(posts.length).toBe(MAX_PER_DAG);
    const [k] = (await listMeldkanalen(p, eigenaar.userId, org)).kanalen;
    expect(k!.berichten[0]).toMatchObject({ aard: 'overgeslagen', ok: false, titel: 'Eén te veel' });
    await p.pool.query('DELETE FROM meldkanaal_bericht');
  });

  it('pauzeren stopt meldingen; hervatten en testen zetten het weer aan', async () => {
    const [k] = (await listMeldkanalen(p, eigenaar.userId, org)).kanalen;
    await wijzigMeldkanaal(p, eigenaar, org, k!.id, { gepauzeerd: true });
    posts.length = 0;
    await meldViaKanalen(p.pool, p.kluis, org, { ernst: 'crit', titel: 'Tijdens pauze', regels: [], link: 'https://app.qbicle.test' }, { fetch: nepPost });
    expect(posts.length).toBe(0);
    expect((await wijzigMeldkanaal(p, eigenaar, org, k!.id, { gepauzeerd: false, drempel: 'warn' })).status).toBe('werkt');
    antwoord = 410;
    expect(await testMeldkanaal(p, eigenaar, org, k!.id, { fetch: nepPost })).toEqual({ ok: false, reden: 'HTTP 410' });
    expect((await listMeldkanalen(p, eigenaar.userId, org)).kanalen[0]!.status).toBe('fout');
    antwoord = 200;
    expect(await testMeldkanaal(p, eigenaar, org, k!.id, { fetch: nepPost })).toEqual({ ok: true, reden: null });
    expect((await listMeldkanalen(p, eigenaar.userId, org)).kanalen[0]).toMatchObject({ status: 'werkt', drempel: 'warn' });
  });

  it('e-mail naar IT-partner: pas na bevestiging, met afmeldlink in elke mail', async () => {
    const k = await addMeldkanaal(p, eigenaar, org, { soort: 'email', adres: 'Support@ITpartner.nl', naam: 'IT-partner' });
    expect(k).toMatchObject({ status: 'wacht_op_bevestiging', adresEind: 's…@itpartner.nl' });
    const uitnodiging = p.mailer.last('support@itpartner.nl')!;
    expect(uitnodiging.subject).toContain('Integraties BV');
    const token = uitnodiging.text.match(/meldingen\/bevestigen\/([A-Za-z0-9_-]+)/)![1]!;

    // Zonder bevestiging gaat er niets heen.
    const voor = p.mailer.sent.length;
    await meldViaKanalen(p.pool, p.kluis, org, { ernst: 'crit', titel: 'Nog niet bevestigd', regels: [], link: 'https://app.qbicle.test/o/1' }, { fetch: nepPost, mailer: p.mailer });
    expect(p.mailer.sent.length).toBe(voor);
    await expect(testMeldkanaal(p, eigenaar, org, k.id)).rejects.toThrow('bevestigd');

    expect(await bevestigEmailKanaal(p, token)).toEqual({ organisatie: 'Integraties BV' });
    expect(await bevestigEmailKanaal(p, token)).toBeNull(); // één keer bruikbaar

    await meldViaKanalen(p.pool, p.kluis, org, { ernst: 'crit', titel: 'Lek in WordPress', regels: ['www.integraties.nl'], link: 'https://app.qbicle.test/o/1' }, { fetch: nepPost, mailer: p.mailer });
    const mail = p.mailer.last('support@itpartner.nl')!;
    expect(mail.subject).toBe('Qbicle: Direct nakijken: Lek in WordPress');
    const afmeld = mail.text.match(/meldingen\/afmelden\/([A-Za-z0-9_-]+)/)![1]!;
    expect(await afmeldenEmailKanaal(p, afmeld)).toEqual({ organisatie: 'Integraties BV' });
    expect((await listMeldkanalen(p, eigenaar.userId, org)).kanalen.some((c) => c.soort === 'email')).toBe(false);
    expect(await afmeldenEmailKanaal(p, afmeld)).toBeNull();
  });
});
