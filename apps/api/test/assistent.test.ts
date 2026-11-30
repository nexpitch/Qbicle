import { DEFAULT_ASSISTENT_CONFIG, laadKennisbank, type Assistent } from '@qbicle/assistent';
import { loadUsageConfig } from '@qbicle/ops';
import { createOrganization } from '@qbicle/platform';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { loginAs } from '../../../packages/platform/test/support/users.ts';
import { createApi, SESSION_COOKIE } from '../src/app.ts';

const ORIGIN = 'http://localhost:3000';

describe.skipIf(!hasDb)('API: Qbicle Assistent', () => {
  let p: TestPlatform;
  let cookie: string;
  let org: string;
  const assistent: Assistent = {
    client: {
      async create(params) {
        return {
          id: 'm', type: 'message', role: 'assistant', model: params.model, stop_sequence: null, stop_reason: 'end_turn',
          content: [{ type: 'text', text: JSON.stringify({ antwoord: 'Nog geen bron.', bron_ids: [], weet_niet: true, vervolgvragen: [] }), citations: null }],
          usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        } as never;
      },
    },
    config: { ...DEFAULT_ASSISTENT_CONFIG, modus: 'aan' },
    usage: loadUsageConfig(),
    kennisbank: laadKennisbank(),
  };

  beforeAll(async () => {
    p = await createTestPlatform();
    const anna = await loginAs(p, 'anna@bakkerij.nl');
    cookie = anna.sessionToken;
    org = (await createOrganization(p, anna, { name: 'Bakkerij', kind: 'klant' })).id;
  });
  afterAll(async () => p?.close());

  const call = (api: ReturnType<typeof createApi>, method: string, path: string, body?: unknown) =>
    Promise.resolve(
      api.request(`/api/v1${path}`, {
        method,
        headers: { origin: ORIGIN, cookie: `${SESSION_COOKIE}=${cookie}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );

  it('zonder sleutel of vlag is de assistent niet beschikbaar', async () => {
    const api = createApi({ ...p, config: { ...p.config, appOrigin: ORIGIN } }, { secureCookies: true, trustProxy: false });
    expect(await (await call(api, 'GET', `/organisaties/${org}/assistent`)).json()).toEqual({ beschikbaar: false });
    expect((await call(api, 'POST', `/organisaties/${org}/assistent/vraag`, { vraag: 'Hoi' })).status).toBe(404);
  });

  it('met assistent: status met cap en startvragen, en een vraag geeft een antwoord terug', async () => {
    const api = createApi({ ...p, config: { ...p.config, appOrigin: ORIGIN }, assistent }, { secureCookies: true, trustProxy: false });
    const s = (await (await call(api, 'GET', `/organisaties/${org}/assistent`)).json()) as any;
    expect(s).toMatchObject({ beschikbaar: true, aan: true, cap: { capDollar: 2, status: 'ok' } });
    expect(s.startvragen.overzicht[0]).toBe('Wat moet ik als eerste doen?');
    const r = await call(api, 'POST', `/organisaties/${org}/assistent/vraag`, { vraag: 'Hoe gaat het?', plek: 'overzicht' });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ weetNiet: true });
    expect((await call(api, 'POST', `/organisaties/${org}/assistent/vraag`, { vraag: 'x'.repeat(1001) })).status).toBe(400);
  });
});
