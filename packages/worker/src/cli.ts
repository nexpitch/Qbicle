import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { basisPakket, bewakingRitme, BrevoMailer, checkPendingDomains, controleerDatalekken, createPool, datalekBronFromEnv, DEFAULT_CONFIG, datalekPlanning, regelBronVerificatie, werkLekkenlijstBij, lekkenlijstFetch, datalekStand, datalekGratisAan, losseAdressenVoorControle, controleerLosAdres, kluisFromEnv, loadCatalog, mailerFromEnv, pruneGratisChecks, pruneOffertes, reverifyDomains, ruimKantooraansluitingenOp, systemTxtResolver, verstuurProefHerinneringen, verstuurWeekmails, type Mailer } from '@qbicle/platform';
import { LoggingMailer } from '@qbicle/ops';
import { createNodeNet, ctVoorDomein, loadOptOut } from '@qbicle/scanner';
import { nieuwsNodig, runDreigingsnieuws } from './dreigingsnieuws.ts';
import { DEFAULT_PLANNER, planScans } from './planner.ts';
import { drainQueue, heartbeat, meldVerlopenTweedeMetingen, newWorkerId, type WorkerContext } from './worker.ts';
import { drainDealQueue } from './deals.ts';
import { runBereikbaarheid } from './bereikbaarheid.ts';
import { runReputatie } from './reputatie.ts';
import { shodanClient, shodanDnsAan, shodanSleutel } from '@qbicle/shodan';
import { shodanSubdomeinen, telShodanVerzoek } from '@qbicle/platform';

/**
 * Scan-worker met planner.
 *
 *   npm run worker                 blijft draaien: elke minuut plannen, elke paar seconden de wachtrij afwerken
 *   npm run worker -- --eenmalig   één ronde (plannen + wachtrij leeg) en stoppen
 *   docker compose run --rm worker --eenmalig
 *
 * Instellingen (omgeving): QBICLE_SCAN_INTERVAL_DAGEN (7), QBICLE_SCAN_TIMEOUT_MINUTEN (10),
 * QBICLE_WORKER_PAUZE_SECONDEN (60, plannen),
 * QBICLE_WORKER_WACHTRIJ_SECONDEN (3, hoe vaak de wachtrij bekeken wordt), QBICLE_DOH_URL, QBICLE_SCANNER_INFO_URL, QBICLE_OPTOUT_FILE,
 * QBICLE_BEWAKING_RITME=dagelijks (geen uurronde, geen bereikbaarheid elke 5 minuten; standaard 'snel'),
 * QBICLE_BEREIKBAARHEID_UIT=1 (geen bereikbaarheid elke 5 minuten),
 * QBICLE_REPUTATIE=aan + QBICLE_SPAMHAUS_DQS_KEY / QBICLE_WEBRISK_KEY (zwarte lijsten en Google-waarschuwingen;
 *   standaard uit, zie docs/website-en-mail-bereikbaar.md),
 * QBICLE_NIEUWS_UIT=1 (geen ronde dreigingsnieuws), QBICLE_NVD_API_KEY (sneller NVD ophalen),
 * QBICLE_CT_UIT=1 (geen openbare certificaatlogboeken voor subdomeinen en bewaking),
 * QBICLE_WEEKMAIL=uit (geen weekmail "Maandag één ding"; standaard aan, maandag vanaf 07:00),
 * QBICLE_DATALEK=aan + QBICLE_HIBP_API_KEY (datalekcheck; standaard uit, zie docs/datalekcheck.md),
 * QBICLE_BROWSER_CHECKS=aan (contrast van de voorpagina meten in een headless browser; Chromium nodig,
 * pad via QBICLE_CHROMIUM_PATH; zie docs/toegankelijkheid.md).
 *
 * Bij elke planronde controleert de worker ook de DNS-regel van nog niet bevestigde domeinen
 * (eerste 14 dagen elke 10 minuten), en eens per dag of bevestigde domeinen hun regel nog hebben.
 */
