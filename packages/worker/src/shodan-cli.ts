import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { createPool, mailerFromEnv, systeemIpBron, telShodanVerzoek } from '@qbicle/platform';
import { shodanAan, shodanClient, shodanSleutel } from '@qbicle/shodan';
import { shodanRonde } from './shodan.ts';

/**
 * Verversing van de Shodan-koppeling.
 *
 *   npm run shodan                 blijft draaien: elke 10 minuten een ronde
 *   npm run shodan -- --eenmalig   één ronde
 *
 * Doet niets zolang QBICLE_SHODAN niet 'aan' staat. Sleutel: SHODAN_API_KEY (alleen op de server).
 */
const { values } = parseArgs({ options: { eenmalig: { type: 'boolean', default: false } } });
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Zet DATABASE_URL.');
  process.exit(1);
}
const pool = createPool(url);
const mailer = mailerFromEnv();
const log = (m: string) => console.log(`[shodan] ${new Date().toISOString()} ${m}`);
let stoppen = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => (stoppen = true));

const shodan = shodanClient({ geteld: (soort, ok) => telShodanVerzoek(pool, soort, ok) });

do {
  if (!shodanAan()) log('De Shodan-koppeling staat uit (QBICLE_SHODAN). Er wordt niets opgehaald.');
  else if (!shodanSleutel()) log('Geen SHODAN_API_KEY ingesteld. Er wordt niets opgehaald.');
  else {
    const r = await shodanRonde({ pool, mailer, shodan, ipbron: systeemIpBron(), log });
    log(`ronde ${r.status}: ${r.opgehaald} opgehaald, ${r.veranderd} veranderd, ${r.overgeslagen} overgeslagen, ${r.fouten} fouten${r.melding ? ` (${r.melding})` : ''}`);
  }
  if (values.eenmalig) break;
  await sleep(10 * 60_000);
} while (!stoppen);
await pool.end();
