#!/usr/bin/env node
/**
 * Microsoft 365 alleen-lezen uitlezen: de vijf controles.
 *
 *   npm run m365 -- --test                           nagemaakte Microsoft Graph, geen netwerk
 *   npm run m365 -- --test --variant zonder_p1       idem, als tenant zonder Entra ID P1
 *       varianten: normaal, zonder_p1, alles_goed, te_veel_rechten, ander_bedrijf, druk
 *
 *   # Echt (app-registratie van Qbicle, zie docs/microsoft365.md):
 *   QBICLE_M365_CLIENT_ID=... QBICLE_M365_CLIENT_SECRET=... \
 *     npm run m365 -- --tenant <tenant-id> --domein jouwdomein.nl
 *
 *   --domein    een domein dat in Qbicle geverifieerd zou zijn (tenantverificatie, meerdere mag)
 *   --json      volledige uitkomst als JSON
 *
 * Makkelijker met Docker: bash scripts/m365-test.sh
 * Er wordt niets opgeslagen of verstuurd; de uitvoer gaat alleen naar je terminal.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { GraphClient, GraphFout, isTenantId } from './graph.ts';
import { leesM365VoorOrganisatie } from './eigendom.ts';
import { M365_TEST_DOMEINEN, M365_TEST_NU, M365_TEST_TENANT, M365_TEST_VARIANTEN, m365TestClient, type M365TestVariant } from './testmodus.ts';
import type { M365Uitkomst } from './controles.ts';

const TEKEN = { crit: '🔴', warn: '🟠', ok: '🟢' } as const;
const STAND = { in_orde: '✓ in orde          ', aandacht: '✗ aandacht         ', niet_gecontroleerd: '? niet gecontroleerd' } as const;

function toon(naam: string, u: M365Uitkomst) {
  const titel = `Microsoft 365: ${naam}`;
  console.log(`\n${titel}\n${'='.repeat(titel.length)}`);
  if (u.teVeelRechten.length) {
    console.log('\n⚠️  Let op: Qbicle heeft meer rechten gekregen dan nodig. We gebruiken ze niet, maar haal ze weg:');
    for (const r of u.teVeelRechten) console.log(`   - ${r}`);
  }
  console.log('\nVijf controles');
  for (const c of u.controles) {
    console.log(`  ${STAND[c.stand]}  ${c.titel}: ${c.zin}`);
    if (c.reden) console.log(`       (${c.reden})`);
  }
  console.log('\nBevindingen');
  if (!u.bevindingen.length) console.log('  Geen bevindingen.');
  for (const b of u.bevindingen) {
    console.log(`  ${TEKEN[b.urgentie]} ${b.titel}`);
    console.log(`     Wat te doen: ${b.actie}`);
    for (const x of b.bewijs) console.log(`       · ${x}`);
  }
  console.log('\nWat we konden lezen');
  for (const d of u.dekking) console.log(`  ${d.status === 'gecontroleerd' ? '✓' : '✗'} ${d.onderdeel}${d.reden ? `: ${d.reden}` : ''}`);
  if (u.secureScore !== null) console.log(`\nMicrosoft Secure Score: ${u.secureScore}% (ter informatie)`);
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      test: { type: 'boolean' },
      variant: { type: 'string' },
      tenant: { type: 'string' },
      domein: { type: 'string', multiple: true },
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]!.replace(/^#!.*\n\/\*\*?/, '').replace(/^ \* ?/gm, ''));
    return 0;
  }
  const test = values.test || process.env.QBICLE_M365 === 'test';
  let client: GraphClient;
  let domeinen = values.domein ?? [];
  let nu = new Date();
  if (test) {
    const variant = (values.variant ?? 'normaal') as M365TestVariant;
    if (!M365_TEST_VARIANTEN.includes(variant)) {
      console.error(`Onbekende variant. Kies uit: ${M365_TEST_VARIANTEN.join(', ')}`);
      return 2;
    }
    client = m365TestClient(variant);
    domeinen = domeinen.length ? domeinen : M365_TEST_DOMEINEN;
    nu = M365_TEST_NU;
    if (!values.json) console.log(`Testmodus (${variant}): nagemaakte Microsoft Graph met voorbeelddata, er gaat niets over het netwerk.`);
  } else {
    const id = process.env.QBICLE_M365_CLIENT_ID;
    const geheim = process.env.QBICLE_M365_CLIENT_SECRET;
    if (!id || !geheim) {
      console.error('Zet QBICLE_M365_CLIENT_ID en QBICLE_M365_CLIENT_SECRET in .env. Zie docs/microsoft365.md.');
      return 2;
    }
    if (!values.tenant || !isTenantId(values.tenant)) {
      console.error('Geef met --tenant de tenant-ID op (Microsoft Entra → Overzicht → Tenant-ID).');
      return 2;
    }
    if (!domeinen.length) {
      console.error('Geef met --domein een eigen domein van de tenant op (bijv. --domein jouwdomein.nl), zoals Qbicle het geverifieerd zou hebben.');
      return 2;
    }
    client = new GraphClient({ tenantId: values.tenant, clientId: id, clientSecret: geheim });
  }
  try {
    const r = await leesM365VoorOrganisatie(client, domeinen, nu);
    if (values.json) console.log(JSON.stringify({ ...r.uitkomst, tenantNaam: r.tenantNaam, gedeeldeDomeinen: r.gedeeldeDomeinen, ontbrekendeRechten: r.ruw.ontbrekendeRechten }, null, 2));
    else {
      toon(r.tenantNaam || (test ? M365_TEST_TENANT : values.tenant!), r.uitkomst);
      if (r.ruw.ontbrekendeRechten.length) console.log(`\nOntbrekende rechten (geef ze alsnog via de toestemming): ${r.ruw.ontbrekendeRechten.join(', ')}`);
    }
    return 0;
  } catch (e) {
    console.error(`\nMislukt: ${e instanceof GraphFout ? e.message : (e as Error).message}`);
    return 1;
  }
}

process.exitCode = await main();
