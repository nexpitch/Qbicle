import { BrevoMailer, createPool, DEFAULT_CONFIG, loadCatalog, mailerFromEnv, paymentProviderFromEnv, systemTxtResolver, viesFromEnv, type Platform } from '@qbicle/platform';
import { LoggingMailer } from '@qbicle/ops';

/**
 * Bouwt het platform uit de omgeving (of .env). Gedeeld door de losse API
 * (npm run api) en de web-app (npm run web), zodat beide hetzelfde doen.
 */
export function platformFromEnv(env = process.env): Platform {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('Zet DATABASE_URL, zie .env.example');
    process.exit(1);
  }
  const appOrigin = env.QBICLE_APP_ORIGIN ?? DEFAULT_CONFIG.appOrigin;
  const pool = createPool(databaseUrl);
  const mailer = mailerFromEnv();
  return {
    pool,
    // Elke mail komt in mail_event (bezorging zichtbaar in de cockpit).
    mailer: new LoggingMailer(mailer, pool, mailer instanceof BrevoMailer ? 'brevo' : 'console'),
    dns: systemTxtResolver(env.QBICLE_DNS_SERVERS?.split(',').filter(Boolean)),
    config: { ...DEFAULT_CONFIG, appOrigin, supplier: supplierFromEnv(env) },
    catalog: loadCatalog(),
    payments: paymentProviderFromEnv(appOrigin, env, pool),
    vies: viesFromEnv(env),
  };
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
