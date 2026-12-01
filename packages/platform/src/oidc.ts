import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { gratisCheckIdVoorRegistratie } from './gratischeck.ts';
import { audit, type Actor } from './audit.ts';
import { findOrCreateUser, linkIdentity, normalizeEmail, requestLoginLink, startSession, type Session } from './auth.ts';
import { checkSignupChoice, completeSignup, insertSignup, registerSignup } from './billing.ts';
import type { Platform } from './context.ts';
import { one, withTransaction } from './db.ts';
import { PlatformError } from './errors.ts';
import { cleanName } from './organizations.ts';
import { hit, LIMITS } from './ratelimit.ts';
import { AKKOORD_NODIG, isAkkoord } from './voorwaarden.ts';

/**
 * Registreren en inloggen met een Microsoft- of Google-account (OpenID Connect,
 * authorization code flow met PKCE). Alleen identiteit: scopes openid, email en profile.
 * Dit staat los van de alleen-lezen koppelingen met Microsoft 365 of Google Workspace.
 *
 * Eén account per e-mailadres, hoe je ook binnenkomt (e-mail, Microsoft of Google), maar
 * alleen met een bewezen adres:
 * - Google: alleen als Google zegt dat het adres geverifieerd is (email_verified).
 * - Microsoft: persoonlijke Microsoft-accounts zijn geverifieerd; bij werk- of schoolaccounts
 *   alleen met de claim xms_edov (domeineigenaar geverifieerd). Anders sturen we eerst een
 *   inloglink naar dat adres, en koppelen we pas na het klikken. Zo kan niemand met een
 *   zelfgekozen e-mailadres in een eigen Microsoft-tenant bij andermans Qbicle-account.
 *
 * Zonder sleutels staat het uit. Met QBICLE_LOGIN_TEST=aan (lokaal, nooit in productie)
 * is er een testpagina die doet alsof je bij Microsoft of Google inlogt.
 */

export const OIDC_PROVIDERS = ['microsoft', 'google'] as const;
export type OidcProvider = (typeof OIDC_PROVIDERS)[number];

export interface OidcClientConfig {
  clientId: string;
  clientSecret: string;
  /** Alleen Microsoft: 'common' (werk én persoonlijk, standaard), 'organizations' of een tenant-id. */
  tenant?: string;
}

export interface AanmeldConfig {
  microsoft?: OidcClientConfig;
  google?: OidcClientConfig;
  /** Testpagina in plaats van Microsoft/Google voor elke provider zonder sleutels. Nooit in productie. */
  testmodus?: boolean;
}

export type AanmeldStand = 'aan' | 'test' | 'uit';

/** Persoonlijke Microsoft-accounts (outlook.com, hotmail.com, live.nl ...) zitten in deze tenant. */
export const MICROSOFT_CONSUMER_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATE_MINUTES = 10;

export function aanmeldStand(p: Platform, provider: OidcProvider): AanmeldStand {
  if (p.aanmelden?.[provider]) return 'aan';
  return p.aanmelden?.testmodus ? 'test' : 'uit';
}

export function isOidcProvider(x: unknown): x is OidcProvider {
  return typeof x === 'string' && (OIDC_PROVIDERS as readonly string[]).includes(x);
}

/** Adres waar Microsoft/Google na het inloggen naar terugsturen. Moet exact zo in de app-registratie staan. */
export function redirectUri(p: Platform, provider: OidcProvider): string {
  return `${p.config.appOrigin}/api/v1/auth/${provider}/terug`;
}

