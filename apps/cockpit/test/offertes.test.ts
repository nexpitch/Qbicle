import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasDb } from '../../../packages/platform/test/support/db.ts';
import { cockpitHarness } from './support.ts';

describe.skipIf(!hasDb)('cockpit: offerte-aanvragen', () => {
  let h: Awaited<ReturnType<typeof cockpitHarness>>;
  let admin: string;
  let lezer: string;
  let id: string;

  beforeAll(async () => {
    h = await cockpitHarness();
    id = (
      await h.p.pool.query(
        `INSERT INTO offerte_aanvraag (naam, bedrijf, email, telefoon, domeinen, voorkeur, toelichting, privacy_versie)
         VALUES ('Anna de Groot', 'Groot Holding BV', 'anna@grootholding.nl', '06 1234 5678', 25, 'gesprek', '<script>x</script>', 'test') RETURNING id::text`,
      )
    ).rows[0].id;
    admin = await h.login('beheer@qbicle.test', 'beheerder');
    lezer = await h.login('lezer@qbicle.test', 'lezer');
  });
  afterAll(async () => h?.close());

  it('lijst en detail, met mail- en tel:-links; ingevoerde tekst wordt niet als HTML uitgevoerd', async () => {
    const lijst = await (await h.get('/offertes', admin)).text();
    expect(lijst).toContain('Offerte-aanvragen');
    expect(lijst).toContain('Groot Holding BV');
    expect(lijst).toContain('Eerst gesprek');
    const detail = await (await h.get(`/offertes/${id}`, admin)).text();
    expect(detail).toContain('mailto:anna@grootholding.nl');
    expect(detail).toContain('tel:0612345678');
    expect(detail).not.toContain('<script>x</script>');
    expect(detail).toContain('&lt;script&gt;');
    expect((await h.get('/offertes/33333333-3333-4333-8333-333333333333', admin)).status).toBe(404);
  });

  it('status en notitie bijwerken; lezer mag niet', async () => {
    expect((await h.post(`/api/offertes/${id}`, { status: 'contact', notitie: 'Gebeld, afspraak 9 dec' }, lezer)).status).toBe(403);
    expect((await h.post(`/api/offertes/${id}`, { status: 'contact', notitie: 'Gebeld, afspraak 9 dec' }, admin)).status).toBe(200);
    const r = (await h.p.pool.query('SELECT status, notitie, behandeld_door FROM offerte_aanvraag WHERE id = $1', [id])).rows[0];
    expect(r).toMatchObject({ status: 'contact', notitie: 'Gebeld, afspraak 9 dec' });
    expect(r.behandeld_door).toBeTruthy();
    expect(await (await h.get(`/offertes/${id}`, admin)).text()).toContain('beheer@qbicle.test');
  });

  it('afgesloten aanvragen staan alleen onder Alle', async () => {
    await h.post(`/api/offertes/${id}`, { status: 'geen_match' }, admin);
    expect(await (await h.get('/offertes', admin)).text()).not.toContain('Groot Holding BV');
    expect(await (await h.get('/offertes?filter=alle', admin)).text()).toContain('Groot Holding BV');
  });

  it('verwijderen haalt alle gegevens weg', async () => {
    expect((await h.post(`/api/offertes/${id}/verwijderen`, {}, lezer)).status).toBe(403);
    expect((await h.post(`/api/offertes/${id}/verwijderen`, {}, admin)).status).toBe(200);
    expect((await h.p.pool.query('SELECT 1 FROM offerte_aanvraag WHERE id = $1', [id])).rowCount).toBe(0);
    const log = (await h.p.pool.query(`SELECT action FROM audit_log WHERE subject = $1 ORDER BY at`, [id])).rows.map((r) => r.action);
    expect(log).toContain('offerte.verwijderd');
  });
});
