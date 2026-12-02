#!/usr/bin/env node
/**
 * Google Search Console alleen-lezen uitlezen.
 *
 *   npm run searchconsole -- --test                    nagebootste Search Console, geen netwerk
 *   npm run searchconsole -- --test --problemen        idem, met noindex, sitemapfouten en te veel rechten
 *
 *   # Echt (sleutelbestand van het serviceaccount, zie docs/search-console.md):
 *   QBICLE_GOOGLE_SLEUTEL=geheim/google-sleutel.json npm run searchconsole -- --domein jouwdomein.nl
 *
 *   --json      volledige uitkomst als JSON
 *
 * Er wordt niets opgeslagen of verstuurd; de uitvoer gaat alleen naar je terminal.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { GoogleClient, GoogleFout, leesSleutel } from './client.ts';
import { beoordeelSearchConsole, leesSearchConsole, SEARCH_CONSOLE_SCOPES, searchConsoleTestClient } from './searchconsole.ts';

const TEKEN = { aandacht: '🟠', ok: '🟢', info: '🔵', niet: '⚪' } as const;

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: { test: { type: 'boolean' }, problemen: { type: 'boolean' }, json: { type: 'boolean' }, domein: { type: 'string', multiple: true }, help: { type: 'boolean', short: 'h' } },
  });
  if (values.help) {
    console.log(readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]!.replace(/^#!.*\n\/\*\*?/, '').replace(/^ \* ?/gm, ''));
    return 0;
  }
  const test = values.test || process.env.QBICLE_GOOGLE === 'test';
  let client: GoogleClient;
  let domeinen = values.domein ?? [];
  if (test) {
    client = searchConsoleTestClient(values.problemen ? 'problemen' : 'normaal');
    domeinen = domeinen.length ? domeinen : ['voorbeeld.nl'];
    if (!values.json) console.log('Testmodus: nagebootste Search Console met voorbeelddata, er gaat niets over het netwerk.');
  } else {
    const pad = process.env.QBICLE_GOOGLE_SLEUTEL;
    if (!pad) {
      console.error('Zet QBICLE_GOOGLE_SLEUTEL op het pad van het sleutelbestand (JSON). Zie docs/search-console.md.');
      return 2;
    }
    if (!domeinen.length) {
      console.error('Geef met --domein op welke domeinen van jullie zijn (bijv. --domein nexpitch.nl).');
      return 2;
    }
    const sleutel = leesSleutel(readFileSync(pad, 'utf8'));
    client = new GoogleClient({ sleutel, scopes: SEARCH_CONSOLE_SCOPES });
    if (!values.json) console.log(`Serviceaccount: ${sleutel.client_email}  (voeg dit adres in Search Console toe als gebruiker met recht "Beperkt")`);
  }
  try {
    const u = beoordeelSearchConsole(await leesSearchConsole(client, { domeinen }));
    if (values.json) {
      console.log(JSON.stringify(u, null, 2));
      return 0;
    }
    if (u.leeg) console.log(`\n${u.leeg}`);
    for (const e of u.eigendommen) {
      console.log(`\n${e.eigendom}  (voorpagina ${e.voorpagina})`);
      for (const p of e.punten) {
        console.log(`  ${TEKEN[p.stand]} ${p.zin}`);
        for (const b of p.bewijs ?? []) console.log(`       · ${b}`);
      }
    }
    if (u.overgeslagen.length) console.log(`\nOvergeslagen (niet van de opgegeven domeinen): ${u.overgeslagen.join(', ')}`);
    return 0;
  } catch (e) {
    console.error(`\nMislukt: ${e instanceof GoogleFout ? e.message : (e as Error).message}`);
    return 1;
  }
}

process.exitCode = await main();
