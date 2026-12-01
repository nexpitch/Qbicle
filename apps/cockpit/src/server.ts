import { serve } from '@hono/node-server';
import { existsSync } from 'node:fs';
import { createCockpit } from './app.tsx';
import { cockpitFromEnv } from './from-env.ts';
import { hasStaff } from './core/staff.ts';
import { amsterdamDate, autoPrepareRun, syncOpenRuns } from './core/collections.ts';
import { isNepProvider, SYSTEM_ACTOR } from '@qbicle/platform';

/**
 * Start de interne cockpit:  npm run cockpit   (of: bash scripts/cockpit.sh)
 * Open daarna http://localhost:3100. Zonder BREVO_API_KEY staan inloglinks in de console.
 */
if (existsSync('.env')) process.loadEnvFile('.env');

const { cockpit, secureCookies, trustProxy, allowIps } = cockpitFromEnv();
const app = createCockpit(cockpit, { secureCookies, trustProxy, allowIps });
if (allowIps.length) console.log(`Cockpit alleen bereikbaar vanaf: ${allowIps.join(", ")}`);

const port = Number(process.env.PORT ?? 3100);
serve({ fetch: app.fetch, port }, async (info) => {
  console.log(`Qbicle Cockpit op http://localhost:${info.port}`);
  if (!(await hasStaff(cockpit))) {
    console.log('Nog geen medewerkers. Voeg jezelf toe met: npm run cockpit:beheer -- toevoegen jij@bedrijf.nl beheerder');
  }
});

// Mollie: uitkomsten van ingediende incasso's elke 10 minuten ophalen (webhook zet de betaling al
// op betaald of mislukt; dit werkt de incassoregels, het abonnement en de vervolgactie bij).
if (!isNepProvider(cockpit.p.payments)) {
  let bezig = false;
  setInterval(() => {
    if (bezig) return;
    bezig = true;
    syncOpenRuns(cockpit.p, SYSTEM_ACTOR)
      .catch((err: unknown) => console.error(`Incasso's bijwerken mislukt: ${err instanceof Error ? err.message : 'onbekende fout'}`))
      .finally(() => (bezig = false));
  }, 10 * 60_000).unref();
}

// Incasso: elke ochtend (vanaf 7 uur Nederlandse tijd) zet een agent de verlengingen klaar als
// concept. Erik controleert, valideert en dient in; er gaat nooit iets automatisch naar de bank.
if (process.env.QBICLE_INCASSO_KLAARZETTEN !== 'uit') {
  const elkUur = async () => {
    const uur = Number(new Intl.DateTimeFormat('nl-NL', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Amsterdam' }).format(new Date()));
    if (uur < 7) return;
    const r = await autoPrepareRun(cockpit.p);
    if (typeof r === 'object') console.log(`Incassobatch klaargezet (${amsterdamDate(new Date())}): ${r.items} regel(s), ${cockpit.config.origin}/incasso/${r.runId}`);
  };
  setInterval(() => void elkUur().catch((err: unknown) => console.error(`Incasso klaarzetten mislukt: ${err instanceof Error ? err.message : 'onbekende fout'}`)), 60 * 60_000).unref();
  setTimeout(() => void elkUur().catch(() => {}), 30_000).unref();
}
