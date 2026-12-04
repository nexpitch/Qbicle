/** @jsxImportSource hono/jsx */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractToken } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';
import type { BewakingRonde } from '@qbicle/platform';
import { balkDeel, controlesVandaag, groetVoor, rondeRegel } from '../src/pages/overzicht-v08.tsx';

/** Ontwerp v0.8 stap 2 (docs/ontwerp-v08.md): alleen gemeten cijfers, nooit "in orde" zonder controle. */
const ronde = (over: Partial<BewakingRonde> = {}): BewakingRonde => ({
  scanId: 's', domein: 'voorbeeld.nl', at: new Date('2026-12-03T10:00:00Z'), status: 'klaar', controles: 15, nietGelukt: 0,
  signalen: { crit: 0, warn: 0, info: 0 }, leer: false, ...over,
});
const ORIGIN = 'https://app.qbicle.test';
const NU = new Date('2026-12-03T15:00:00Z');

describe('groet in Nederlandse tijd', () => {
  it('ochtend, middag en avond', () => {
    expect(groetVoor(new Date('2026-12-03T08:00:00Z'))).toBe('Goedemorgen'); // 09:00
    expect(groetVoor(new Date('2026-12-03T12:00:00Z'))).toBe('Goedemiddag'); // 13:00
    expect(groetVoor(new Date('2026-12-03T20:00:00Z'))).toBe('Goedenavond'); // 21:00
    expect(groetVoor(new Date('2026-12-03T01:00:00Z'))).toBe('Goedenavond'); // 02:00
  });
});

describe('controles van vandaag', () => {
  it('telt alleen geslaagde rondes van vandaag', () => {
    const c = controlesVandaag([ronde(), ronde({ controles: 4 }), ronde({ status: 'mislukt' }), ronde({ at: new Date('2026-12-02T10:00:00Z') })], NU);
    expect(c).toEqual({ aantal: 19, rondes: 2, minstens: false });
  });
  it('zegt "minstens" als alle opgehaalde rondes (12) van vandaag zijn', () => {
    expect(controlesVandaag(Array.from({ length: 12 }, () => ronde()), NU).minstens).toBe(true);
  });
  it('geen ronde vandaag: nul rondes, geen verzonnen getal', () => {
    expect(controlesVandaag([ronde({ at: new Date('2026-11-01T10:00:00Z') })], NU).rondes).toBe(0);
  });
});

describe('regel per ronde', () => {
  it('zonder vastgelegde controles nooit "niets veranderd"', () => {
    const r = rondeRegel(ronde({ controles: 0 }));
    expect(r.soort).toBe('unk');
    expect(r.tekst).not.toContain('niets veranderd');
  });
  it('mislukte ronde is onbekend, niet in orde', () => {
    expect(rondeRegel(ronde({ status: 'mislukt' })).soort).toBe('unk');
  });
  it('afwijkingen tellen crit en warn', () => {
    expect(rondeRegel(ronde({ signalen: { crit: 1, warn: 1, info: 3 } }))).toEqual({ tekst: '15 controles, 2 afwijkingen', soort: 'warn' });
  });
  it('controles die niet lukten maken een rustige ronde onbekend', () => {
    expect(rondeRegel(ronde({ nietGelukt: 2 }))).toEqual({ tekst: '15 controles, niets veranderd, 2 niet gelukt', soort: 'unk' });
  });
});

describe('verdeelde balk', () => {
  it('breedte in twintigsten, elk deel minstens 1', () => {
    expect(balkDeel(6, 11)).toBe(11);
    expect(balkDeel(1, 100)).toBe(1);
    expect(balkDeel(0, 5)).toBe(0);
    expect(balkDeel(3, 0)).toBe(0);
  });
});

describe.skipIf(!hasDb)('Overzicht met en zonder vlag (database)', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  beforeAll(async () => {
    p = await createTestPlatform();
    web = createWeb(p, { secureCookies: true, trustProxy: false });
  });
  afterAll(async () => p?.close());

  it('zonder vlag ongewijzigd; met vlag groet, Vandaag voor je gedaan en verdeelde balk', async () => {
    const oud = { demo: process.env.QBICLE_DEMODATA, v08: process.env.QBICLE_ONTWERP_V08 };
    process.env.QBICLE_DEMODATA = 'aan';
    try {
      const post = (path: string, body: unknown, cookie?: string) =>
        web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
      await post('/api/v1/registratie', { email: 'v08@test.nl', organisatie: 'V08 BV', pakket: 'mkb', interval: 'maand', akkoord: true });
      const login = await post('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('v08@test.nl')!.text, 'qbl_')! });
      const org = ((await login.json()) as { registratie: { organizationId: string } }).registratie.organizationId;
      const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
      expect((await post(`/api/v1/organisaties/${org}/demodata`, {}, cookie)).status).toBe(201);
      const overzicht = async () => (await web.request(`/o/${org}/overzicht`, { headers: { cookie } })).text();

      delete process.env.QBICLE_ONTWERP_V08;
      let html = await overzicht();
      expect(html).toContain('class="kerncijfers"');
      expect(html).not.toContain('Vandaag voor je gedaan');
      expect(html).not.toContain('/static/v08.css');

      process.env.QBICLE_ONTWERP_V08 = 'aan';
      html = await overzicht();
      expect(html).toContain('/static/v08.css');
      expect(html).toMatch(/<p class="groet">Goede(morgen|middag|navond)<\/p>/);
      expect(html).toContain('Vandaag voor je gedaan');
      expect(html).toContain('class="vb-balk"');
      // De vier losse vakken zijn vervangen door de balk; de bewakingskaart door de band.
      expect(html).not.toContain('class="kerncijfers"');
      expect(html).not.toContain('bewaking-kaart');
      // De CSP staat geen style-attributen toe.
      expect(html).not.toMatch(/style="/);
      // Elk deel van de balk is een knop naar Acties met het filter, en noemt getal en woord.
      expect(html).toMatch(/<a class="vb-deel vb-warn vb-g\d+" href="\/o\/[^"]+\/acties\?urgentie=warn" aria-label="\d+ binnenkort/);
    } finally {
      for (const [k, v] of [['QBICLE_DEMODATA', oud.demo], ['QBICLE_ONTWERP_V08', oud.v08]] as const) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});
