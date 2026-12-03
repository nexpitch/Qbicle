import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractToken } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';

// Erik (2-12): "Dit wil ik" bij Azure DevOps gaf "Dit onderdeel bestaat niet ..." en die melding bleef staan.
describe.skipIf(!hasDb)('"Dit wil ik" bij koppelingen die later komen', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  let cookie: string;
  let org: string;

  beforeAll(async () => {
    p = await createTestPlatform();
    web = createWeb(p, { secureCookies: true, trustProxy: false });
    await web.request('/api/v1/registratie', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'wil@test.nl', organisatie: 'Wil BV', pakket: 'mkb', interval: 'maand', akkoord: 'aan' }),
    });
    const token = extractToken(p.mailer.last('wil@test.nl')!.text, 'qbl_')!;
    const login = await web.request('/api/v1/auth/inloggen', { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
    org = ((await login.json()) as any).registratie.organizationId;
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  });
  afterAll(async () => p?.close());

  const pagina = async () => (await web.request(`/o/${org}/koppelingen/meldingen`, { headers: { cookie } })).text();

  it('na een klik blijft "Genoteerd" staan, ook na herladen', async () => {
    const voor = await pagina();
    expect(voor).toContain(`/integraties/azure-devops/interesse`);
    const res = await web.request(`/api/v1/organisaties/${org}/integraties/azure-devops/interesse`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie },
      body: '{}',
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).bericht).toBe('Genoteerd, we laten het je weten zodra het er is.');
    const na = await pagina();
    expect(na).not.toContain(`/integraties/azure-devops/interesse`);
    expect(na).toContain('Genoteerd, we laten het je weten zodra het er is.');
    // Andere kaarten houden hun knop.
    expect(na).toContain(`/integraties/jira/interesse`);
  });

  it('app.js: foutmeldingen zijn weg te klikken en een <output> wordt niet geselecteerd', () => {
    const js = readFileSync(new URL('../src/static/app.js', import.meta.url), 'utf8');
    expect(js).toContain("sluit.className = 'form-fout-sluit'");
    expect(js).toContain("e.key === 'Escape'");
    expect(js).toContain('verbergFouten(t.closest(\'form\'))');
    expect(js).not.toContain("if (out && 'value' in out) { out.focus(); out.select(); }");
  });
});
