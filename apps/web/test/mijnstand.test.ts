import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractToken, isUpdateBevinding, one, updateDagen } from '@qbicle/platform';
import { drainQueue } from '@qbicle/worker';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { fakeNet, healthyConfig } from '../../../packages/scanner/test/fake-net.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';
const D = 'kapsalon-fien.nl';

describe('mijn stand: updates', () => {
  it('telt alleen echte achterstanden, niet "binnenkort einde"', () => {
    expect(isUpdateBevinding('web.software_update_achter')).toBe(true);
    expect(isUpdateBevinding('web.server_kwetsbaar')).toBe(true);
    expect(isUpdateBevinding('web.software_einde_ondersteuning')).toBe(true);
    expect(isUpdateBevinding('web.software_einde_binnenkort')).toBe(false);
    expect(isUpdateBevinding('dmarc.missing')).toBe(false);
  });
  it('dagen open: tot opgelost, anders tot nu', () => {
    const nu = new Date('2026-12-01T12:00:00Z');
    expect(updateDagen({ first_seen: new Date('2026-11-01T12:00:00Z'), resolved_at: new Date('2026-11-11T12:00:00Z') }, nu)).toBe(10);
    expect(updateDagen({ first_seen: new Date('2026-10-01T12:00:00Z'), resolved_at: null }, nu)).toBe(61);
  });
});

/** Haalt de tekst uit de pdf-stromen (alleen voor tests; wij schrijven de pdf ongecomprimeerd). */
const pdfTekst = (b: Buffer) => [...b.toString('latin1').matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]).join(' ');

describe.skipIf(!hasDb)('mijn stand: pagina en pdf', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  let org: string;
  let cookie: string;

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
  });
  afterAll(async () => {
    await p?.close();
  });

  it('zonder controle: "Niet gecontroleerd" en "Niet opgegeven", nooit "in orde"', async () => {
    const r = await web.request(`/o/${org}/stand.pdf`, { headers: { cookie } });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('application/pdf');
    expect(r.headers.get('content-disposition')).toMatch(/^attachment; filename="Qbicle-stand-Kapsalon-Fien-\d{4}-\d{2}-\d{2}\.pdf"$/);
    const buf = Buffer.from(await r.arrayBuffer());
    expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
    const t = pdfTekst(buf);
    expect(t).toContain('Niet gecontroleerd');
    expect(t).toContain('Opgegeven door jou');
    expect(t).toContain('Niet opgegeven.');
    expect(t).not.toContain('In orde');
  });

  it('na een scan en zelfopgave: urgentie, update met dagen open, en het antwoord met datum', async () => {
    const domain = (await one<{ id: string }>(
      p.pool,
      `INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_token) VALUES ($1, $2, now(), 'dns-txt', 't') RETURNING id`,
      [org, D],
    ))!.id;
    await p.pool.query(`INSERT INTO scan (domain_id, trigger) VALUES ($1, 'handmatig')`, [domain]);
    await drainQueue({ pool: p.pool, net: fakeNet(healthyConfig(D)), workerId: 'w', timeoutMinutes: 1 });
    // Een update die 45 dagen openstond en is opgelost.
    const asset = (await one<{ id: string }>(p.pool, `SELECT id FROM asset WHERE organization_id = $1 AND type = 'website' LIMIT 1`, [org]))!.id;
    await p.pool.query(
      `INSERT INTO finding (asset_id, check_key, finding_key, fingerprint, certainty, title, detail, first_seen, last_seen, resolved_at)
       VALUES ($1, 'web.software', 'web.software_update_achter', 'fp-test-1', 'vastgesteld', 'WordPress 6.4 heeft een update', 'x',
               now() - interval '50 days', now() - interval '5 days', now() - interval '5 days')`,
      [asset],
    );

    const put = await web.request(`/api/v1/organisaties/${org}/zelfopgave`, {
      method: 'PUT',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie },
      body: JSON.stringify({ vraag: 'backup', antwoord: 'ja', toelichting: 'Dagelijks bij onze IT-partner' }),
    });
    expect(put.status).toBe(200);
    const fout = await web.request(`/api/v1/organisaties/${org}/zelfopgave`, {
      method: 'PUT',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie },
      body: JSON.stringify({ vraag: 'wachtwoord', antwoord: 'ja' }),
    });
    expect(fout.status).toBe(400);

    const pagina = await web.request(`/o/${org}/stand`, { headers: { cookie } });
    expect(await pagina.text()).toContain('Download mijn stand');

    const t = pdfTekst(Buffer.from(await (await web.request(`/o/${org}/stand.pdf`, { headers: { cookie } })).arrayBuffer()));
    expect(t).toMatch(/\d+ \/ 100/);
    expect(t).toContain('WordPress 6.4 heeft een update');
    expect(t).toContain('45 \\(>30\\)');
    expect(t).toContain('0 van de 1 opgeloste updates binnen 30 dagen');
    expect(t).toContain('Antwoord: Ja');
    expect(t).toContain('Dagelijks bij onze IT-partner');
    expect(t).toContain('fien@kapsalon-fien.nl');
    // Antivirus en training zijn nog niet opgegeven.
    expect(t.match(/Niet opgegeven\./g)).toHaveLength(2);
  });
});