function endpoints(provider: OidcProvider, cfg: OidcClientConfig): { authorize: string; token: string } {
  if (provider === 'google') {
    return { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token' };
  }
  const tenant = encodeURIComponent(cfg.tenant || 'common');
  return {
    authorize: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
    token: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
  };
}

const b64url = (b: Buffer) => b.toString('base64url');
const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest();

export interface OidcSignupInput {
  organizationName?: string | null | undefined;
  plan: string;
  interval?: string | undefined;
  akkoord: unknown;
  /** Token van een gratis check ("Bewaar je stand"). */
  check?: unknown;
}

interface StoredSignup {
  orgName: string;
  plan: string;
  interval: 'maand' | 'jaar';
  gratisCheckId?: string | undefined;
}

/**
 * Stap 1: controleer het formulier (vinkje!) en maak het adres van Microsoft of Google.
 * Geeft ook de state terug: die zet de API in een cookie, zodat alleen deze browser
 * de aanmelding kan afmaken.
 */
export async function startOidc(
  p: Platform,
  input: { provider: OidcProvider; mode: 'registreren' | 'inloggen'; signup?: OidcSignupInput | undefined },
  actor: Actor,
): Promise<{ url: string; state: string }> {
  const stand = aanmeldStand(p, input.provider);
  if (stand === 'uit') throw new PlatformError('ongeldige_invoer', 'Aanmelden met dit account is nog niet beschikbaar. Gebruik je e-mailadres.');
  let signup: StoredSignup | null = null;
  if (input.mode === 'registreren') {
    const s = input.signup;
    if (!s || !isAkkoord(s.akkoord)) throw new PlatformError('ongeldige_invoer', AKKOORD_NODIG);
    if (!s.organizationName?.trim()) throw new PlatformError('ongeldige_invoer', 'Vul de naam van je bedrijf in.');
    signup = {
      orgName: cleanName(s.organizationName),
      plan: s.plan,
      interval: checkSignupChoice(p, s.plan, s.interval),
      gratisCheckId: await gratisCheckIdVoorRegistratie(p, s.check),
    };
  }
  if (actor.ip) await hit(p.pool, LIMITS.aanmeldenViaAccountPerIp, actor.ip);

  const state = b64url(randomBytes(32));
  const nonce = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(48));
  await p.pool.query(
    `INSERT INTO oidc_state (state_hash, provider, mode, nonce, code_verifier, signup, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(mins => $7))`,
    [sha256(state), input.provider, input.mode, nonce, verifier, signup ? JSON.stringify(signup) : null, STATE_MINUTES],
  );

  if (stand === 'test') {
    const q = new URLSearchParams({ state, modus: input.mode });
    return { url: `${p.config.appOrigin}/aanmelden/test/${input.provider}?${q}`, state };
  }
  const cfg = p.aanmelden![input.provider]!;
  const q = new URLSearchParams({
    client_id: cfg.clientId,
    response_type: 'code',
    redirect_uri: redirectUri(p, input.provider),
    scope: 'openid email profile',
    state,
    nonce,
    code_challenge: b64url(sha256(verifier)),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return { url: `${endpoints(input.provider, cfg).authorize}?${q}`, state };
}

export interface OidcIdentity {
  subject: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  tenant: string | null;
}

/**
 * Controleert de inhoud van het ID-token. Het token komt rechtstreeks van het token-endpoint
 * van Microsoft/Google over https, met ons clientgeheim; volgens OpenID Connect Core 3.1.3.7
 * mag de TLS-controle dan de handtekeningcontrole vervangen. Uitgever, ontvanger, verloop en
 * nonce controleren we wel.
 */
export function identityFromIdToken(
  provider: OidcProvider,
  claims: Record<string, unknown>,
  expect: { clientId: string; nonce: string; tenant?: string | undefined; now?: Date },
): OidcIdentity {
  const fout = new PlatformError('verlopen', 'Aanmelden is niet gelukt. Probeer het opnieuw.');
  const now = Math.floor((expect.now ?? new Date()).getTime() / 1000);
  const aud = claims.aud;
  if (!(aud === expect.clientId || (Array.isArray(aud) && aud.includes(expect.clientId)))) throw fout;
  if (typeof claims.exp !== 'number' || claims.exp < now - 60) throw fout;
  if (claims.nonce !== expect.nonce) throw fout;
  if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255) throw fout;
  const rawEmail = typeof claims.email === 'string' ? claims.email : null;
  let email: string | null = null;
  if (rawEmail) {
    try {
      email = normalizeEmail(rawEmail);
    } catch {
      email = null;
    }
  }
  const name = typeof claims.name === 'string' ? claims.name.slice(0, 200) : null;

  if (provider === 'google') {
    if (claims.iss !== 'https://accounts.google.com' && claims.iss !== 'accounts.google.com') throw fout;
    const verified = claims.email_verified === true || claims.email_verified === 'true';
    return { subject: claims.sub, email, emailVerified: Boolean(email) && verified, name, tenant: typeof claims.hd === 'string' ? claims.hd : null };
  }

  const tid = typeof claims.tid === 'string' ? claims.tid.toLowerCase() : '';
  if (!GUID.test(tid)) throw fout;
  if (claims.iss !== `https://login.microsoftonline.com/${tid}/v2.0`) throw fout;
  if (expect.tenant && GUID.test(expect.tenant) && expect.tenant.toLowerCase() !== tid) throw fout;
  // Persoonlijk Microsoft-account: Microsoft heeft het adres gecontroleerd. Werk/school: alleen
  // met xms_edov (optionele claim, zie docs/aanmelden-microsoft-google.md).
  const verified = tid === MICROSOFT_CONSUMER_TENANT || claims.xms_edov === true || claims.xms_edov === 'true' || claims.xms_edov === 1;
  return { subject: claims.sub, email, emailVerified: Boolean(email) && verified, name, tenant: tid };
}

async function exchangeCode(p: Platform, provider: OidcProvider, code: string, verifier: string): Promise<Record<string, unknown>> {
  const cfg = p.aanmelden![provider]!;
  const doFetch = p.oidcFetch ?? fetch;
  const fout = new PlatformError('verlopen', 'Aanmelden is niet gelukt. Probeer het opnieuw.');
  let res: Response;
  try {
    res = await doFetch(endpoints(provider, cfg).token, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri(p, provider),
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        code_verifier: verifier,
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new PlatformError('verlopen', `${provider === 'google' ? 'Google' : 'Microsoft'} reageerde niet. Probeer het over een paar minuten opnieuw.`);
  }
  if (!res.ok) throw fout;
  const json = (await res.json().catch(() => ({}))) as { id_token?: unknown };
  if (typeof json.id_token !== 'string') throw fout;
  const part = json.id_token.split('.')[1];
  if (!part) throw fout;
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    throw fout;
  }
}

export type OidcResult =
  | {
      soort: 'ingelogd';
      sessionToken: string;
      session: Session;
      registratie?: Awaited<ReturnType<typeof completeSignup>>;
    }
  | { soort: 'check_mail'; mode: 'registreren' | 'inloggen' }
  | { soort: 'geen_account' };

/** Voor foutmeldingen: kwam deze aanmelding van de registratie- of de inlogpagina? */
export async function oidcMode(p: Platform, state: string | undefined): Promise<'registreren' | 'inloggen' | undefined> {
  if (!state || state.length > 100) return undefined;
  const r = await one<{ mode: 'registreren' | 'inloggen' }>(p.pool, 'SELECT mode FROM oidc_state WHERE state_hash = $1', [sha256(state)]);
  return r?.mode;
}

function sameState(a: string, b: string | undefined): boolean {
  if (!b) return false;
  return timingSafeEqual(sha256(a), sha256(b));
}

/**
 * Stap 2: terug van Microsoft/Google. Controleert state (eenmalig, zelfde browser), wisselt de
 * code in en logt in, koppelt of stuurt eerst een inloglink als het adres niet bewezen is.
 */
export async function finishOidc(
  p: Platform,
  input: { provider: OidcProvider; code: string; state: string; cookieState: string | undefined; test?: { email: string; verified: boolean; name?: string } | undefined },
  actor: Actor,
): Promise<OidcResult> {
  const verlopen = new PlatformError('verlopen', 'Deze aanmelding is verlopen of al gebruikt. Probeer het opnieuw.');
  if (actor.ip) await hit(p.pool, LIMITS.inloggenPerIp, actor.ip);
  if (!input.state || input.state.length > 100 || !sameState(input.state, input.cookieState)) throw verlopen;
  const row = await one<{ provider: OidcProvider; mode: 'registreren' | 'inloggen'; nonce: string; code_verifier: string; signup: StoredSignup | null }>(
    p.pool,
    `UPDATE oidc_state SET used_at = now()
      WHERE state_hash = $1 AND used_at IS NULL AND expires_at > now()
      RETURNING provider, mode, nonce, code_verifier, signup`,
    [sha256(input.state)],
  );
  if (!row || row.provider !== input.provider) throw verlopen;

  const stand = aanmeldStand(p, input.provider);
  let id: OidcIdentity;
  if (stand === 'test' && input.test) {
    const email = normalizeEmail(input.test.email);
    id = { subject: `test-${createHash('sha256').update(email).digest('hex').slice(0, 24)}`, email, emailVerified: input.test.verified, name: input.test.name ?? null, tenant: null };
  } else if (stand === 'aan') {
    const claims = await exchangeCode(p, input.provider, input.code, row.code_verifier);
    const cfg = p.aanmelden![input.provider]!;
    id = identityFromIdToken(input.provider, claims, { clientId: cfg.clientId, nonce: row.nonce, tenant: cfg.tenant });
  } else {
    throw verlopen;
  }
  const identity = { provider: input.provider, subject: id.subject, tenant: id.tenant };
  const methode = input.provider;

  // 1. Dit Microsoft-/Google-account is al gekoppeld: gewoon inloggen.
  const linked = await one<{ user_id: string }>(
    p.pool,
    `SELECT i.user_id FROM user_identity i JOIN app_user u ON u.id = i.user_id
      WHERE i.provider = $1 AND i.subject = $2 AND u.disabled_at IS NULL`,
    [input.provider, id.subject],
  );
  if (linked) {
    const s = await withTransaction(p.pool, async (q) => {
      const u = await one<{ id: string; email: string; display_name: string | null; disabled_at: Date | null }>(
        q,
        'SELECT id, email::text, display_name, disabled_at FROM app_user WHERE id = $1',
        [linked.user_id],
      );
      await q.query('UPDATE user_identity SET last_login_at = now() WHERE provider = $1 AND subject = $2', [input.provider, id.subject]);
      return startSession(p, q, u!, actor, { methode });
    });
    let registratie: Awaited<ReturnType<typeof completeSignup>>;
    if (row.mode === 'registreren' && row.signup) {
      await insertSignup(p, { email: s.session.user.email, ...signupFields(row.signup), methode }, { ...actor, userId: s.session.user.id });
      registratie = await completeSignup(p, { ...actor, userId: s.session.user.id, email: s.session.user.email });
    }
    return { soort: 'ingelogd', ...s, registratie };
  }

  if (!id.email) {
    throw new PlatformError(
      'ongeldige_invoer',
      `${input.provider === 'google' ? 'Google' : 'Microsoft'} gaf geen e-mailadres door. Gebruik je e-mailadres om je aan te melden.`,
    );
  }
  const email = id.email;

  // 2. Adres niet bewezen: eerst een inloglink naar dat adres. Pas na het klikken koppelen we.
  if (!id.emailVerified) {
    if (row.mode === 'registreren' && row.signup) {
      await registerSignup(
        p,
        {
          email,
          organizationName: row.signup.orgName,
          plan: row.signup.plan,
          interval: row.signup.interval,
          akkoord: true,
          methode,
          identity,
          gratisCheckId: row.signup.gratisCheckId,
        },
        actor,
      );
    } else {
      const bestaat = await one(p.pool, 'SELECT 1 FROM app_user WHERE email = $1', [email]);
      if (!bestaat) return { soort: 'geen_account' };
      await requestLoginLink(p, email, actor, { identity });
    }
    await audit(p.pool, actor, { organizationId: null, action: 'auth.adres_niet_bevestigd', subject: email, detail: { provider: input.provider } });
    return { soort: 'check_mail', mode: row.mode };
  }

  // 3. Bewezen adres: zelfde e-mail = zelfde account. Bij inloggen geen nieuw account
  //    (dan is er ook geen akkoord met de voorwaarden gegeven).
  if (row.mode === 'inloggen') {
    const bestaat = await one(p.pool, 'SELECT 1 FROM app_user WHERE email = $1 AND disabled_at IS NULL', [email]);
    if (!bestaat) return { soort: 'geen_account' };
  }
  const s = await withTransaction(p.pool, async (q) => {
    const { user } = await findOrCreateUser(q, email, actor);
    if (user.disabled_at) throw verlopen;
    await linkIdentity(q, user.id, identity, email, actor);
    await q.query('UPDATE user_identity SET last_login_at = now() WHERE provider = $1 AND subject = $2', [input.provider, id.subject]);
    if (id.name && !user.display_name) await q.query('UPDATE app_user SET display_name = $2 WHERE id = $1 AND display_name IS NULL', [user.id, id.name]);
    return startSession(p, q, { ...user, display_name: user.display_name ?? id.name }, actor, { methode });
  });
  let registratie: Awaited<ReturnType<typeof completeSignup>>;
  if (row.mode === 'registreren' && row.signup) {
    await insertSignup(p, { email, ...signupFields(row.signup), methode }, { ...actor, userId: s.session.user.id });
    registratie = await completeSignup(p, { ...actor, userId: s.session.user.id, email });
  }
  return { soort: 'ingelogd', ...s, registratie };
}

function signupFields(s: StoredSignup) {
  return { orgName: s.orgName, plan: s.plan, interval: s.interval, gratisCheckId: s.gratisCheckId };
}

/**
 * Leest de sleutels uit de omgeving (.env). Ontbreekt een sleutel, dan staat die knop uit.
 * QBICLE_LOGIN_TEST=aan geeft lokaal een testpagina; in productie (NODE_ENV=production) nooit.
 */
export function aanmeldConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AanmeldConfig {
  const v = (k: string) => env[k]?.trim() || undefined;
  const client = (pre: string): OidcClientConfig | undefined => {
    const clientId = v(`${pre}_CLIENT_ID`);
    const clientSecret = v(`${pre}_CLIENT_SECRET`);
    if (!clientId || !clientSecret) return undefined;
    const tenant = v(`${pre}_TENANT`);
    return { clientId, clientSecret, ...(tenant ? { tenant } : {}) };
  };
  const cfg: AanmeldConfig = {};
  const microsoft = client('QBICLE_LOGIN_MICROSOFT');
  const google = client('QBICLE_LOGIN_GOOGLE');
  if (microsoft) cfg.microsoft = microsoft;
  if (google) cfg.google = google;
  if (env.QBICLE_LOGIN_TEST === 'aan') {
    if (env.NODE_ENV === 'production') console.warn('QBICLE_LOGIN_TEST=aan genegeerd: de testpagina voor Microsoft/Google staat in productie altijd uit.');
    else cfg.testmodus = true;
  }
  return cfg;
}
