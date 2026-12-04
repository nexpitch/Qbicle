import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDomain,
  afmeldenWebsiteContact,
  bevestigWebsiteContact,
  createOrganization,
  getWebsiteMelding,
  many,
  one,
  setContact,
  setWebsiteMelding,
  testWebsiteMelding,
  verifyDomainByDns,
} from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../platform/test/support/db.ts';
import { loginAs } from '../../platform/test/support/users.ts';
import { controleerBereikbaar, runBereikbaarheid } from '../src/bereikbaarheid.ts';
import { meldWebsiteGebeurtenis, verwerkMeting } from '../src/websitemelding.ts';
import type { WorkerContext } from '../src/worker.ts';

/**
 * Mail als je website plat ligt of traag is (vlag QBICLE_WEBSITE_MELDING): de hele keten van meting tot mail,
 * met een nagemaakte website en klok. Ontwerp: https://claude.ai/artifact/U7YWSebPanrPuXoM9SRrxy
 */
describe.skipIf(!hasDb)('mail bij websitestoring', () => {
  let p: TestPlatform;
  let org: string;
  let asset: string;
  let anna: Awaited<ReturnType<typeof loginAs>>;
  const omgeving = { ...process.env };
  const stand = { alles: true, orgs: [] };
  // De website en ons eigen internet (controleadressen) los te zetten.
  let site = 200;
  let eigen = 204;
  const f = (async (url: string | URL) => new Response(null, { status: String(url).includes('bakkerij.nl') ? site : eigen })) as unknown as typeof fetch;
  let ctx: WorkerContext;
  const t0 = new Date('2026-12-03T09:00:00Z').getTime();
  const om = (min: number) => new Date(t0 + min * 60_000);
  const ronde = (min: number) => runBereikbaarheid(ctx, { fetch: f, now: om(min), stand });
  const mails = () => p.mailer.sent.filter((m) => m.tag === 'qbicle-websitemelding');

  beforeAll(async () => {
    p = await createTestPlatform();
    process.env.QBICLE_WEBSITE_MELDING = 'aan';
  });
  afterAll(async () => {
    process.env = omgeving;
    await p?.close();
  });
  beforeEach(async () => {
    await p.pool.query('TRUNCATE organization, app_user, system_error, rate_limit_hit CASCADE');
    p.mailer.sent.length = 0;
    site = 200;
    eigen = 204;
    anna = await loginAs(p, 'anna@bakkerij.nl');
    org = (await createOrganization(p, anna, { name: 'Bakkerij Jansen', kind: 'klant' })).id;
    const d = await addDomain(p, anna, org, { name: 'bakkerij.nl' });
    p.dns.set('_qbicle-verificatie.bakkerij.nl', [d.instructions.dns.value]);
    expect((await verifyDomainByDns(p, anna, org, d.id)).verified).toBe(true);
    await p.pool.query(`INSERT INTO subscription (organization_id, plan, billing_interval, monthly_price_cents, status) VALUES ($1, 'mkb', 'jaar', 4900, 'actief')`, [org]);
    asset = (await one<{ id: string }>(
      p.pool,
      `INSERT INTO asset (organization_id, domain_id, type, value, source, visibility, last_seen) VALUES ($1, $2, 'website', 'https://www.bakkerij.nl', 'dns', 'primair', $3) RETURNING id`,
      [org, d.id, om(0)],
    ))!.id;
    ctx = { pool: p.pool, mailer: p.mailer, appOrigin: 'https://app.qbicle.test' } as unknown as WorkerContext;
    p.mailer.sent.length = 0;
  });

  it('plat: na een minuut opnieuw, dan één mail; weer in orde pas na drie goede metingen', async () => {
    site = 503;
    expect(await ronde(0)).toMatchObject({ gecontroleerd: 1, neer: 1, gemeld: 0 });
    expect(mails()).toHaveLength(0);
    expect(await ronde(0.5)).toMatchObject({ gecontroleerd: 0 }); // herhaling pas na ruim een halve minuut
    expect(await ronde(1)).toMatchObject({ gecontroleerd: 1, gemeld: 1 });
    expect(mails().map((m) => m.subject)).toEqual(['Belangrijk: www.bakkerij.nl is niet bereikbaar']);
    expect(mails()[0]!.opmaak?.kop).toBe('www.bakkerij.nl is sinds 10:00 niet te openen.');
    expect(await ronde(6)).toMatchObject({ gecontroleerd: 1, gemeld: 0 }); // nog steeds plat: geen tweede mail

    site = 200;
    await ronde(11);
    await ronde(16);
    expect(mails()).toHaveLength(1);
    await ronde(21);
    expect(mails().map((m) => m.subject)).toEqual(['Belangrijk: www.bakkerij.nl is niet bereikbaar', 'www.bakkerij.nl werkt weer']);
    expect(mails()[1]!.opmaak?.kop).toBe('www.bakkerij.nl is sinds 10:11 weer bereikbaar. Hij lag 11 minuten plat (10:00 tot 10:11).');
    const sig = await many<{ feit: string; status: string }>(p.pool, `SELECT feit, status FROM bewaking_signaal WHERE organization_id = $1`, [org]);
    expect(sig).toEqual([{ feit: 'web.bereikbaar', status: 'vanzelf_hersteld' }]);
  });

  it('flapperen: hapert de website tussendoor, dan geen nieuwe mail; terug binnen een uur na herstel is dezelfde storing', async () => {
    site = 503;
    await ronde(0);
    await ronde(1); // mail 1
    site = 200;
    await ronde(6);
    site = 503;
    await ronde(11); // één keer goed, dan weer mis: geen nieuwe mail
    await ronde(12);
    site = 200;
    await ronde(17);
    await ronde(22);
    await ronde(27); // herstel na drie goede
    expect(mails().map((m) => m.subject)).toEqual(['Belangrijk: www.bakkerij.nl is niet bereikbaar', 'www.bakkerij.nl werkt weer']);
    // Binnen een uur weer weg: dezelfde storing, met een mail "opnieuw".
    site = 503;
    await ronde(40);
    await ronde(41);
    expect(mails().at(-1)!.subject).toBe('Belangrijk: www.bakkerij.nl is opnieuw niet bereikbaar');
    const st = await many<{ haperingen: number }>(p.pool, `SELECT haperingen FROM website_storing WHERE asset_id = $1`, [asset]);
    expect(st).toEqual([{ haperingen: 2 }]);
  });

  it('ligt het aan ons (eigen internet stuk), dan geen storing en geen mail, wel een melding in de cockpit', async () => {
    site = 503;
    eigen = 503;
    await ronde(0);
    await ronde(1);
    await ronde(6);
    expect(mails()).toHaveLength(0);
    expect(await one(p.pool, `SELECT 1 FROM website_storing`)).toBeUndefined();
    expect((await one<{ message: string }>(p.pool, `SELECT message FROM system_error WHERE fingerprint = 'bereikbaarheid:eigen-fout'`))!.message).toContain('eigen internet');
  });

  it('schakelaar uit: geen mail, wel de storing in de lijst', async () => {
    await setWebsiteMelding(p, anna, org, { aan: ['traag'], ontvangers: [`u:${anna.userId}`] });
    site = 503;
    await ronde(0);
    await ronde(1);
    expect(mails()).toHaveLength(0);
    const info = await getWebsiteMelding(p, anna.userId, org);
    expect(info).toMatchObject({ plat: false, traag: true, storingen: [expect.objectContaining({ host: 'www.bakkerij.nl', soort: 'plat' })] });
  });

  it('per website uitgezet: geen mail', async () => {
    await setWebsiteMelding(p, anna, org, { aan: ['plat', 'traag'], ontvangers: [`u:${anna.userId}`], bewaakt: [] });
    site = 503;
    await ronde(0);
    await ronde(1);
    expect(mails()).toHaveLength(0);
  });

  it('contactpersoon: eerst bevestigen, dan meldingen met afmeldlink; na afmelden niets meer', async () => {
    await setContact(p, anna, org, 'technisch', { naam: 'Pixelwerk', email: 'support@pixelwerk.nl' });
    const info0 = await getWebsiteMelding(p, anna.userId, org);
    const contact = info0.ontvangers.find((o) => o.extern)!;
    expect(info0.ontvangers.find((o) => !o.extern)).toMatchObject({ gekozen: true, wat: 'Eigenaar' }); // standaard eigenaren en beheerders
    const r = await setWebsiteMelding(p, anna, org, { aan: ['plat', 'traag'], ontvangers: [`u:${anna.userId}`, contact.sleutel] });
    expect(r.bericht).toBe('Opgeslagen. De contactpersoon krijgt eerst een mail om te bevestigen.');
    const uitnodiging = p.mailer.last('support@pixelwerk.nl')!;
    // Geen vrije tekst van de klant in de mail (geen organisatienaam), wel het bevestigde domein en een afmeldlink.
    expect(uitnodiging.subject).toBe('Wil je een mail krijgen als een website plat ligt?');
    expect(uitnodiging.text).not.toContain('Bakkerij Jansen');
    expect(uitnodiging.text).toContain('De eigenaar van bakkerij.nl');
    expect(uitnodiging.text).toMatch(/\/meldingen\/website\/afmelden\/[A-Za-z0-9_-]{20,}/);
    expect(uitnodiging.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    const code = uitnodiging.text.match(/\/meldingen\/website\/bevestigen\/([A-Za-z0-9_-]+)/)![1]!;
    // Nog een keer opslaan: geen tweede uitnodiging zolang de link geldig is.
    await setWebsiteMelding(p, anna, org, { aan: ['plat', 'traag'], ontvangers: [`u:${anna.userId}`, contact.sleutel] });
    expect(p.mailer.sent.filter((m) => m.to === 'support@pixelwerk.nl')).toHaveLength(1);

    p.mailer.sent.length = 0;
    site = 503;
    await ronde(0);
    await ronde(1);
    expect(mails().map((m) => m.to)).toEqual([anna.email]); // nog niet bevestigd: alleen Anna
    site = 200;
    await ronde(6);
    await ronde(11);
    await ronde(16);

    expect(await bevestigWebsiteContact(p, code)).toEqual({ organisatie: 'Bakkerij Jansen' });
    expect(await bevestigWebsiteContact(p, code)).toBeNull(); // maar één keer
    p.mailer.sent.length = 0;
    site = 503;
    await ronde(120);
    await ronde(121);
    const naarContact = mails().find((m) => m.to === 'support@pixelwerk.nl')!;
    expect(naarContact.opmaak?.afmelden).toMatch(/^https:\/\/app\.qbicle\.test\/meldingen\/website\/afmelden\/[A-Za-z0-9_-]{20,}$/);
    expect(naarContact.headers?.['List-Unsubscribe']).toContain('/meldingen/website/afmelden/');
    expect(naarContact.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(mails().find((m) => m.to === anna.email)!.opmaak?.afmelden).toBeUndefined();
    // Aan een contactpersoon: de website, niet de organisatienaam (vrije tekst van de klant).
    expect(JSON.stringify(naarContact)).not.toContain('Bakkerij Jansen');
    expect(JSON.stringify(mails().find((m) => m.to === anna.email))).toContain('Bakkerij Jansen');

    const afmeld = naarContact.opmaak!.afmelden!.split('/').at(-1)!;
    expect(await afmeldenWebsiteContact(p, afmeld)).toEqual({ organisatie: 'Bakkerij Jansen' });
    const info = await getWebsiteMelding(p, anna.userId, org);
    expect(info.ontvangers.find((o) => o.extern)).toMatchObject({ status: 'afgemeld' });
    // Afgemeld: geen nieuwe uitnodiging bij opslaan.
    p.mailer.sent.length = 0;
    await setWebsiteMelding(p, anna, org, { aan: ['plat', 'traag'], ontvangers: [`u:${anna.userId}`, contact.sleutel] });
    expect(p.mailer.sent.filter((m) => m.to === 'support@pixelwerk.nl')).toHaveLength(0);
    // Testmail: alleen naar collega's die nu meldingen krijgen.
    expect(await testWebsiteMelding(p, anna, org)).toMatchObject({ verstuurd: 1 });
    expect(p.mailer.last()!.subject).toBe('Testmail: Belangrijk: www.bakkerij.nl is niet bereikbaar');

    // Blijvend afgemeld: adres wijzigen en weer terugzetten (A -> B -> A) geeft geen nieuwe uitnodiging.
    await setContact(p, anna, org, 'technisch', { naam: 'Pixelwerk', email: 'ander@pixelwerk.nl' });
    await setContact(p, anna, org, 'technisch', { naam: 'Pixelwerk', email: 'Support@Pixelwerk.nl' });
    p.mailer.sent.length = 0;
    await setWebsiteMelding(p, anna, org, { aan: ['plat', 'traag'], ontvangers: [`u:${anna.userId}`, contact.sleutel] });
    expect(p.mailer.sent.filter((m) => m.to.toLowerCase() === 'support@pixelwerk.nl')).toHaveLength(0);
    expect((await getWebsiteMelding(p, anna.userId, org)).ontvangers.find((o) => o.extern)).toMatchObject({ status: 'afgemeld' });
  });

  it('bevestigingsmail: niet zonder lopend abonnement, hooguit twee per adres, ook na adres wijzigen', async () => {
    await setContact(p, anna, org, 'technisch', { naam: 'Pixelwerk', email: 'support@pixelwerk.nl' });
    const contact = (await getWebsiteMelding(p, anna.userId, org)).ontvangers.find((o) => o.extern)!;
    const kies = () => setWebsiteMelding(p, anna, org, { aan: ['plat'], ontvangers: [`u:${anna.userId}`, contact.sleutel] });
    const naarContact = () => p.mailer.sent.filter((m) => m.to === 'support@pixelwerk.nl');

    await p.pool.query(`UPDATE subscription SET status = 'beeindigd' WHERE organization_id = $1`, [org]);
    expect((await kies()).bericht).toContain('pas een mail om te bevestigen als je abonnement of proefperiode loopt');
    expect(naarContact()).toHaveLength(0);
    await p.pool.query(`UPDATE subscription SET status = 'proef' WHERE organization_id = $1`, [org]);

    // Twee keer uitnodigen (link verlopen tussendoor), daarna niet meer tot het adres verandert.
    await kies();
    await p.pool.query(`UPDATE org_contact SET meldingen_token_verloopt = now() - interval '1 minute' WHERE organization_id = $1`, [org]);
    await kies();
    await p.pool.query(`UPDATE org_contact SET meldingen_token_verloopt = now() - interval '1 minute' WHERE organization_id = $1`, [org]);
    await kies();
    expect(naarContact()).toHaveLength(2);
    expect(naarContact()[0]!.naam).toBeNull(); // geen vrije tekst van de klant in de aanhef
    // Adres wijzigen en terugzetten telt gewoon mee: geen derde mail.
    await setContact(p, anna, org, 'technisch', { naam: 'Pixelwerk', email: 'ander@pixelwerk.nl' });
    await setContact(p, anna, org, 'technisch', { naam: 'Pixelwerk', email: 'support@pixelwerk.nl' });
    await kies();
    expect(naarContact()).toHaveLength(2);

  });

  it('afmelden kan met de link uit de bevestigingsmail, zonder te bevestigen', async () => {
    await setContact(p, anna, org, 'technisch', { naam: 'Pixelwerk', email: 'support@pixelwerk.nl' });
    const contact = (await getWebsiteMelding(p, anna.userId, org)).ontvangers.find((o) => o.extern)!;
    await setWebsiteMelding(p, anna, org, { aan: ['plat'], ontvangers: [`u:${anna.userId}`, contact.sleutel] });
    const tekst = p.mailer.last('support@pixelwerk.nl')!.text;
    const afmeld = tekst.match(/\/meldingen\/website\/afmelden\/([A-Za-z0-9_-]+)/)![1]!;
    expect(await afmeldenWebsiteContact(p, afmeld)).toEqual({ organisatie: 'Bakkerij Jansen' });
    const bevestig = tekst.match(/\/meldingen\/website\/bevestigen\/([A-Za-z0-9_-]+)/)![1]!;
    expect(await bevestigWebsiteContact(p, bevestig)).toBeNull();
  });

  it('zelfde adres bij twee soorten contactpersoon: één bevestigingsmail', async () => {
    await setContact(p, anna, org, 'technisch', { naam: 'Pixelwerk', email: 'support@pixelwerk.nl' });
    await setContact(p, anna, org, 'security', { naam: 'Pixelwerk', email: 'Support@pixelwerk.nl' });
    const ext = (await getWebsiteMelding(p, anna.userId, org)).ontvangers.filter((o) => o.extern).map((o) => o.sleutel);
    expect(ext).toHaveLength(2);
    await setWebsiteMelding(p, anna, org, { aan: ['plat'], ontvangers: [`u:${anna.userId}`, ...ext] });
    expect(p.mailer.sent.filter((m) => m.to.toLowerCase() === 'support@pixelwerk.nl')).toHaveLength(1);
  });

  it('meten alleen bij publieke adressen: intern adres = niet gecontroleerd, niet plat', async () => {
    expect(await controleerBereikbaar('http://127.0.0.1/')).toMatchObject({ ok: false, nietGecontroleerd: true });
    expect(await controleerBereikbaar('http://[::1]/')).toMatchObject({ nietGecontroleerd: true });
    expect(await controleerBereikbaar('http://localhost/')).toMatchObject({ nietGecontroleerd: true });
    // In de ronde: geen storing, niet als plat geteld, en pas na een uur weer aan de beurt.
    const intern = (async () => {
      throw Object.assign(new Error('fetch failed'), { cause: Object.assign(new Error('intern adres'), { code: 'EQBICLE_PRIVATE_ADDRESS' }) });
    }) as unknown as typeof fetch;
    expect(await runBereikbaarheid(ctx, { fetch: intern, now: om(0), stand })).toMatchObject({ gecontroleerd: 0, neer: 0 });
    expect(await runBereikbaarheid(ctx, { fetch: intern, now: om(5), stand })).toMatchObject({ gecontroleerd: 0 });
    expect(await one(p.pool, `SELECT 1 FROM website_niet_gecontroleerd WHERE asset_id = $1`, [asset])).toBeDefined();
    expect(await one(p.pool, `SELECT 1 FROM website_storing`)).toBeUndefined();
    expect(await ronde(61)).toMatchObject({ gecontroleerd: 1 });
  });

  it('testmail gaat niet naar contactpersonen buiten het bedrijf', async () => {
    await setContact(p, anna, org, 'technisch', { naam: 'Pixelwerk', email: 'support@pixelwerk.nl' });
    const contact = (await getWebsiteMelding(p, anna.userId, org)).ontvangers.find((o) => o.extern)!;
    await setWebsiteMelding(p, anna, org, { aan: ['plat'], ontvangers: [contact.sleutel] });
    const code = p.mailer.last('support@pixelwerk.nl')!.text.match(/\/meldingen\/website\/bevestigen\/([A-Za-z0-9_-]+)/)![1]!;
    await bevestigWebsiteContact(p, code);
    p.mailer.sent.length = 0;
    await expect(testWebsiteMelding(p, anna, org)).rejects.toThrow('alleen naar collega');
    expect(p.mailer.sent).toHaveLength(0);
  });

  it('mislukte mail: volgende ronde opnieuw proberen, ook de herstelmail; Teams en Slack niet dubbel', async () => {
    const echt = ctx;
    ctx = { ...echt, mailer: { send: async () => { throw new Error('mailer weg'); } } } as unknown as WorkerContext;
    site = 503;
    await ronde(0);
    await ronde(1); // storing, maar de mail mislukt
    ctx = echt;
    await ronde(2); // geen meting aan de beurt, wel de mail van de vorige ronde
    expect(mails().map((m) => m.subject)).toEqual(['Belangrijk: www.bakkerij.nl is niet bereikbaar']);
    await ronde(3);
    expect(mails()).toHaveLength(1); // niet nog eens

    site = 200;
    await ronde(6);
    await ronde(11);
    ctx = { ...echt, mailer: { send: async () => { throw new Error('mailer weg'); } } } as unknown as WorkerContext;
    await ronde(16); // hersteld, maar de herstelmail mislukt
    ctx = echt;
    await ronde(17);
    expect(mails().map((m) => m.subject)).toEqual(['Belangrijk: www.bakkerij.nl is niet bereikbaar', 'www.bakkerij.nl werkt weer']);
  });

  it('veel websites tegelijk plat terwijl ons internet werkt: eerst wachten, na drie rondes toch melden', async () => {
    // Negen extra websites van dezelfde klant, allemaal plat bij dezelfde hoster.
    const d = await one<{ id: string }>(p.pool, `SELECT domain_id AS id FROM asset WHERE id = $1`, [asset]);
    for (let k = 0; k < 9; k++) {
      await p.pool.query(
        `INSERT INTO asset (organization_id, domain_id, type, value, source, visibility, last_seen) VALUES ($1, $2, 'website', $3, 'dns', 'primair', $4)`,
        [org, d!.id, `https://s${k}.bakkerij.nl`, om(0)],
      );
    }
    site = 503;
    for (let m = 0; m < 3; m++) await ronde(m);
    expect(mails()).toHaveLength(0);
    expect(await one(p.pool, `SELECT 1 FROM website_storing`)).toBeUndefined();
    await ronde(3);
    await ronde(4);
    expect(mails().length).toBeGreaterThan(0);
  });

  it('ontvangers alleen uit de eigen organisatie, en minstens één als een schakelaar aan staat', async () => {
    await expect(setWebsiteMelding(p, anna, org, { aan: ['plat'], ontvangers: [] })).rejects.toThrow('Kies minstens één ontvanger');
    await expect(setWebsiteMelding(p, anna, org, { aan: ['plat'], ontvangers: ['u:11111111-2222-3333-4444-555555555555'] })).rejects.toThrow('Deze ontvanger kennen we niet');
    await expect(setWebsiteMelding(p, anna, org, { aan: ['plat'], ontvangers: ['x:abc'] })).rejects.toThrow('Deze ontvanger kennen we niet');
    const bob = await loginAs(p, 'bob@elders.nl');
    await expect(setWebsiteMelding(p, bob, org, { aan: [], ontvangers: [] })).rejects.toThrow();
  });

  it('vlag uit voor deze organisatie: instellingen niet beschikbaar', async () => {
    process.env.QBICLE_WEBSITE_MELDING = 'uit';
    try {
      await expect(getWebsiteMelding(p, anna.userId, org)).rejects.toThrow('binnenkort');
    } finally {
      process.env.QBICLE_WEBSITE_MELDING = 'aan';
    }
  });

  it('traag: eigen normaal, drie metingen op rij, dan één mail; weer snel na drie normale', async () => {
    // Twee weken geleden begonnen, normaal ongeveer 0,6 seconde.
    await p.pool.query(
      `INSERT INTO website_bereikbaarheid (asset_id, organization_id, laatst_at, ok, status, ms, sinds, eerste_at, teller_sinds) VALUES ($1, $2, $3, true, 200, 600, $3, $3, $3)`,
      [asset, org, om(-14 * 24 * 60)],
    );
    for (let h = 1; h <= 24; h++) {
      await p.pool.query(`INSERT INTO website_snelheid_uur (asset_id, uur, ms) VALUES ($1, date_trunc('hour', $2::timestamptz), '{550,600,650}')`, [asset, om(-h * 60)]);
    }
    const d = { assetId: asset, organizationId: org, url: 'https://www.bakkerij.nl' };
    const meet = async (min: number, ms: number) => {
      for (const g of await verwerkMeting(p.pool, d, { ok: true, status: 200, ms, fout: null }, om(min))) await meldWebsiteGebeurtenis(ctx, g, om(min));
    };
    await meet(0, 7200);
    await meet(5, 7100);
    expect(mails()).toHaveLength(0);
    await meet(10, 7300);
    expect(mails().map((m) => m.subject)).toEqual(['www.bakkerij.nl is erg traag']);
    expect(mails()[0]!.opmaak?.kop).toBe('De server van www.bakkerij.nl doet er 7,2 seconden over om te antwoorden. Normaal is dat 0,6 seconden.');
    await meet(15, 7000);
    expect(mails()).toHaveLength(1);
    await meet(20, 600);
    await meet(25, 650);
    await meet(30, 620);
    expect(mails().map((m) => m.subject)).toEqual(['www.bakkerij.nl is erg traag', 'www.bakkerij.nl is weer snel']);
    expect(await many(p.pool, `SELECT feit, status FROM bewaking_signaal WHERE asset_id = $1`, [asset])).toEqual([{ feit: 'web.traag', status: 'vanzelf_hersteld' }]);
  });

  it('hooguit 4 mails per website per dag, de rest de volgende ochtend in één samenvatting', async () => {
    // Elke storing begint meer dan een uur na het vorige herstel, dus telkens een nieuwe storing.
    for (let k = 0; k < 6; k++) {
      const b = k * 90;
      site = 503;
      await ronde(b);
      await ronde(b + 1);
      site = 200;
      await ronde(b + 6);
      await ronde(b + 11);
      await ronde(b + 16);
    }
    const plat = mails().filter((m) => m.subject.startsWith('Belangrijk'));
    expect(plat).toHaveLength(4);
    expect(mails().filter((m) => m.subject.endsWith('werkt weer'))).toHaveLength(4); // herstel alleen na een verstuurde storingsmail
    const overgeslagen = await one<{ n: number }>(p.pool, `SELECT count(*)::int AS n FROM website_melding_mail WHERE NOT verstuurd`);
    expect(overgeslagen!.n).toBe(2);
    // Volgende ochtend 08:00 (Nederlandse tijd = 07:00 UTC in december).
    p.mailer.sent.length = 0;
    await runBereikbaarheid(ctx, { fetch: f, now: new Date('2026-12-04T06:30:00Z'), stand });
    expect(mails()).toHaveLength(0); // nog voor achten
    await runBereikbaarheid(ctx, { fetch: f, now: new Date('2026-12-04T07:05:00Z'), stand });
    expect(mails().map((m) => m.subject)).toEqual(['www.bakkerij.nl haperde gisteren 6 keer']);
    await runBereikbaarheid(ctx, { fetch: f, now: new Date('2026-12-04T07:10:00Z'), stand });
    expect(mails()).toHaveLength(1); // maar één keer
  });

  it('samenvatting niet als beide schakelaars inmiddels uit staan', async () => {
    for (let k = 0; k < 6; k++) {
      const b = k * 90;
      site = 503;
      await ronde(b);
      await ronde(b + 1);
      site = 200;
      await ronde(b + 6);
      await ronde(b + 11);
      await ronde(b + 16);
    }
    await setWebsiteMelding(p, anna, org, { aan: [], ontvangers: [] });
    p.mailer.sent.length = 0;
    await runBereikbaarheid(ctx, { fetch: f, now: new Date('2026-12-04T07:05:00Z'), stand });
    expect(mails()).toHaveLength(0);
  });

  it('Business: elke minuut meten', async () => {
    await p.pool.query(`UPDATE subscription SET plan = 'business' WHERE organization_id = $1`, [org]);
    expect(await ronde(0)).toMatchObject({ gecontroleerd: 1 });
    expect(await ronde(1)).toMatchObject({ gecontroleerd: 1 });
    expect((await getWebsiteMelding(p, anna.userId, org)).minuten).toBe(1);
    await p.pool.query(`UPDATE subscription SET plan = 'mkb' WHERE organization_id = $1`, [org]);
    expect(await ronde(2)).toMatchObject({ gecontroleerd: 0 });
  });
});
