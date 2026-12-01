import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { createPool, kluisFromEnv, mailerFromEnv, systeemIpBron, telShodanVerzoek } from '@qbicle/platform';
import { shodanAan, shodanClient, shodanMonitorAan, shodanSleutel } from '@qbicle/shodan';
import { shodanRonde } from './shodan.ts';
import { syncShodanMonitor } from './shodan-monitor.ts';
import { meldSignalen, type MeldContext } from './worker.ts';

/**
 * Verversing van de Shodan-koppeling.
 *
 *   npm run shodan                 blijft draaien: elke 10 minuten een ronde (elke 2 minuten met Shodan Monitor aan)
 *   npm run shodan -- --eenmalig   één ronde
 *
 * Doet niets zolang QBICLE_SHODAN niet 'aan' staat. Sleutel: SHODAN_API_KEY (alleen op de server).
 * Nieuwe open poorten worden een signaal op de bewakingspagina, met mail en meldkanalen.
 * QBICLE_SHODAN_MONITOR=aan + QBICLE_SHODAN_WEBHOOK_URL: ook een seintje van Shodan Monitor (zie docs/bewaking.md).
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
const meldCtx: MeldContext = { pool, mailer, kluis: kluisFromEnv(), appOrigin: process.env.QBICLE_APP_ORIGIN || 'http://localhost:3000', log };
const meld = (org: string, melden: { id: string; ernst: 'crit' | 'warn'; titel: string }[]) =>
  meldSignalen(meldCtx, org, melden, {
    titel: melden.length === 1 ? melden[0]!.titel : `${melden.length} nieuwe open poorten op jullie internetadressen`,
    onderwerpUrgent: 'Belangrijk: er staat een nieuwe deur open naar jullie netwerk',
    inleiding: 'In openbare internetscans zagen we iets nieuws op jullie internetadressen:',
    slot: 'Klopt dit? Klik dan op "Dit klopt". Herken je het niet, klik dan op "Dit herken ik niet" en volg de stappen. We hebben zelf niets geprobeerd.',
  });

do {
  if (!shodanAan()) log('De Shodan-koppeling staat uit (QBICLE_SHODAN). Er wordt niets opgehaald.');
  else if (!shodanSleutel()) log('Geen SHODAN_API_KEY ingesteld. Er wordt niets opgehaald.');
  else {
    if (shodanMonitorAan()) {
      try {
        const m = await syncShodanMonitor(pool, shodan.monitor!, { log });
        if (m && (m.aangemaakt || m.bijgewerkt || m.verwijderd || m.fouten)) log(`monitor: ${m.aangemaakt} nieuw, ${m.bijgewerkt} bijgewerkt, ${m.verwijderd} verwijderd, ${m.fouten} fouten`);
      } catch (err) {
        log(`monitor mislukt: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    const r = await shodanRonde({ pool, mailer, shodan, ipbron: systeemIpBron(), log, meld });
    log(`ronde ${r.status}: ${r.opgehaald} opgehaald, ${r.veranderd} veranderd, ${r.gemeld} gemeld, ${r.overgeslagen} overgeslagen, ${r.fouten} fouten${r.melding ? ` (${r.melding})` : ''}`);
  }
  if (values.eenmalig) break;
  // Met Shodan Monitor vaker kijken: een seintje zet een adres vooraan, dan willen we het snel ophalen.
  await sleep((shodanMonitorAan() ? 2 : 10) * 60_000);
} while (!stoppen);
await pool.end();
