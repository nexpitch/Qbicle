/**
 * Offerte-aanvraag voor screenshots (alleen lokaal/test, nooit productie): testdatabase, web-app op 3082,
 * cockpit op 3182 met één voorbeeldaanvraag. Print de cockpit-cookie.
 *
 *   DATABASE_URL=postgres://... npx tsx scripts/offerte-demo.ts
 */
import { serve } from '@hono/node-server';
import { buildTemplate } from '../packages/platform/test/support/db.ts';
import { createWeb } from '../apps/web/src/app.tsx';
import { cockpitHarness } from '../apps/cockpit/test/support.ts';

await buildTemplate();
const h = await cockpitHarness();
const web = createWeb(h.p, { secureCookies: false, trustProxy: false });
await h.p.pool.query(
  `INSERT INTO offerte_aanvraag (naam, bedrijf, email, telefoon, domeinen, werkmaatschappijen, voorkeur, toelichting, privacy_versie)
   VALUES ('Anna de Groot', 'Groot Holding BV', 'anna@grootholding.nl', '06 1234 5678', 25, 4, 'gesprek', 'Vier werkmaatschappijen, elk met een eigen website en mail. Graag eerst een kort gesprek.', 'demo'),
          ('Pieter Jansen', 'Jansen Groep', 'pieter@jansengroep.nl', NULL, 14, 3, 'voorstel', NULL, 'demo')`,
);
const cookie = await h.login('beheer@qbicle.test', 'beheerder');
serve({ fetch: web.fetch, port: 3082 });
serve({ fetch: h.app.fetch, port: 3182 }, () => console.log(JSON.stringify({ cookie })));