const { values } = parseArgs({ options: { eenmalig: { type: 'boolean', default: false } } });

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Zet DATABASE_URL.');
  process.exit(1);
}
const num = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

const pool = createPool(url);
let mailer: Mailer | undefined;
try {
  const m = mailerFromEnv();
  mailer = new LoggingMailer(m, pool, m instanceof BrevoMailer ? 'brevo' : 'console');
} catch (err) {
  console.warn(`[worker] Geen mail na de eerste scan: ${err instanceof Error ? err.message : err}`);
}
const shodanDnsClient = shodanClient({ geteld: (soort, ok) => telShodanVerzoek(pool, soort, ok).catch(() => undefined) });
const ctx: WorkerContext = {
  pool,
  net: createNodeNet({ dohUrl: process.env.QBICLE_DOH_URL || undefined, infoUrl: process.env.QBICLE_SCANNER_INFO_URL || undefined }),
  workerId: newWorkerId(),
  timeoutMinutes: num('QBICLE_SCAN_TIMEOUT_MINUTEN', 10),
  optOut: loadOptOut(process.env.QBICLE_OPTOUT_FILE || undefined),
  mailer,
  appOrigin: process.env.QBICLE_APP_ORIGIN || 'http://localhost:3000',
  kluis: kluisFromEnv(),
  ct: process.env.QBICLE_CT_UIT === '1' ? undefined : (d) => ctVoorDomein(d),
  // Subdomeinen uit Shodan DNS: alleen met QBICLE_SHODAN=aan, QBICLE_SHODAN_DNS=aan en een sleutel.
  ...(shodanDnsAan() && shodanSleutel()
    ? { extraSubdomeinen: (d: string) => shodanSubdomeinen(pool, shodanDnsClient, d, { log: (m) => console.log(`[worker] ${m}`) }) }
    : {}),
  // Contrast meten in een headless browser: alleen met QBICLE_BROWSER_CHECKS=aan (Docker-image heeft Chromium).
  ...(process.env.QBICLE_BROWSER_CHECKS === 'aan'
    ? { contrast: async (u: string) => (await import('@qbicle/compliance')).meetContrast(u) }
    : {}),
  log: (m) => console.log(`[worker] ${new Date().toISOString()} ${m}`),
};
const domainDeps = { pool, dns: systemTxtResolver(process.env.QBICLE_DNS_SERVERS?.split(',').filter(Boolean)), config: DEFAULT_CONFIG };
const planner = {
  ...DEFAULT_PLANNER,
  intervalDays: num('QBICLE_SCAN_INTERVAL_DAGEN', DEFAULT_PLANNER.intervalDays),
  // Gratis basisaccount: hoe vaak, staat in config/abonnementen.json ("basis").
  basisIntervalDays: basisPakket(loadCatalog()).controleElkeDagen,
};
const pause = num('QBICLE_WORKER_PAUZE_SECONDEN', 60);
/** Een scan die de klant zelf start, moet binnen een paar seconden beginnen; niet pas bij de volgende planronde. */
const queuePoll = num('QBICLE_WORKER_WACHTRIJ_SECONDEN', 3);
/** Hartslag los van de rondes, zodat de klant ook tijdens een lange scan ziet dat de scanner draait. */
const HEARTBEAT_MS = 30_000;

let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => (stopping = true));

async function plan(): Promise<void> {
  const planned = await planScans(pool, planner);
  for (const s of planned) ctx.log!(`Ingepland: ${s.domain} (${s.reason})`);
}

async function checkDomains(): Promise<void> {
  const pending = await checkPendingDomains(domainDeps);
  if (pending.verified) ctx.log!(`DNS-controle: ${pending.verified} domein(en) automatisch bevestigd.`);
  const re = await reverifyDomains(domainDeps);
  if (re.lapsed) ctx.log!(`DNS-controle: ${re.lapsed} bevestiging(en) vervallen.`);
  // Gratis checks zonder account bewaren we hooguit 7 dagen.
  await pruneGratisChecks({ pool }).catch(() => 0);
  // Offerte-aanvragen die geen klant werden: weg na de bewaartermijn (config/contact.json).
  await pruneOffertes({ pool }).catch(() => 0);
}

