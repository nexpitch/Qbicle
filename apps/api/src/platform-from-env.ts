import { aanmeldConfigFromEnv, BrevoMailer, createPool, describeMailer, DEFAULT_CONFIG, kluisFromEnv, loadCatalog, webhookAanUitEnv, offerteMeldingUitEnv, mailerFromEnv, paymentProviderFromEnv, systemTxtResolver, viesFromEnv, type Platform } from '@qbicle/platform';
import { LoggingMailer, loadUsageConfig, meteredAiCall } from '@qbicle/ops';
import { anthropicClient, assistentConfigFromEnv, laadKennisbank, type Assistent } from '@qbicle/assistent';

/**
 * Bouwt het platform uit de omgeving (of .env). Gedeeld door de losse API
 * (npm run api) en de web-app (npm run web), zodat beide hetzelfde doen.
 */
export function platformFromEnv(env = process.env): Platform & { assistent: Assistent | null } {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('Zet DATABASE_URL, zie .env.example');
    process.exit(1);
  }
  const appOrigin = env.QBICLE_APP_ORIGIN ?? DEFAULT_CONFIG.appOrigin;
  const pool = createPool(databaseUrl);
  let gebruik: ReturnType<typeof loadUsageConfig> | undefined;
  const mailer = mailerFromEnv();
  return {
    pool,
    // Elke mail komt in mail_event (bezorging zichtbaar in de cockpit).
    mailer: new LoggingMailer(mailer, pool, mailer instanceof BrevoMailer ? 'brevo' : 'console'),
    mailMode: mailer instanceof BrevoMailer ? 'brevo' : 'console',
    mailDescription: describeMailer(mailer),
    dns: systemTxtResolver(env.QBICLE_DNS_SERVERS?.split(',').filter(Boolean)),
    config: { ...DEFAULT_CONFIG, appOrigin, auditOrigin: env.QBICLE_AUDIT_ORIGIN || undefined, supplier: supplierFromEnv(env) },
    catalog: loadCatalog(),
    payments: paymentProviderFromEnv(appOrigin, env, pool),
    vies: viesFromEnv(env),
    assistent: assistentFromEnv(env),
    aanmelden: aanmeldConfigFromEnv(env),
    kluis: kluisFromEnv(env),
    webhookAan: webhookAanUitEnv(env),
    offerteMeldingAan: offerteMeldingUitEnv(env),
  };
}

/**
 * De Qbicle Assistent staat alleen klaar met een Anthropic-sleutel én QBICLE_ASSISTENT=aan of beta.
 * Zonder die twee is er geen assistent en toont de klantomgeving geen knoppen.
 */
function assistentFromEnv(env: NodeJS.ProcessEnv): Assistent | null {
  const key = env.ANTHROPIC_API_KEY?.trim();
  if (!key || !['aan', 'beta'].includes(env.QBICLE_ASSISTENT ?? '')) return null;
  return { client: anthropicClient(key), config: assistentConfigFromEnv(env), usage: loadUsageConfig(), kennisbank: laadKennisbank() };
}

/** Leveranciersgegevens op de factuur. Alleen wat Erik instelt; niets verzonnen. */
function supplierFromEnv(env: NodeJS.ProcessEnv) {
  const v = (k: string) => env[k]?.trim() || null;
  const d = DEFAULT_CONFIG.supplier;
  return {
    naam: v('QBICLE_LEVERANCIER_NAAM') ?? d.naam,
    handelsnaam: v('QBICLE_HANDELSNAAM') ?? d.handelsnaam,
    kvk: v('QBICLE_KVK_NUMMER') ?? d.kvk,
    btwNummer: v('QBICLE_BTW_NUMMER')?.replace(/[\s.]/g, '').toUpperCase() ?? d.btwNummer,
    adres: v('QBICLE_LEVERANCIER_ADRES') ?? d.adres,
    postcodePlaats: v('QBICLE_LEVERANCIER_POSTCODE_PLAATS') ?? d.postcodePlaats,
  };
}

export function apiOptionsFromEnv(env = process.env) {
  assertProductionSafe(env);
  return {
    secureCookies: env.QBICLE_SECURE_COOKIES !== 'uit',
    trustProxy: env.QBICLE_TRUST_PROXY === 'aan',
  };
}

/**
 * Veiligheidsgrenzen voor productie (NODE_ENV=production). Liever niet starten dan
 * stil onveilig draaien: een vergeten testinstelling mag nooit live gaan.
 */
export function productionProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  if (env.NODE_ENV !== 'production') return [];
  const problems: string[] = [];
  if (env.QBICLE_SECURE_COOKIES === 'uit') problems.push('QBICLE_SECURE_COOKIES=uit (cookies zonder https)');
  if (env.QBICLE_DEMODATA === 'aan') problems.push('QBICLE_DEMODATA=aan (voorbeelddata)');
  if (env.QBICLE_MAIL_CONSOLE === 'aan') problems.push('QBICLE_MAIL_CONSOLE=aan (inloglinks in de log)');
  // Links en het logo in mail gebruiken QBICLE_APP_ORIGIN: zonder wijzen ze naar localhost.
  if (!env.QBICLE_APP_ORIGIN?.trim()) problems.push('QBICLE_APP_ORIGIN ontbreekt (links in mails zouden naar localhost wijzen)');
  else if (/\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(env.QBICLE_APP_ORIGIN)) problems.push('QBICLE_APP_ORIGIN wijst naar localhost');
  for (const k of ['QBICLE_APP_ORIGIN', 'QBICLE_COCKPIT_ORIGIN'] as const) {
    const v = env[k];
    if (v && !v.startsWith('https://')) problems.push(`${k} moet met https:// beginnen`);
  }
  return problems;
}

export function assertProductionSafe(env: NodeJS.ProcessEnv = process.env): void {
  const problems = productionProblems(env);
  if (problems.length) {
    console.error(`Qbicle start niet: onveilige instelling in productie:\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
}
