import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { createPool, systeemIpBron } from '@qbicle/platform';
import { bronIps, poortscanAan } from '@qbicle/poortscan';
import { planPoortscans, voerVolgendePoortscanUit } from './poortscan.ts';

/**
 * Runner voor poortscans met scanopdracht.
 *
 *   npm run poortscan                 blijft draaien: elke minuut plannen en uitvoeren
 *   npm run poortscan -- --eenmalig   één ronde
 *
 * Doet niets zolang QBICLE_POORTSCAN niet 'aan' staat. QBICLE_POORTSCAN_BRON_IPS: het
 * vaste adres waar de scanner vanaf verbindt (eerste waarde wordt gebruikt).
 */
const { values } = parseArgs({ options: { eenmalig: { type: 'boolean', default: false } } });
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Zet DATABASE_URL.');
  process.exit(1);
}
const pool = createPool(url);
const log = (m: string) => console.log(`[poortscan] ${new Date().toISOString()} ${m}`);
let stoppen = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => (stoppen = true));

do {
  if (!poortscanAan()) {
    log('Poortscannen staat uit (QBICLE_POORTSCAN). Er wordt niets gescand.');
  } else {
    await planPoortscans(pool);
    for (;;) {
      const r = await voerVolgendePoortscanUit({ pool, ipbron: systeemIpBron(), bronIp: bronIps()[0], log });
      if (r.status === 'geen' || r.status === 'wacht') break;
      log(`run ${r.runId}: ${r.status}, ${r.pogingen} pogingen, ${r.open} open`);
    }
  }
  if (values.eenmalig) break;
  await sleep(60_000);
} while (!stoppen);
await pool.end();
