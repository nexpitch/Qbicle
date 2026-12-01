import { slaRondeOp, vingerafdruk, type Resultaat } from '@qbicle/pentest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasDb } from '../../../packages/platform/test/support/db.ts';
import { cockpitHarness } from './support.ts';

function ronde(): Resultaat {
  const b = { check: 'bestanden', doel: 'ci-web', ernst: 'kritiek' as const, titel: 'Openbaar: <script>alert(1)</script>', detail: 'test', bewijs: '/.env → 200' };
  return {
    gestartOp: new Date().toISOString(),
    klaarOp: new Date().toISOString(),
    scopeSha256: 'b'.repeat(64),
    omgevingen: ['ci'],
    doelen: [{ doel: 'ci-web', url: 'http://localhost:3000', omgeving: 'ci', checks: [{ id: 'bestanden', status: 'bevindingen' }] }],
    bevindingen: [{ ...b, vingerafdruk: vingerafdruk(b) }],
    log: [{ at: new Date().toISOString(), doel: 'ci-web', methode: 'GET', url: '/.env', status: 200, ms: 4 }],
    telling: { kritiek: 1, hoog: 0, middel: 0, laag: 0, info: 0 },
  };
}

describe.skipIf(!hasDb)('cockpit: beveiligingstest', () => {
  let h: Awaited<ReturnType<typeof cockpitHarness>>;
  let runId: string;
  const fp = () => ronde().bevindingen[0]!.vingerafdruk;

  beforeAll(async () => {
    h = await cockpitHarness();
    runId = (await slaRondeOp(h.p.pool, ronde(), 'ci')).runId;
  });
  afterAll(async () => h?.close());

  it('toont open bevindingen en het verzoeklog, met geëscapete tekst', async () => {
    const lezer = await h.login('lezer@qbicle.test', 'lezer');
    const page = await (await h.get('/beveiliging', lezer)).text();
    expect(page).toContain('Open bevindingen');
    expect(page).toContain('&lt;script&gt;');
    expect(page).not.toContain('<script>alert(1)</script>');
    expect(page).not.toContain('/accepteren'); // lezer mag niet accepteren
    const log = await (await h.get(`/beveiliging/rondes/${runId}`, lezer)).text();
    expect(log).toContain('/.env');
  });

  it('accepteren: alleen beheerder, met reden en einddatum binnen 90 dagen', async () => {
    const support = await h.login('support@qbicle.test', 'support');
    const tot = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    expect((await h.post(`/api/beveiliging/${fp()}/accepteren`, { reden: 'tijdelijk', tot }, support)).status).toBe(403);
    const beheerder = await h.login('beheer@qbicle.test', 'beheerder');
    expect((await h.post(`/api/beveiliging/${fp()}/accepteren`, { reden: 'tijdelijk', tot: '2099-01-01' }, beheerder)).status).toBe(400);
    expect((await h.post(`/api/beveiliging/${fp()}/accepteren`, { reden: 'tijdelijk, fix in PR', tot }, beheerder)).status).toBe(200);
    const audit = await h.p.pool.query("SELECT 1 FROM audit_log WHERE action = 'ops.beveiliging_geaccepteerd'");
    expect(audit.rowCount).toBe(1);
  });

  it('zonder inloggen geen toegang', async () => {
    const r = await h.get('/beveiliging');
    expect(r.status).toBe(302);
  });
});
