import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bewaarBackupMelding, extractToken, gebruikOntvangstAdres, many, ontvangstAdres, registreerBackup } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';
const pdfTekst = (b: Buffer) => [...b.toString('latin1').matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]).join(' ');

describe.skipIf(!hasDb)('back-up-bewijs: pagina, API en pdf', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  let org: string;
  let cookie: string;
  const vorige = process.env.QBICLE_BACKUP;

  beforeAll(async () => {
    p = await createTestPlatform();
    web = createWeb(p, { secureCookies: true, trustProxy: false });
    await web.request('/api/v1/registratie', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'fien@kapsalon-fien.nl', organisatie: 'Kapsalon Fien', pakket: 'mkb', interval: 'maand', akkoord: 'aan' }),
    });
    const login = await web.request('/api/v1/auth/inloggen', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ token: extractToken(p.mailer.last('fien@kapsalon-fien.nl')!.text, 'qbl_')! }),
    });
    org = ((await login.json()) as any).registratie.organizationId;
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    gebruikOntvangstAdres(async (_q, id) => `backup-test${id.slice(0, 6)}@rapport.qbicle.nl`);
  });
  afterAll(async () => {
    gebruikOntvangstAdres(null);
    if (vorige === undefined) delete process.env.QBICLE_BACKUP;
    else process.env.QBICLE_BACKUP = vorige;
    await p?.close();
  });

  it('vlag uit: geen menu, pagina zegt dat het nog niet aan staat, API 404', async () => {
    delete process.env.QBICLE_BACKUP;
    const html = await (await web.request(`/o/${org}/backup`, { headers: { cookie } })).text();
    expect(html).toContain('staat nog niet aan');
    expect(html).not.toContain('@rapport.qbicle.nl');
    const api = await web.request(`/api/v1/organisaties/${org}/backup`, { headers: { cookie, origin: ORIGIN } });
    expect(api.status).toBe(404);
    const t = pdfTekst(Buffer.from(await (await web.request(`/o/${org}/stand.pdf`, { headers: { cookie } })).arrayBuffer()));
    expect(t).not.toContain('Laatste geslaagde back-up');
  });

  it('aan, nog geen mails: grijs "Niet gecontroleerd" met het adres en één knop', async () => {
    process.env.QBICLE_BACKUP = org;
    const html = await (await web.request(`/o/${org}/backup`, { headers: { cookie } })).text();
    expect(html).toContain('Niet gecontroleerd');
    expect(html).toContain('bw-unk');
    expect(html).toContain(`backup-test${org.slice(0, 6)}@rapport.qbicle.nl`);
    expect(html).toContain('Zo stel je het in');
    expect(html).toContain('href="/o/' + org + '/backup"');
    // Nog niets gecontroleerd: de pdf houdt back-up bij "Opgegeven door jou".
    const t = pdfTekst(Buffer.from(await (await web.request(`/o/${org}/stand.pdf`, { headers: { cookie } })).arrayBuffer()));
    expect(t).not.toContain('Laatste geslaagde back-up');
  });

  it('na een geslaagde melding: getal op de pagina, in de API en "Gecontroleerd door Qbicle" in de pdf', async () => {
    await bewaarBackupMelding(p.pool, {
      berichtId: '<1@veeam>',
      organisatieId: org,
      van: 'veeam@kapsalon-fien.nl',
      onderwerp: '[Success] Server dagelijks (2 VMs)',
      tekst: '',
      datum: new Date(Date.now() - 9 * 3_600_000),
    });
    const html = await (await web.request(`/o/${org}/backup`, { headers: { cookie } })).text();
    expect(html).toContain('bw-ok');
    expect(html).toContain('Laatste geslaagde back-up: 9 uur geleden.');

    const api = await web.request(`/api/v1/organisaties/${org}/backup`, { headers: { cookie, origin: ORIGIN } });
    expect(api.status).toBe(200);
    const j = (await api.json()) as any;
    expect(j.oordeel).toMatchObject({ niveau: 'ok', getal: '9', gecontroleerd: true });
    expect(j.adres).toContain('@rapport.qbicle.nl');

    const t = pdfTekst(Buffer.from(await (await web.request(`/o/${org}/stand.pdf`, { headers: { cookie } })).arrayBuffer()));
    const deel1 = t.slice(t.indexOf('Gecontroleerd door Qbicle'), t.indexOf('Dit kan Qbicle van buitenaf niet zien'));
    expect(deel1).toContain('Laatste geslaagde back-up');
    expect(deel1).toContain('Server dagelijks');
    expect(deel1).toContain('niet waar de back-up staat en niet dat terugzetten werkt');
  });

  it('mislukt: rood, met de knop naar de IT-partner', async () => {
    await p.pool.query(`UPDATE backup_melding SET gemeld_op = now() - interval '5 days' WHERE organization_id = $1`, [org]);
    const html = await (await web.request(`/o/${org}/backup`, { headers: { cookie } })).text();
    expect(html).toContain('bw-crit');
    expect(html).toContain('Al 5 dagen geen melding van een geslaagde back-up van Server dagelijks.');
    expect(html).toContain('Stuur naar mijn IT-partner');
  });

  it('een Veeam-mail via het ontvangstadres wordt een melding, zonder de tekst', async () => {
    const env = { ...process.env };
    process.env.QBICLE_ONTVANGST = 'aan';
    process.env.QBICLE_ONTVANGST_GEHEIM = 'test-geheim-dat-lang-genoeg-is-1234567890';
    process.env.QBICLE_BACKUP = org;
    try {
      gebruikOntvangstAdres(null);
      const adres = (await ontvangstAdres(p.pool, org, 'backup')).adres;
      const mime = [
        'From: Veeam <veeam@kapsalon-fien.nl>',
        `To: ${adres}`,
        'Subject: [Failed] Nachtelijke back-up (1 VM)',
        'Message-ID: <e2e-1@veeam>',
        `Date: ${new Date().toUTCString()}`,
        'Content-Type: text/plain; charset=utf-8',
        '',
        'Server SRV-FIEN-01 kon niet worden opgeslagen.',
        '',
      ].join('\r\n');
      // Zoals Brevo of een mailserver het aflevert: zonder Origin, met het geheim.
      registreerBackup();
      const r = await web.request('/api/v1/ontvangst/mime', {
        method: 'POST',
        headers: { 'content-type': 'message/rfc822', 'x-qbicle-geheim': process.env.QBICLE_ONTVANGST_GEHEIM! },
        body: mime,
      });
      expect(r.status).toBe(200);
      expect(((await r.json()) as any).uitkomsten).toEqual(['verwerkt']);
      const rijen = await many<Record<string, unknown>>(p.pool, `SELECT * FROM backup_melding WHERE bericht_id LIKE '%e2e-1%'`);
      expect(rijen).toHaveLength(1);
      expect(rijen[0]).toMatchObject({ status: 'mislukt', taak: 'Nachtelijke', pakket: 'veeam' });
      expect(JSON.stringify(rijen)).not.toContain('SRV-FIEN-01');
      const html = await (await web.request(`/o/${org}/backup`, { headers: { cookie } })).text();
      expect(html).toContain(adres);
    } finally {
      process.env = env;
    }
  });
});
