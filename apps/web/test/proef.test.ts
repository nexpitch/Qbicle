import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractToken } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';

/**
 * Proef met betaalmethode vooraf in de klantomgeving (Erik, 1-12-2026): aanmelden met een pakket,
 * "Start je proef" met één zin over de kosten, betaalmethode bevestigen, proef loopt.
 */
describe.skipIf(!hasDb)('proef met betaalmethode in de web-app', () => {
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
    p.catalog = { ...p.catalog, proef: { ...p.catalog.proef, betaalmethodeVooraf: true } };
    web = createWeb(p, { secureCookies: true, trustProxy: false });
  });
  afterAll(async () => p?.close());

  it('aanmelden zegt dat je na het aanmaken je betaalmethode kiest', async () => {
    const html = await (await page('/aanmelden', '')).text();
    expect(html).toContain('Na het aanmaken kies je je betaalmethode');
    expect(html).not.toContain('Zonder betaalgegevens');
  });

  it('na aanmelden: welkom stuurt door naar Start je proef, met één zin, de datum en één knop', async () => {
    await json('/api/v1/registratie', { email: 'proef@test.nl', organisatie: 'Proef BV', pakket: 'mkb', interval: 'maand', akkoord: 'aan' }, '');
    const token = extractToken(p.mailer.last('proef@test.nl')!.text, 'qbl_')!;
    const login = await json('/api/v1/auth/inloggen', { token }, '');
    org = ((await login.json()) as any).registratie.organizationId;
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;

    const welkom = await page(`/o/${org}/welkom`);
    expect(welkom.status).toBe(302);
    expect(welkom.headers.get('location')).toBe(`/o/${org}/proef`);

    const html = await (await page(`/o/${org}/proef`)).text();
    expect(html).toMatch(/Geen kosten als je opzegt vóór \d+ \w+ 2026|Geen kosten als je opzegt vóór \d+ \w+ 2027/);
    expect(html).toContain('Qbicle MKB · 14 dagen gratis');
    expect(html).toMatch(/€\s?0,01 om je rekening te bevestigen/);
    expect(html).toMatch(/€\s?59,00 excl. btw per maand/);
    expect(html).toContain('Kies je betaalmethode');
    expect(html).toContain('Verder zonder proef');
    expect(html.match(/class="btn wide"/g)).toHaveLength(1);
  });

  it('betaalmethode bevestigen: testbetaling van €0,01, daarna loopt de proef', async () => {
    const r = (await (await json(`/api/v1/organisaties/${org}/proef`, {})).json()) as any;
    expect(r.betaling).toMatchObject({ amountInclCents: 1, purpose: 'bevestiging' });
    expect(r.betaalpagina).toBe(`${ORIGIN}/betalen/test/${r.betaling.id}`);
    await json(`/api/v1/betalingen/${r.betaling.id}/test-uitkomst`, { uitkomst: 'betaald' });

    const klaar = await (await page(`/betaling/${r.betaling.id}`)).text();
    expect(klaar).toContain('Betaalmethode bevestigd');
    expect(klaar).toContain('Je proef loopt tot');
    expect(klaar).not.toContain('je betaling is gelukt');

    // Welkom stuurt niet meer door; abonnement toont de zin over kosten en geen betaalknop.
    expect((await page(`/o/${org}/welkom`)).status).toBe(200);
    const abo = await (await page(`/o/${org}/abonnement`)).text();
    expect(abo).toContain('Geen kosten als je opzegt vóór');
    expect(abo).toContain('Automatisch via incasso');
    expect(abo).not.toContain('Nu betalen');
    expect((await page(`/o/${org}/proef`)).headers.get('location')).toBe(`/o/${org}/abonnement`);
  });

  it('opzeggen in de proef zegt dat je het gratis basisaccount houdt', async () => {
    const html = await (await page(`/o/${org}/abonnement/opzeggen`)).text();
    expect(html).toContain('er komt geen incasso');
    expect(html).toContain('gratis basisaccount');
  });
});
