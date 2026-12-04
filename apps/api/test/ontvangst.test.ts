import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addDomain, brevoBronKlopt, createOrganization, ontvangstAdres } from '@qbicle/platform';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// De vergrendeling van de rapportcontrole is in de code bevroren; hier een losse kopie om het hele pad te testen.
const slot = vi.hoisted(() => ({ liveGetest: true }));
vi.mock('../../../packages/platform/src/rapportcontrole-slot.ts', () => ({ rapportControle: slot }));
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { loginAs } from '../../../packages/platform/test/support/users.ts';
import { createApi } from '../src/app.ts';

const GEHEIM = 'g'.repeat(32);
const BREVO_GEHEIM = 'b'.repeat(32);
const XML = readFileSync(join(import.meta.dirname, '../../../packages/dmarc/test/fixtures/google.xml'), 'utf8');

/** De ontvangst-webhooks: zonder Origin of cookie (zoals Brevo), alleen met het geheim. */
describe.skipIf(!hasDb)('POST /api/v1/ontvangst/*', () => {
  let p: TestPlatform;
  let api: ReturnType<typeof createApi>;
  let adres: string;
  const env = { ...process.env };

  beforeAll(async () => {
    Object.assign(process.env, { QBICLE_ONTVANGST: 'aan', QBICLE_DMARC: 'aan', QBICLE_ONTVANGST_GEHEIM: GEHEIM, QBICLE_ONTVANGST_BREVO_GEHEIM: BREVO_GEHEIM, QBICLE_ONTVANGST_AUTHSERV: 'mx.qbicle.test', BREVO_API_KEY: 'test' });
    p = await createTestPlatform();
    p.ptr = async () => [];
    api = createApi(p, { secureCookies: true, trustProxy: false });
    const u = await loginAs(p, 'jan@bakkerij-jan.nl');
    const org = (await createOrganization(p, u, { name: 'Bakkerij Jan', kind: 'klant' })).id;
    await addDomain(p, u, org, { name: 'bakkerij-jan.nl' });
    adres = (await ontvangstAdres(p.pool, org, 'dmarc')).adres;
  });
  afterAll(async () => {
    process.env = env;
    vi.unstubAllGlobals();
    await p?.close();
  });

  const mime = () =>
    [
      'From: noreply-dmarc-support@google.com',
      `To: ${adres}`,
      'Subject: Report domain: bakkerij-jan.nl Submitter: google.com',
      'Message-ID: <api-1@google.com>',
      'Content-Type: application/gzip; name="r.xml.gz"',
      'Content-Disposition: attachment; filename="r.xml.gz"',
      'Content-Transfer-Encoding: base64',
      '',
      gzipSync(Buffer.from(XML)).toString('base64'),
    ].join('\r\n');

  it('ruwe MIME zonder Origin, met geheim: verwerkt', async () => {
    const res = await api.request(`/api/v1/ontvangst/mime?geheim=${GEHEIM}`, { method: 'POST', headers: { 'content-type': 'message/rfc822' }, body: mime() });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, berichten: 1, uitkomsten: ['verwerkt'] });
    expect((await p.pool.query('SELECT count(*)::int AS n FROM dmarc_rij')).rows[0].n).toBe(3);
  });

  it('Brevo-webhook als JSON, geheim in de header', async () => {
    const body = { items: [{ MessageId: '<b-1@x>', From: { Address: 'a@b.nl' }, To: [{ Address: 'onbekend@rapport.qbicle.nl' }], Subject: 'x', Attachments: [] }] };
    const res = await api.request('/api/v1/ontvangst/brevo', { method: 'POST', headers: { 'content-type': 'application/json', 'x-qbicle-geheim': GEHEIM }, body: JSON.stringify(body) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, berichten: 1, uitkomsten: [] });
  });

  it('zonder of met verkeerd geheim: 401; kapotte body: 400', async () => {
    expect((await api.request('/api/v1/ontvangst/mime', { method: 'POST', body: mime() })).status).toBe(401);
    expect((await api.request('/api/v1/ontvangst/mime?geheim=fout', { method: 'POST', body: mime() })).status).toBe(401);
    expect((await api.request(`/api/v1/ontvangst/brevo?geheim=${GEHEIM}`, { method: 'POST', body: '{kapot' })).status).toBe(400);
  });

  it('vlag uit: het adres bestaat niet', async () => {
    process.env.QBICLE_ONTVANGST = '';
    expect((await api.request(`/api/v1/ontvangst/mime?geheim=${GEHEIM}`, { method: 'POST', body: mime() })).status).toBe(404);
    process.env.QBICLE_ONTVANGST = 'aan';
  });
  it('afzendercontrole: alleen met het eigen Brevo-geheim in de kopregel, nooit via de URL of de MIME-route', async () => {
    vi.stubGlobal('fetch', async () => new Response(gzipSync(Buffer.from(XML)), { status: 200 }));
    const koppen = {
      From: 'noreply-dmarc-support@google.com',
      'Authentication-Results': 'mx.qbicle.test; dkim=pass header.d=google.com header.s=20230601; spf=pass smtp.mailfrom=google.com; dmarc=pass header.from=google.com',
      'DKIM-Signature': 'v=1; a=rsa-sha256; d=google.com; s=20230601; b=Handtekening123',
    };
    const item = (id: string) => ({
      MessageId: `<${id}@google.com>`,
      From: { Address: 'noreply-dmarc-support@google.com' },
      To: [{ Address: adres }],
      Subject: 'Report domain: bakkerij-jan.nl Submitter: google.com',
      Headers: koppen,
      Attachments: [{ Name: 'r.xml.gz', ContentType: 'application/gzip', ContentLength: 100, DownloadToken: 'tok1' }],
    });
    const gecontroleerd = async () => (await p.pool.query('SELECT count(*)::int AS n FROM dmarc_rapport WHERE gecontroleerd_door IS NOT NULL')).rows[0].n;
    const stuur = (url: string, kop: Record<string, string>, id: string) =>
      api.request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...kop }, body: JSON.stringify({ items: [item(id)] }) });
    // Alleen het algemene geheim: verwerkt, maar niet gecontroleerd.
    expect((await stuur('/api/v1/ontvangst/brevo', { 'x-qbicle-geheim': GEHEIM }, 'c-1')).status).toBe(200);
    expect(await gecontroleerd()).toBe(0);
    // Het Brevo-geheim in de URL telt niet.
    expect((await stuur(`/api/v1/ontvangst/brevo?geheim=${GEHEIM}&brevo=${BREVO_GEHEIM}`, { 'x-qbicle-geheim': GEHEIM }, 'c-2')).status).toBe(200);
    expect(await gecontroleerd()).toBe(0);
    // MIME met nagemaakte Authentication-Results en handtekening: nooit gecontroleerd.
    const nep = ['Authentication-Results: mx.qbicle.test; dkim=pass header.d=google.com', 'DKIM-Signature: v=1; d=google.com; s=x; b=Handtekening123', ...mime().split('\r\n')]
      .join('\r\n')
      .replace('<api-1@google.com>', '<c-3@google.com>');
    expect((await api.request(`/api/v1/ontvangst/mime?geheim=${GEHEIM}`, { method: 'POST', headers: { 'content-type': 'message/rfc822' }, body: nep })).status).toBe(200);
    expect(await gecontroleerd()).toBe(0);
    // Met het eigen geheim in de kopregel: gecontroleerd als Google.
    expect((await stuur('/api/v1/ontvangst/brevo', { 'x-qbicle-geheim': GEHEIM, 'x-qbicle-brevo-geheim': BREVO_GEHEIM }, 'c-4')).status).toBe(200);
    expect((await p.pool.query("SELECT gecontroleerd_door FROM dmarc_rapport WHERE gecontroleerd_door IS NOT NULL")).rows).toEqual([{ gecontroleerd_door: 'google' }]);
    // Hetzelfde geheim als de algemene webhook, of te kort: telt niet.
    expect(brevoBronKlopt(GEHEIM, { QBICLE_ONTVANGST_GEHEIM: GEHEIM, QBICLE_ONTVANGST_BREVO_GEHEIM: GEHEIM })).toBe(false);
    expect(brevoBronKlopt('kort', { QBICLE_ONTVANGST_BREVO_GEHEIM: 'kort' })).toBe(false);
  });
});