/** Websites elke 5 minuten: alleen bij het snelle ritme. */
async function bereikbaarheid(): Promise<void> {
  if (bewakingRitme() !== 'snel' || process.env.QBICLE_BEREIKBAARHEID_UIT === '1') return;
  await runBereikbaarheid(ctx);
}

/** Zwarte lijsten, Google-waarschuwingen en vindbare mailservers (vlag QBICLE_REPUTATIE, standaard uit). */
/** Twee keer meten (QBICLE_TWEEDE_METING): wat te lang op een tweede meting wacht, alsnog melden. */
async function tweedeMeting(): Promise<void> {
  const n = await meldVerlopenTweedeMetingen(ctx);
  if (n) ctx.log!(`Bewaking: ${n} signaal/signalen zonder tweede meting alsnog gemeld.`);
}

async function reputatie(): Promise<void> {
  await runReputatie(ctx);
}

async function nieuws(): Promise<void> {
  if (process.env.QBICLE_NIEUWS_UIT === '1' || !(await nieuwsNodig(pool))) return;
  await runDreigingsnieuws(ctx);
}

/** Weekmail: doet alleen iets op maandag na 07:00 (Nederlandse tijd), één keer per gebruiker per week. */
async function weekmail(): Promise<void> {
  if (!mailer) return;
  const r = await verstuurWeekmails({ pool, mailer, config: { ...DEFAULT_CONFIG, appOrigin: ctx.appOrigin! } }, { log: ctx.log });
  if (r.verstuurd || r.mislukt) ctx.log!(`Weekmail: ${r.verstuurd} verstuurd, ${r.mislukt} mislukt, ${r.stil} zonder mail (alles in orde).`);
}

/** Proef met machtiging: een paar dagen voor de eerste incasso één herinneringsmail aan de eigenaar. */
async function proefHerinneringen(): Promise<void> {
  if (!mailer) return;
  const n = await verstuurProefHerinneringen({ pool, mailer, config: { ...DEFAULT_CONFIG, appOrigin: ctx.appOrigin! }, catalog: loadCatalog() });
  if (n) ctx.log!(`Proef: ${n} herinnering(en) verstuurd.`);
}

/**
 * Datalekcheck (vlag QBICLE_DATALEK, standaard uit): openbare lekkenlijst eens per dag bijwerken (gratis), en
 * domeinen met TXT-record controleren volgens de planning (eerste keer, op verzoek, nieuw lek, ritme) binnen
 * het maandbudget. Zie docs/datalekcheck-planning.md.
 */
