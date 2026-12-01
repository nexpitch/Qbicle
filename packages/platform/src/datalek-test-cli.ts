import { parseArgs } from 'node:util';
import { HibpBron, nepHibpFetch, type DatalekBron } from './datalek.ts';

/**
 * Datalekcheck proberen zonder database en zonder klantdata. Slaat niets op.
 *
 *   bash scripts/datalek-test.sh jouwdomein.nl                 nagemaakte HIBP (verzonnen lekken, geen abonnement nodig)
 *   bash scripts/datalek-test.sh jouwdomein.nl --bron hibp     echte HIBP (QBICLE_HIBP_API_KEY in .env, domein ook bij HIBP geverifieerd)
 *
 * Gebruik dit alleen voor je eigen domein: de uitvoer toont adressen.
 */
const { values, positionals } = parseArgs({ allowPositionals: true, options: { bron: { type: 'string', default: 'nep-hibp' } } });
const domein = positionals[0]?.trim().toLowerCase();
if (!domein || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domein)) {
  console.error('Gebruik: bash scripts/datalek-test.sh jouwdomein.nl [--bron nep-hibp|hibp]');
  process.exit(1);
}
let bron: DatalekBron;
if (values.bron === 'hibp') {
  const key = process.env.QBICLE_HIBP_API_KEY?.trim();
  if (!key) {
    console.error('Zet eerst QBICLE_HIBP_API_KEY in .env. Neem het HIBP-abonnement pas af na akkoord (zie docs/datalekcheck.md).');
    process.exit(1);
  }
  bron = new HibpBron({ apiKey: key });
} else {
  bron = Object.assign(new HibpBron({ apiKey: 'nep-sleutel', fetch: nepHibpFetch }), { vermelding: { tekst: 'nagemaakte Have I Been Pwned (verzonnen lekken)', url: '' } });
  console.log('Nagemaakte HIBP: de lekken hieronder zijn verzonnen. Probeer ook geen-lekken.nl en niet-geverifieerd.nl.\n');
}

const r = await bron.zoekDomein(domein);
if (r.status === 'niet_toegestaan') {
  console.log(`Niet toegestaan: ${r.reden}.\nIn Qbicle staat dit als "niet gecontroleerd", nooit als "geen lekken". Verifieer het domein bij HIBP (docs/datalekcheck.md).`);
} else if (r.status === 'mislukt') {
  console.log(`Mislukt: ${r.reden}. In Qbicle: "niet gecontroleerd".`);
} else if (!r.treffers.length) {
  console.log(`Geen adressen van ${domein} in bekende datalekken (na weglaten van gevoelige lekken en spamlijsten).`);
} else {
  const perAdres = new Map<string, string[]>();
  for (const t of r.treffers) perAdres.set(t.alias, [...(perAdres.get(t.alias) ?? []), `${t.titel}${t.datum ? ` (${t.datum.slice(0, 4)})` : ''}: ${t.gegevens.join(', ')}`]);
  console.log(`${perAdres.size} ${perAdres.size === 1 ? 'adres' : 'adressen'} van ${domein} in een bekend datalek:\n`);
  for (const [alias, lekken] of perAdres) {
    console.log(`${alias}@${domein}`);
    for (const l of lekken) console.log(`  - ${l}`);
  }
  console.log('\nGevoelige lekken (zoals datingsites) en spamlijsten zijn weggelaten. Wachtwoorden krijgen we nooit.');
}
console.log(`\nBron: ${bron.vermelding.tekst}. Er is niets opgeslagen.`);
