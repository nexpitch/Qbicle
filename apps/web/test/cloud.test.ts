import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { externeIdVoor, koppelGeheim } from '@qbicle/koppelingen';
import { extractToken } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';

describe.skipIf(!hasDb)('cloud koppelen (testmodus)', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  let cookie: string;
  let org: string;

  const json = (path: string, body: unknown, c = cookie) =>
    web.request(path, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', ...(c ? { cookie: c } : {}) },
      body: JSON.stringify(body),
    });
  const page = (path: string, c = cookie) => web.request(path, { headers: c ? { cookie: c } : {} });

  beforeAll(async () => {
    p = await createTestPlatform();
    web = createWeb(p, { secureCookies: true, trustProxy: false });
    await json('/api/v1/registratie', { email: 'cloud@test.nl', organisatie: 'Cloud BV', pakket: 'business', interval: 'jaar', akkoord: 'aan' }, '');
    const token = extractToken(p.mailer.last('cloud@test.nl')!.text, 'qbl_')!;
    const login = await json('/api/v1/auth/inloggen', { token }, '');
    org = ((await login.json()) as any).registratie.organizationId;
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  });
  afterAll(async () => p?.close());

  it('wizard: vier clouds, één keuze per regel; knop vanaf Koppelingen', async () => {
    expect(await (await page(`/o/${org}/koppelingen`)).text()).toContain(`/o/${org}/koppelingen/cloud`);
    const html = await (await page(`/o/${org}/koppelingen/cloud`)).text();
    for (const id of ['aws', 'cloudflare', 'azure', 'google-cloud', 'hetzner', 'digitalocean']) expect(html).toContain(`/o/${org}/koppelingen/${id}"`);
    expect(html).toContain('Andere aanbieder');
    expect(html).toContain(`/o/${org}/koppelingen#andere-partijen`);
    expect(html).toContain('Stap 1 van 3');
    expect(html).toContain('niet gecontroleerd');
  });

  it('AWS: bestand met de code van deze organisatie, ARN controleren, assets in beeld', async () => {
    const base = `/api/v1/organisaties/${org}/koppelingen/aws`;
    expect((await json(`${base}/starten`, {})).status).toBe(200);
    const id = externeIdVoor(org, koppelGeheim());
    let html = await (await page(`/o/${org}/koppelingen/aws`)).text();
    expect(html).toContain(id);
    expect(html).toContain('Bestand downloaden');
    expect(html).toContain('Eén account');

    const bestand = await page(`${base}/sjabloon?soort=account`);
    expect(bestand.status).toBe(200);
    expect(bestand.headers.get('content-disposition')).toContain('qbicle-aws-account.json');
    const sj = JSON.parse(await bestand.text());
    expect(sj.Parameters.ExterneId.Default).toBe(id);
    expect(sj.Resources.QbicleRol.Type).toBe('AWS::IAM::Role');
    const org2 = JSON.parse(await (await page(`${base}/sjabloon?soort=organisatie`)).text());
    expect(org2.Resources.QbicleInAlleAccounts.Type).toBe('AWS::CloudFormation::StackSet');
    expect(await (await page(`/o/${org}/koppelingen/aws?soort=organisatie`)).text()).toContain('vertrouwde toegang');

    const fout = await json(`${base}/controleren`, { rolArn: '123456789012' });
    expect(fout.status).toBe(400);
    expect(((await fout.json()) as any).bericht).toContain('accountnummer');

    const ok = await json(`${base}/controleren`, { rolArn: 'arn:aws:iam::123456789012:role/QbicleAlleenLezen', soort: 'account' });
    expect(ok.status).toBe(200);
    const s = (await ok.json()) as any;
    expect(s.status).toBe('actief');
    expect(s.assets.length).toBeGreaterThan(5);
    html = await (await page(`/o/${org}/koppelingen/aws`)).text();
    expect(html).toContain('Gevonden op internet');
    expect(html).toContain('niet gecontroleerd');
    const assets = await (await page(`/o/${org}/assets`)).text();
    expect(assets).toContain('Uit je cloud');
    expect(assets).toContain('webshop-123.eu-central-1.elb.amazonaws.com');
  });

  it('Cloudflare: token met de juiste vorm, alleen de laatste vier tekens zichtbaar', async () => {
    const base = `/api/v1/organisaties/${org}/koppelingen/cloudflare`;
    await json(`${base}/starten`, {});
    expect((await json(`${base}/controleren`, { token: 'kort' })).status).toBe(400);
    const token = 'Ab3'.repeat(13) + 'WXYZ'.slice(3); // 40 tekens
    const r = await json(`${base}/controleren`, { token });
    expect(r.status).toBe(200);
    const s = (await r.json()) as any;
    expect(s.status).toBe('actief');
    expect(JSON.stringify(s)).not.toContain(token);
    expect(s.cloud.tokenEinde).toBe(token.slice(-4));
  });

  it('Azure: eerst toestemming (terugkeer met geldige state), dan controleren', async () => {
    const base = `/api/v1/organisaties/${org}/koppelingen/azure`;
    await json(`${base}/starten`, {});
    expect((await json(`${base}/controleren`, {})).status).toBe(409);
    const html = await (await page(`/o/${org}/koppelingen/azure`)).text();
    const link = /href="(\/koppelingen\/azure\/terug[^"]+)"/.exec(html)![1]!.replaceAll('&amp;', '&');
    // vervalste state: niets vastgelegd
    const vals = await page(link.replace(/state=[^&]+/, `state=${org}.verkeerd`));
    expect(vals.status).toBe(302);
    expect((await json(`${base}/controleren`, {})).status).toBe(409);
    const terug = await page(link);
    expect(terug.headers.get('location')).toBe(`/o/${org}/koppelingen/azure`);
    const s = (await (await json(`${base}/controleren`, {})).json()) as any;
    expect(s.status).toBe('actief');
    expect(s.assets.some((a: any) => a.waarde === 'klant.voorbeeld.nl')).toBe(true);
  });
  it('Hetzner en DigitalOcean: token plakken, vorm controleren, alleen de laatste vier tekens', async () => {
    for (const [id, token, fout] of [
      ['hetzner', 'Q'.repeat(60) + 'WXYZ', 'Hetzner'],
      ['digitalocean', `dop_v1_${'a'.repeat(60)}beef`, 'dop_v1_'],
    ] as const) {
      const base = `/api/v1/organisaties/${org}/koppelingen/${id}`;
      await json(`${base}/starten`, {});
      const html = await (await page(`/o/${org}/koppelingen/${id}`)).text();
      expect(html).toContain(`${base}/token-controleren`);
      const slecht = await json(`${base}/token-controleren`, { token: 'kort' });
      expect(slecht.status).toBe(400);
      expect(((await slecht.json()) as any).bericht).toContain(fout);
      const r = await json(`${base}/token-controleren`, { token });
      expect(r.status).toBe(200);
      const s = (await r.json()) as any;
      expect(s.status).toBe('actief');
      expect(JSON.stringify(s)).not.toContain(token);
      expect(s.cloud.tokenEinde).toBe(token.slice(-4));
      expect(s.assets.length).toBeGreaterThan(3);
    }
    expect((await json(`/api/v1/organisaties/${org}/koppelingen/aws/token-controleren`, { token: 'x' })).status).toBe(404);
  });
});
