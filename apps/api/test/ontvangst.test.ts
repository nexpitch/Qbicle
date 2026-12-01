import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addDomain, createOrganization, ontvangstAdres } from '@qbicle/platform';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { loginAs } from '../../../packages/platform/test/support/users.ts';
import { createApi } from '../src/app.ts';

const GEHEIM = 'g'.repeat(32);
const XML = readFileSync(join(import.meta.dirname, '../../../packages/dmarc/test/fixtures/google.xml'), 'utf8');

/** De ontvangst-webhooks: zonder Origin of cookie (zoals Brevo), alleen met het geheim. */
describe.skipIf(!hasDb)('POST /api/v1/ontvangst/*', () => {
  let p: TestPlatform;
  let api: ReturnType<typeof createApi>;
  let adres: string;
  const env = { ...process.env };

  beforeAll(async () => {
    Object.assign(process.env, { QBICLE_ONTVANGST: 'aan', QBICLE_DMARC: 'aan', QBICLE_ONTVANGST_GEHEIM: GEHEIM });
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
});
