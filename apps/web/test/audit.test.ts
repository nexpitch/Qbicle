import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { approveDeal, extractToken, listOrganizationsForUser, one } from '@qbicle/platform';
import { onthoudLezing, toestemmingNietVoor } from '../../../packages/platform/src/dealkluis.ts';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { loginAs } from '../../../packages/platform/test/support/users.ts';
import { fakeNet, healthyConfig } from '../../../packages/scanner/test/fake-net.ts';
import { drainDealQueue } from '../../../packages/worker/src/index.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';

describe.skipIf(!hasDb)('Qbicle Audit: eigen ingang', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  const post = (path: string, body: unknown, cookie?: string) =>
    web.request(path, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });

  beforeAll(async () => {
    p = await createTestPlatform();
    web = createWeb(p, { secureCookies: true, trustProxy: false });
  });
  afterAll(async () => {
    delete process.env.QBICLE_AUDIT_KLUIS;
    await p?.close();
  });

  it('startpagina met pakketten; de gewone aanmelding noemt Audit niet', async () => {
    const start = await (await web.request('/audit')).text();
    expect(start).toContain('Weet wat je digitaal koopt');
    expect(start).toContain('Quick Scan');
    expect(start).toContain('Op aanvraag');
    expect(await (await web.request('/aanmelden')).text()).not.toContain('Audit');
  });

  it('hele route: aanmelden, deal, betalen, scan, review, rapport, pdf, uitnodigen, verwijderen', async () => {
    expect((await post('/api/v1/audit/registratie', { email: 'koper@fonds.nl', organisatie: 'Fonds Noord', pakket: 'audit-quick', land: 'NL' })).status).toBe(202);
    const mail = p.mailer.last('koper@fonds.nl')!;
    const login = await post('/api/v1/auth/inloggen', { token: extractToken(mail.text, 'qbl_')! });
    const body = (await login.json()) as any;
    expect(body.registratie.product).toBe('audit');
    const account = body.registratie.organizationId as string;
    const cookie = login.headers.get('set-cookie')!.split(';')[0]!;

    // Het Audit-account staat nergens in de gewone klantomgeving.
    expect((await web.request(`/o/${account}/overzicht`, { headers: { cookie } })).status).toBe(404);
    expect(await listOrganizationsForUser(p, body.gebruiker.id)).toEqual([]);

    const nieuw = await (await web.request('/audit/nieuw', { headers: { cookie } })).text();
    expect(nieuw).toContain('Welke onderneming wil je laten doorlichten?');
    expect(nieuw).toContain('Geheimhouding');

    const zonderNda = await post('/api/v1/audit/deals', { account, pakket: 'audit-quick', codenaam: 'Project Eik', doelbedrijf: 'Doel BV', domeinen: ['doel.nl'] }, cookie);
    expect(zonderNda.status).toBe(400);
    const r = (await (await post('/api/v1/audit/deals', { account, pakket: 'audit-quick', codenaam: 'Project Eik', doelbedrijf: 'Doel BV', domeinen: ['doel.nl'], nda: 'on', bewaardagen: '90' }, cookie)).json()) as any;
    expect(r.betaalpagina).toBe(`${ORIGIN}/betalen/test/${r.betaling.id}`);
    const dealId = r.deal as string;
    expect(await (await web.request(`/audit/d/${dealId}`, { headers: { cookie } })).text()).toContain('Wacht op betaling');

    await post(`/api/v1/betalingen/${r.betaling.id}/test-uitkomst`, { uitkomst: 'betaald' }, cookie);
    const betaald = await (await web.request(`/betaling/${r.betaling.id}`, { headers: { cookie } })).text();
    expect(betaald).toContain('de scan is gestart');
    expect(betaald).toContain(`/audit/d/${dealId}`);
    expect(betaald).not.toContain('/overzicht');
    expect(await (await web.request(`/audit/d/${dealId}`, { headers: { cookie } })).text()).toContain('Domeinen gescand');

    const cfg = healthyConfig('doel.nl');
    await drainDealQueue({ pool: p.pool, net: fakeNet(cfg), workerId: 'test', timeoutMinutes: 1 });
    expect(await (await web.request(`/audit/d/${dealId}`, { headers: { cookie } })).text()).toContain('Wordt nagekeken');

    const staff = await loginAs(p, 'expert@qbicle.nl');
    await approveDeal(p, staff, dealId, null);
    const rapport = await (await web.request(`/audit/d/${dealId}`, { headers: { cookie } })).text();
    expect(rapport).toContain('Deal Risk Score');
    expect(rapport).toContain('Download voor de dataroom');
    expect(rapport).toContain('Niet gecontroleerd');
    expect(rapport).toContain('Due-diligencechecklist: IT en security');
    expect(rapport).toContain('Leveranciers die we van buitenaf zien');
    expect(rapport).toContain('geregeld in de kluis');
    expect(rapport).toContain('Factuur downloaden');
    const pdf = await web.request(`/audit/d/${dealId}/rapport.pdf`, { headers: { cookie } });
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    const bytes = Buffer.from(await pdf.arrayBuffer()).toString('latin1');
    expect(bytes.startsWith('%PDF-')).toBe(true);
    expect(bytes).toContain('Vertrouwelijk');
    const factuur = await web.request(`/audit/d/${dealId}/factuur.pdf`, { headers: { cookie } });
    expect(factuur.headers.get('content-type')).toBe('application/pdf');

    // Uitnodigen: de genodigde moet eerst de geheimhouding accepteren.
    expect((await post(`/api/v1/audit/deals/${dealId}/deelnemers`, { email: 'jurist@kantoor.nl', rol: 'meelezer' }, cookie)).status).toBe(201);
    const token = p.mailer.last('jurist@kantoor.nl')!.text.match(/token=(qbu_[A-Za-z0-9_-]+)/)![1]!;
    const j = await loginAs(p, 'jurist@kantoor.nl');
    const cookieName = cookie.split('=')[0]!;
    const jurist = `${cookieName}=${j.sessionToken}`;
    expect(((await (await post('/api/v1/audit/uitnodiging', { token }, jurist)).json()) as any).dealId).toBe(dealId);
    const nda = await (await web.request(`/audit/d/${dealId}`, { headers: { cookie: jurist } })).text();
    expect(nda).toContain('Eerst de geheimhouding');
    expect(nda).not.toContain('Doel BV');
    expect((await web.request(`/audit/d/${dealId}/rapport.pdf`, { headers: { cookie: jurist } })).status).toBe(302);
    expect((await post(`/api/v1/audit/deals/${dealId}/nda`, {}, jurist)).status).toBe(204);
    expect(await (await web.request(`/audit/d/${dealId}`, { headers: { cookie: jurist } })).text()).toContain('Doel BV');
    // De jurist is geen lid van het koperbedrijf: geen factuur.
    expect(await (await web.request(`/audit/d/${dealId}`, { headers: { cookie: jurist } })).text()).not.toContain('Factuur downloaden');

    // Zonder vlag QBICLE_AUDIT_KLUIS: geen vragenlijst, geen rol verkoper en geen bewijs.
    expect(rapport).not.toContain('Bewijs in de kluis');
    expect(rapport).not.toContain(`/audit/d/${dealId}/bewijs`);
    expect((await web.request(`/audit/d/${dealId}/bewijs`, { headers: { cookie } })).status).toBe(404);
    expect((await web.request(`/audit/d/${dealId}/vragenlijst`, { headers: { cookie } })).status).toBe(404);
    expect((await post(`/api/v1/audit/deals/${dealId}/deelnemers`, { email: 'dga@doel.nl', rol: 'verkoper' }, cookie)).status).toBe(409);
    expect((await post(`/api/v1/audit/deals/${dealId}/vragenlijst`, {}, cookie)).status).toBe(409);
    expect((await post(`/api/v1/audit/deals/${dealId}/koperplan`, {}, cookie)).status).toBe(409);
    // Rechten gaan vóór de grootte en vóór een uploadplek: eerst 409/404, nooit 413 of 503.
    expect((await post(`/api/v1/audit/deals/${dealId}/documenten`, { onderwerp: 'verzekering', bestand: 'A'.repeat(7_300_000) }, cookie)).status).toBe(409);
    expect((await post(`/api/v1/audit/deals/00000000-0000-4000-8000-000000000000/documenten`, { onderwerp: 'verzekering', bestand: 'A'.repeat(7_300_000) }, cookie)).status).toBe(404);
    process.env.QBICLE_AUDIT_KLUIS = 'aan';
    // Vóór de betaling geen bewijs in de kluis (anders is het gratis bestandsopslag).
    const statusNu = (await one<{ status: string }>(p.pool, 'SELECT status FROM deal WHERE id = $1', [dealId]))!.status;
    await p.pool.query(`UPDATE deal SET status = 'wacht_op_betaling' WHERE id = $1`, [dealId]);
    const onbetaald = await post(`/api/v1/audit/deals/${dealId}/documenten`, { onderwerp: 'verzekering', bestand: 'JVBERi0=' }, cookie);
    expect(onbetaald.status).toBe(409);
    expect(((await onbetaald.json()) as any).bericht).toContain('Na de betaling');
    await p.pool.query(`UPDATE deal SET status = $2 WHERE id = $1`, [dealId, statusNu]);

    // Vragenlijst: zonder antwoorden is alles "niet gecontroleerd".
    expect(await (await web.request(`/audit/d/${dealId}`, { headers: { cookie } })).text()).toContain('De verkoper heeft de vragenlijst nog niet ingediend');

    // De verkoper: vult alleen de vragenlijst in en ziet het rapport en het koperplan niet.
    expect((await post(`/api/v1/audit/deals/${dealId}/deelnemers`, { email: 'dga@doel.nl', rol: 'verkoper' }, cookie)).status).toBe(201);
    const vToken = p.mailer.last('dga@doel.nl')!.text.match(/token=(qbu_[A-Za-z0-9_-]+)/)![1]!;
    const vu = await loginAs(p, 'dga@doel.nl');
    const verkoper = `${cookieName}=${vu.sessionToken}`;
    await post('/api/v1/audit/uitnodiging', { token: vToken }, verkoper);
    expect((await post(`/api/v1/audit/deals/${dealId}/nda`, {}, verkoper)).status).toBe(204);
    const naarVragen = await web.request(`/audit/d/${dealId}`, { headers: { cookie: verkoper } });
    expect(naarVragen.headers.get('location')).toBe(`/audit/d/${dealId}/vragenlijst`);
    expect((await web.request(`/audit/d/${dealId}/rapport.pdf`, { headers: { cookie: verkoper } })).status).toBe(302);
    expect((await web.request(`/audit/d/${dealId}/deelnemers`, { headers: { cookie: verkoper } })).status).toBe(302);
    expect((await post(`/api/v1/audit/deals/${dealId}/koperplan`, { ambitie: 'volledig' }, verkoper)).status).toBe(403);

    expect((await post(`/api/v1/audit/deals/${dealId}/koperplan`, { ambitie: 'volledig', koper_kantoor: 'microsoft365', koper_kernsystemen: 'Exact' }, cookie)).status).toBe(200);
    const vragenVerkoper = await (await web.request(`/audit/d/${dealId}/vragenlijst`, { headers: { cookie: verkoper } })).text();
    expect(vragenVerkoper).toContain('Vragenlijst voor de verkoper');
    expect(vragenVerkoper).not.toContain('Plan van de koper');
    expect(vragenVerkoper).not.toContain('koper_kernsystemen');

    const antwoorden = {
      medewerkers: '25',
      kantoor: 'google',
      'beheer-updates': 'automatisch-rapport',
      'beheer-overzicht': 'lijst',
      'toegang-mfa': 'iedereen-mail',
      'backup-waar': 'andere-plek',
      'backup-test': 'nooit',
      'inc-verzekering': 'ja',
      app_1_naam: 'Klantportaal',
      app_1_soort: 'maatwerk',
      app_1_eigendom: 'onduidelijk',
      app_1_kenners: '1',
      app_1_documentatie: 'geen',
      app_1_update: 'jaar',
      app_2_naam: 'Exact Online',
      app_2_soort: 'saas',
      app_2_export: 'ja',
      app_2_overdraagbaar: 'ja',
      app_2_opzeg: '12',
    };
    expect((await post(`/api/v1/audit/deals/${dealId}/vragenlijst`, { ...antwoorden, actie: 'opslaan' }, verkoper)).status).toBe(200);
    // Opgeslagen maar niet ingediend: de koper ziet nog niets.
    expect(await (await web.request(`/audit/d/${dealId}`, { headers: { cookie } })).text()).toContain('nog niet ingediend');
    expect((await post(`/api/v1/audit/deals/${dealId}/vragenlijst`, { ...antwoorden, actie: 'indienen' }, verkoper)).status).toBe(200);
    // Meelezers vullen niets in, en na het indienen door de verkoper wijzigt de koperskant de antwoorden niet meer.
    expect((await post(`/api/v1/audit/deals/${dealId}/vragenlijst`, antwoorden, jurist)).status).toBe(403);
    expect((await post(`/api/v1/audit/deals/${dealId}/vragenlijst`, antwoorden, cookie)).status).toBe(403);
    const metVragen = await (await web.request(`/audit/d/${dealId}`, { headers: { cookie } })).text();
    expect(metVragen).toContain('Volwassenheid IT en organisatie');
    expect(metVragen).toContain('Software als bezit');
    expect(metVragen).toContain('Klantportaal');
    expect(metVragen).toContain('Last');
    expect(metVragen).toContain('Reken op 26 tot 52 weken');
    expect(metVragen).toContain('beantwoord door verkoper');
    const pdf2 = Buffer.from(await (await web.request(`/audit/d/${dealId}/rapport.pdf`, { headers: { cookie } })).arrayBuffer()).toString('latin1');
    expect(pdf2).toContain('Software als bezit');

    // Bewijs in de kluis: documenten, koppeling alleen-lezen (testomgeving) en bibliotheken.
    process.env.QBICLE_OSV = 'uit';
    const bewijsPagina = await (await web.request(`/audit/d/${dealId}/bewijs`, { headers: { cookie: verkoper } })).text();
    expect(bewijsPagina).toContain('Bewijs bij de antwoorden');
    expect(bewijsPagina).toContain('Toestemming geven (beheerder)');
    const pdfB64 = Buffer.from('%PDF-1.4\n% polis\n').toString('base64');
    const doc = await post(`/api/v1/audit/deals/${dealId}/documenten`, { onderwerp: 'verzekering', bestand: pdfB64, bestandnaam: 'polis cyber.pdf' }, verkoper);
    expect(doc.status).toBe(201);
    const docId = ((await doc.json()) as any).id as string;
    // Een programma met een pdf-naam, of een document met macro's, gaat niet de kluis in.
    expect((await post(`/api/v1/audit/deals/${dealId}/documenten`, { onderwerp: 'verzekering', bestand: Buffer.from('MZ\x90\x00').toString('base64'), bestandnaam: 'polis.pdf' }, verkoper)).status).toBe(400);
    expect((await post(`/api/v1/audit/deals/${dealId}/documenten`, { onderwerp: 'verzekering', bestand: Buffer.from('PK\x03\x04').toString('base64'), bestandnaam: 'x.docm' }, verkoper)).status).toBe(400);
    // Meelezers voegen niets toe en verwijderen niets, maar downloaden wel (en dat komt in het logboek).
    expect((await post(`/api/v1/audit/deals/${dealId}/documenten`, { onderwerp: 'verzekering', bestand: pdfB64, bestandnaam: 'a.pdf' }, jurist)).status).toBe(403);
    expect((await web.request(`/api/v1/audit/deals/${dealId}/documenten/${docId}`, { method: 'DELETE', headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: jurist } })).status).toBe(403);
    const dl = await web.request(`/audit/d/${dealId}/documenten/${docId}`, { headers: { cookie: jurist } });
    expect(dl.status).toBe(200);
    expect(dl.headers.get('content-disposition')).toBe('attachment; filename="polis cyber.pdf"');
    expect(dl.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await dl.arrayBuffer()).toString('latin1')).toContain('%PDF-1.4');
    expect(await one(p.pool, `SELECT 1 FROM audit_log WHERE action = 'deal.document_gedownload' AND subject = $1`, [dealId])).toBeTruthy();

    // Microsoft 365: de toestemmingslink is gebonden aan deal én gebruiker.
    const m365Link = bewijsPagina.match(/href="(\/audit\/koppeling\/microsoft365\/terug\?[^"]+)"/)![1]!.replace(/&amp;/g, '&');
    expect((await web.request(m365Link, { headers: { cookie: jurist } })).headers.get('location')).toBe('/audit');
    const terug = await web.request(m365Link, { headers: { cookie: verkoper } });
    expect(terug.headers.get('location')).toBe(`/audit/d/${dealId}/bewijs#koppeling`);
    const google = await post(`/api/v1/audit/deals/${dealId}/koppelingen/google`, { beheerder: 'beheer@doel.nl' }, verkoper);
    expect(google.status).toBe(200);
    expect((await post(`/api/v1/audit/deals/${dealId}/koppelingen/google`, { beheerder: 'beheer@doel.nl' }, jurist)).status).toBe(403);
    // Geen namen of mailadressen van medewerkers in de kluis.
    const opgeslagen = await one<{ c: string }>(p.pool, `SELECT string_agg(controles::text, ' ') AS c FROM deal_koppeling WHERE deal_id = $1`, [dealId]);
    expect(opgeslagen!.c).not.toMatch(/[a-z0-9.]+@[a-z0-9.]+\.[a-z]{2,}/i);

    const lock = { name: 'portaal', lockfileVersion: 3, packages: { '': { name: 'portaal' }, 'node_modules/express': { version: '4.17.1', license: 'MIT' }, 'node_modules/ghostscript-js': { version: '1.0.0', license: 'AGPL-3.0' } } };
    const bib = await post(`/api/v1/audit/deals/${dealId}/bibliotheken`, { applicatie: 'Klantportaal', bestand: Buffer.from(JSON.stringify(lock)).toString('base64'), bestandnaam: 'package-lock.json' }, verkoper);
    expect(bib.status).toBe(201);
    expect(((await bib.json()) as any).bericht).toContain('2 bibliotheken');
    // Geen vrije tekst (naam van de applicatie) in het logboek.
    expect(await one(p.pool, `SELECT 1 FROM audit_log WHERE subject = $1 AND detail::text LIKE '%Klantportaal%'`, [dealId])).toBeFalsy();
    expect((await post(`/api/v1/audit/deals/${dealId}/bibliotheken`, { applicatie: 'Klantportaal', bestand: Buffer.from('<?php echo 1;').toString('base64'), bestandnaam: 'index.php' }, verkoper)).status).toBe(400);

    const metBewijs = await (await web.request(`/audit/d/${dealId}`, { headers: { cookie } })).text();
    expect(metBewijs).toContain('Bewijs in de kluis');
    // Een nagebootste koppeling (testomgeving) telt niet mee als bewijs voor de antwoorden.
    expect(metBewijs).toContain('testomgeving, nagebootste gegevens, telt niet mee');
    expect(metBewijs).not.toContain('Antwoorden getoetst met de koppeling');
    // Na de oplevering aangeleverd: zichtbaar en gemarkeerd, maar telt niet mee in tegels en checklist.
    expect(metBewijs).toContain('na de oplevering aangeleverd, niet beoordeeld');
    expect(metBewijs).not.toContain('bewijs aangeleverd');
    expect(metBewijs).toContain('ghostscript-js (AGPL-3.0)');
    expect(metBewijs).toContain('polis cyber.pdf');
    const pdf3 = Buffer.from(await (await web.request(`/audit/d/${dealId}/rapport.pdf`, { headers: { cookie } })).arrayBuffer()).toString('latin1');
    expect(pdf3).toContain('Bewijs in de kluis');
    // De koperskant haalt geen bewijs van de verkoper weg; het rapport zegt wie wat aanleverde.
    expect((await web.request(`/api/v1/audit/deals/${dealId}/documenten/${docId}`, { method: 'DELETE', headers: { origin: ORIGIN, 'content-type': 'application/json', cookie } })).status).toBe(403);
    expect((await web.request(`/api/v1/audit/deals/${dealId}/koppelingen/google`, { method: 'DELETE', headers: { origin: ORIGIN, 'content-type': 'application/json', cookie } })).status).toBe(403);
    expect(metBewijs).toContain('dga@doel.nl (verkoper)');
    // De verkoper ziet niet wie er aan de koperskant meekijkt, en geen eigen stukken van de koper.
    const koperDoc = await post(`/api/v1/audit/deals/${dealId}/documenten`, { onderwerp: 'verzekering', bestand: pdfB64, bestandnaam: 'notitie koper.pdf' }, cookie);
    expect(koperDoc.status).toBe(201);
    const koperDocId = ((await koperDoc.json()) as any).id as string;
    // Ook met het id downloadt de verkoper het document van de koper niet.
    expect((await web.request(`/audit/d/${dealId}/documenten/${koperDocId}`, { headers: { cookie: verkoper } })).status).toBe(404);
    expect((await web.request(`/audit/d/${dealId}/documenten/${docId}`, { headers: { cookie: verkoper } })).status).toBe(200);
    // De koperskant overschrijft de koppeling van de verkoper niet.
    expect((await post(`/api/v1/audit/deals/${dealId}/koppelingen/google`, { beheerder: 'beheer@doel.nl' }, cookie)).status).toBe(403);
    // Te grote aanvraag: geweigerd voordat we hem lezen.
    expect((await post(`/api/v1/audit/deals/${dealId}/documenten`, { onderwerp: 'verzekering', bestand: 'A'.repeat(7_300_000) }, verkoper)).status).toBe(413);
    const verkoperZiet = await (await web.request(`/audit/d/${dealId}/bewijs`, { headers: { cookie: verkoper } })).text();
    expect(verkoperZiet).toContain('polis cyber.pdf');
    expect(verkoperZiet).not.toContain('notitie koper.pdf');
    expect(verkoperZiet).not.toContain('koper@fonds.nl');
    expect(verkoperZiet).not.toContain('jurist@kantoor.nl');
    expect(await (await web.request(`/audit/d/${dealId}/bewijs`, { headers: { cookie } })).text()).toContain('notitie koper.pdf');
    // De verkoper ziet de deelnemers en voortgang van de koperskant ook via de API niet.
    expect((await web.request(`/api/v1/audit/deals/${dealId}/voortgang`, { headers: { cookie: verkoper } })).status).toBe(403);

    // Echte koppeling: pas na het TXT-record op een dealdomein (eigendomsbewijs).
    Object.assign(process.env, { QBICLE_AUDIT_ECHTE_KOPPELINGEN: 'aan', QBICLE_ECHTE_KOPPELINGEN: 'google-workspace', QBICLE_AUDIT_GOOGLE_SLEUTEL: '{"type":"geen"}' });
    try {
      // Een echte koppeling start alleen de verkoper, nooit de koperskant.
      expect((await post(`/api/v1/audit/deals/${dealId}/koppelingen/google`, { beheerder: 'beheer@doel.nl' }, cookie)).status).toBe(403);
      const zonderTxt = await post(`/api/v1/audit/deals/${dealId}/koppelingen/google`, { beheerder: 'beheer@doel.nl' }, verkoper);
      expect(zonderTxt.status).toBe(409);
      expect(((await zonderTxt.json()) as any).bericht).toContain('TXT-record');
      // Ook een mislukte eigendomscontrole staat in het logboek (en telt mee in de limiet per uur).
      expect(await one(p.pool, `SELECT 1 FROM audit_log WHERE action = 'deal.koppeling_mislukt' AND subject = $1 AND detail->>'reden' = 'geen eigendomsbewijs'`, [dealId])).toBeTruthy();
      const stap = await (await web.request(`/audit/d/${dealId}/bewijs`, { headers: { cookie: verkoper } })).text();
      const waarde = stap.match(/qbicle=[0-9a-f]{32}/)![0];
      expect(stap).toContain('_qbicle-verificatie.doel.nl');
      p.dns.set('_qbicle-verificatie.doel.nl', [waarde]);
      // Geen orakel: een beheerder van een ander bedrijf proberen we niet eens.
      const ander = await post(`/api/v1/audit/deals/${dealId}/koppelingen/google`, { beheerder: 'beheer@ander.nl' }, verkoper);
      expect(ander.status).toBe(400);
      // Met record komen we langs het bewijs; daarna faalt hier de (nep)sleutel, dus "niet gelukt", geen gegevens.
      expect((await post(`/api/v1/audit/deals/${dealId}/koppelingen/google`, { beheerder: 'beheer@doel.nl' }, verkoper)).status).toBe(422);
      // Van de beheerder bewaren we alleen het domein, nooit het mailadres.
      expect(JSON.stringify((await p.pool.query(`SELECT tenant FROM deal_koppeling WHERE deal_id = $1`, [dealId])).rows)).not.toContain('beheer@');
      // Tegelijk binnenkomende pogingen tellen ook mee: nooit meer dan 10 aanvragen per uur.
      const tegelijk = await Promise.all(Array.from({ length: 12 }, () => post(`/api/v1/audit/deals/${dealId}/koppelingen/google`, { beheerder: 'beheer@doel.nl' }, verkoper)));
      expect(tegelijk.filter((r) => r.status === 409).length).toBeGreaterThanOrEqual(2);
      expect((await one<{ n: number }>(p.pool, `SELECT count(*)::int AS n FROM audit_log WHERE action = 'deal.koppeling_aanvraag' AND subject = $1`, [dealId]))!.n).toBeLessThanOrEqual(10);
      // Een mislukte poging overschrijft de eerder gelezen uitkomst niet.
      expect((await one<{ status: string }>(p.pool, `SELECT status FROM deal_koppeling WHERE deal_id = $1 AND bron = 'google'`, [dealId]))!.status).toBe('gelezen');
    } finally {
      for (const k of ['QBICLE_AUDIT_ECHTE_KOPPELINGEN', 'QBICLE_ECHTE_KOPPELINGEN', 'QBICLE_AUDIT_GOOGLE_SLEUTEL']) delete process.env[k];
    }
    // Toestemming per deal: een echte lezing van dezelfde tenant in een andere deal schuift de grens op, de eigen deal niet.
    const aangemaakt = new Date(Date.now() - 86_400_000);
    const tenantX = 'aaaaaaaa-2222-4333-8444-555555555555';
    expect((await toestemmingNietVoor(p.pool, 'microsoft365', [tenantX], dealId, aangemaakt)).getTime()).toBe(aangemaakt.getTime());
    await onthoudLezing(p.pool, 'microsoft365', [tenantX], '00000000-0000-4000-8000-0000000000aa');
    await onthoudLezing(p.pool, 'google', ['doel.nl'], dealId);
    // Alleen HMAC's: geen tenant, domein of deal leesbaar in de database.
    const ruweLezing = JSON.stringify((await p.pool.query('SELECT * FROM kluis_lezing')).rows);
    for (const x of [tenantX, 'doel.nl', dealId]) expect(ruweLezing).not.toContain(x);
    expect((await toestemmingNietVoor(p.pool, 'microsoft365', [tenantX.toUpperCase()], dealId, aangemaakt)).getTime()).toBeGreaterThan(aangemaakt.getTime());
    expect((await toestemmingNietVoor(p.pool, 'google', ['doel.nl'], dealId, aangemaakt)).getTime()).toBe(aangemaakt.getTime());
    // De verkoper ziet niet hoe ver de koperskant is.
    const lijstVerkoper = await (await web.request('/audit', { headers: { cookie: verkoper } })).text();
    expect(lijstVerkoper).toContain('Vragenlijst voor de verkoper');
    expect(lijstVerkoper).not.toContain('wordt verwijderd op');
    // Haalt de koper de verkoper uit de deal, dan blijft zichtbaar wat van de verkoper kwam.
    expect((await web.request(`/api/v1/audit/deals/${dealId}/deelnemers/${vu.userId}`, { method: 'DELETE', headers: { origin: ORIGIN, 'content-type': 'application/json', cookie } })).status).toBe(204);
    const naVertrek = await (await web.request(`/audit/d/${dealId}`, { headers: { cookie } })).text();
    expect(naVertrek).toContain('dga@doel.nl (verkoper)');
    expect((await post(`/api/v1/audit/deals/${dealId}/vragenlijst`, antwoorden, cookie)).status).toBe(403);
    // Een koppeling van iemand die geen deelnemer meer is, mag de koperskant verversen (en dat telt mee als vervangen).
    expect((await post(`/api/v1/audit/deals/${dealId}/koppelingen/google`, { beheerder: 'beheer@doel.nl' }, cookie)).status).toBe(200);
    expect(await one(p.pool, `SELECT 1 FROM audit_log WHERE action = 'deal.koppeling_vervangen' AND subject = $1`, [dealId])).toBeTruthy();
    expect((await web.request(`/api/v1/audit/deals/${dealId}/koppelingen/google`, { method: 'DELETE', headers: { origin: ORIGIN, 'content-type': 'application/json', cookie } })).status).toBe(204);
    delete process.env.QBICLE_OSV;

    const deelnemers = await (await web.request(`/audit/d/${dealId}/deelnemers`, { headers: { cookie } })).text();
    expect(deelnemers).toContain('jurist@kantoor.nl');
    expect((await post(`/api/v1/audit/deals/${dealId}/verwijderen`, { bevestiging: 'nee' }, cookie)).status).toBe(400);
    expect((await post(`/api/v1/audit/deals/${dealId}/verwijderen`, { bevestiging: 'verwijder' }, cookie)).status).toBe(204);
    expect((await web.request(`/audit/d/${dealId}`, { headers: { cookie } })).status).toBe(404);
  });
});