async function datalekken(): Promise<void> {
  // De openbare lijst is ook nodig voor de gratis lekkenlijst (QBICLE_DATALEK_GRATIS), los van de check zelf.
  if (datalekStand() === 'uit' && !datalekGratisAan()) return;
  const lijst = await werkLekkenlijstBij(pool, { fetch: lekkenlijstFetch() }).catch((err) => (ctx.log!(`Lekkenlijst: ${(err as Error).message}`), null));
  if (lijst?.nieuw) ctx.log!(`Lekkenlijst: ${lijst.nieuw} nieuw(e) lek(ken).`);
  if (datalekStand() === 'uit') return;
  const bron = datalekBronFromEnv();
  if (!bron) return;
  // HIBP wil elk klantdomein ook zelf geverifieerd zien: tweede TXT-regel aanvragen en controleren.
  const verif = await regelBronVerificatie({ pool, catalog: loadCatalog(), dns: domainDeps.dns }, bron);
  if (verif.aangevraagd || verif.geverifieerd) console.log(`datalekcheck: ${verif.aangevraagd} domein(en) bij de bron aangemeld, ${verif.geverifieerd} geverifieerd`);
  for (const { domainId, reden } of await datalekPlanning({ pool, catalog: loadCatalog() }, process.env, new Date(), 20, Boolean(bron.vraagVerificatieAan))) {
    // Met DNS: vlak voor de vraag aan de bron live kijken of het TXT-record er nog staat.
    const r = await controleerDatalekken(pool, bron, domainId, new Date(), domainDeps, reden);
    if (r.nieuw) ctx.log!(`Datalekcheck: ${r.nieuw} nieuwe treffer(s).`);
  }
  // Losse, bevestigde adressen (eens per kwartaal; valt onder de minuutlimiet van HIBP, niet het domeinbudget).
  for (const id of await losseAdressenVoorControle({ pool, catalog: loadCatalog() })) await controleerLosAdres(pool, bron, id);
}
async function work(): Promise<void> {
  const stats = await drainQueue(ctx);
  if (stats.klaar || stats.mislukt) ctx.log!(`Wachtrij af: ${stats.klaar} gelukt, ${stats.mislukt} mislukt.`);
  // Qbicle Audit: scans van doelondernemingen en het opruimen na de bewaartermijn.
  const audit = await drainDealQueue(ctx);
  if (audit.klaar || audit.mislukt) ctx.log!(`Audit-wachtrij af: ${audit.klaar} gelukt, ${audit.mislukt} mislukt.`);
  if (audit.verwijderd) ctx.log!(`Audit: ${audit.verwijderd} deal(s) verwijderd na de bewaartermijn.`);
  // Kantooradressen (internetaansluiting): 30 dagen na vervangen, intrekken of verlopen weg.
  const weg = await ruimKantooraansluitingenOp(pool);
  if (weg) ctx.log!(`Internetaansluiting: ${weg} oud(e) kantooradres(sen) opgeruimd.`);
}

async function safely(what: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    console.error(`[worker] ${what} mislukt:`, err);
    if (values.eenmalig) process.exitCode = 1;
  }
}

let beat: NodeJS.Timeout | undefined;
/** Bereikbaarheid in een eigen ritme (elke minuut), los van de wachtrij: een lange scan mag een herhaalmeting niet ophouden. */
let bereikTimer: NodeJS.Timeout | undefined;
try {
  ctx.log!(
    `Gestart als ${ctx.workerId}${values.eenmalig ? ' (eenmalig)' : `: plant elke ${pause} seconden, kijkt elke ${queuePoll} seconden in de wachtrij`}.`,
  );
  await safely('Hartslag', () => heartbeat(pool, ctx.workerId));
  if (!values.eenmalig) beat = setInterval(() => void safely('Hartslag', () => heartbeat(pool, ctx.workerId)), HEARTBEAT_MS);
  // Twee rondes tegelijk kan niet: runBereikbaarheid neemt een advisory lock en slaat anders over.
  if (!values.eenmalig) bereikTimer = setInterval(() => void safely('Bereikbaarheid', bereikbaarheid), 60_000);
  let lastPlan = 0;
  do {
    if (Date.now() - lastPlan >= pause * 1000) {
      lastPlan = Date.now();
      await safely('Plannen', plan);
      await safely('DNS-controle', checkDomains);
      if (values.eenmalig) await safely('Bereikbaarheid', bereikbaarheid);
      await safely('Zwarte lijsten', reputatie);
      await safely('Tweede meting', tweedeMeting);
      await safely('Dreigingsnieuws', nieuws);
      await safely('Datalekcheck', datalekken);
      await safely('Weekmail', weekmail);
      await safely('Proefherinnering', proefHerinneringen);
    }
    await safely('Wachtrij', work);
    if (values.eenmalig) break;
    for (let i = 0; i < queuePoll && !stopping; i++) await sleep(1000);
  } while (!stopping);
} finally {
  if (beat) clearInterval(beat);
  if (bereikTimer) clearInterval(bereikTimer);
  await pool.end();
}
