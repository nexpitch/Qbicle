/**
 * Partnerportaal met voorbeelddata voor screenshots (alleen lokaal/test, nooit productie): testdatabase,
 * één IT-partner (eigenaar met tweestapsverificatie) met drie klanten, één met voorbeelddata. Start de web-app
 * op poort 3082 en print partner-id + cookie.
 *
 *   DATABASE_URL=postgres://... QBICLE_DEMODATA=aan npx tsx scripts/partnerportaal-demo.ts
 */
import { randomBytes } from 'node:crypto';
import { serve } from '@hono/node-server';
import { authenticate, controleerMfaCode, createOrganization, klantToevoegen, kluisUitSleutels, seedDemoData, startMfaInstellen, stepAt, totpCode } from '@qbicle/platform';
import { createTestPlatform } from '../packages/platform/test/support/db.ts';
import { loginAs } from '../packages/platform/test/support/users.ts';
import { createWeb } from '../apps/web/src/app.tsx';

// Alleen lokaal: nooit in productie en alleen tegen een database op deze computer.
// Een host- of hostaddr-parameter in de querystring zou de driver naar een andere server sturen: dan weigeren.
const dbUrl = new URL(process.env.DATABASE_URL ?? 'postgres://x');
const dbHost = dbUrl.hostname.replace(/^\[|\]$/g, '');
const omweg = dbUrl.searchParams.has('host') || dbUrl.searchParams.has('hostaddr');
if (process.env.NODE_ENV === 'production' || omweg || !['localhost', '127.0.0.1', '::1'].includes(dbHost)) {
  console.error('Dit demoscript draait alleen lokaal: NODE_ENV mag niet production zijn en DATABASE_URL moet naar localhost wijzen.');
  process.exit(1);
}
process.env.QBICLE_PARTNERPORTAAL = 'aan';
const p = await createTestPlatform();
p.kluis = kluisUitSleutels(`t1:${randomBytes(32).toString('base64')}`);
const web = createWeb(p, { secureCookies: false, trustProxy: false });
const u = await loginAs(p, 'sanne@omgeving-it.example');
const s = (await authenticate(p, u.sessionToken))!;
const { sleutel } = await startMfaInstellen(p, s);
await controleerMfaCode(p, u, s, totpCode(sleutel, stepAt(Date.now())));
const partner = (await createOrganization(p, u, { name: 'Omgeving IT', kind: 'it-partner' })).id;
// Voorbeelddata hangt aan één vast domein, dus maar bij één klant; de andere twee staan nog aan het begin.
for (const [i, naam] of ['Drukkerij Van Lier', 'Bakkerij De Korst', 'Advocatenkantoor Brink'].entries()) {
  const r = await klantToevoegen(p, u, s, partner, { naam, pakket: 'mkb', interval: 'jaar' });
  if (i === 0) await seedDemoData(p, u, r.klantId);
}
// Alleen op deze computer bereikbaar: de geprinte cookie is een ingelogde eigenaarssessie.
serve({ fetch: web.fetch, hostname: '127.0.0.1', port: Number(process.env.PORT ?? 3082) }, () => console.log(JSON.stringify({ partner, cookie: `qbicle_sessie=${u.sessionToken}` })));