describe.skipIf(!hasDb)('Qbicle Audit op een eigen subdomein', () => {
  let p: TestPlatform;
  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => p?.close());

  it('op het gewone adres verwijst /audit door; op het subdomein alleen de Audit-ingang', async () => {
    const web = createWeb({ ...p, config: { ...p.config, auditOrigin: 'https://audit.qbicle.test' } }, { secureCookies: true, trustProxy: false });
    const viaApp = await web.request('https://app.qbicle.test/audit/nieuw', { headers: { host: 'app.qbicle.test' } });
    expect(viaApp.headers.get('location')).toBe('https://audit.qbicle.test/audit/nieuw');
    const opAudit = await web.request('https://audit.qbicle.test/aanmelden', { headers: { host: 'audit.qbicle.test' } });
    expect(opAudit.headers.get('location')).toBe('/audit');
    expect((await web.request('https://audit.qbicle.test/audit', { headers: { host: 'audit.qbicle.test' } })).status).toBe(200);
    // De API accepteert aanvragen vanaf het subdomein.
    const reg = await web.request('https://audit.qbicle.test/api/v1/audit/registratie', {
      method: 'POST',
      headers: { host: 'audit.qbicle.test', origin: 'https://audit.qbicle.test', 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'a@b.nl', organisatie: 'A', pakket: 'audit-quick' }),
    });
    expect(reg.status).toBe(202);
    expect(p.mailer.last('a@b.nl')!.text).toContain('https://audit.qbicle.test/audit/inloggen/bevestigen#token=');
    // Terug van de betaalprovider op het gewone adres: een Audit-betaling gaat naar het subdomein.
    const pay = await one<{ id: string }>(
      p.pool,
      `INSERT INTO organization (name, kind) VALUES ('X', 'audit') RETURNING id`,
    ).then(async (o) => {
      const ao = await one<{ id: string }>(p.pool, `INSERT INTO audit_order (organization_id, package, price_cents, target_name, status) VALUES ($1, 'audit-quick', 125000, 'P', 'wacht_op_betaling') RETURNING id`, [o!.id]);
      return one<{ id: string }>(p.pool, `INSERT INTO payment (organization_id, audit_order_id, description, amount_excl_cents, vat_cents, amount_incl_cents, status, provider) VALUES ($1, $2, 'x', 1, 0, 1, 'open', 'nep') RETURNING id`, [o!.id, ao!.id]);
    });
    const terug = await web.request(`https://app.qbicle.test/betaling/${pay!.id}`, { headers: { host: 'app.qbicle.test' } });
    expect(terug.headers.get('location')).toBe(`https://audit.qbicle.test/betaling/${pay!.id}`);
  });
});
