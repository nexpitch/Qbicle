import { audit, type Actor } from './audit.ts';
import type { Session } from './auth.ts';
import type { Platform } from './context.ts';
import { one, withTransaction } from './db.ts';
import { PlatformError } from './errors.ts';
import { hit } from './ratelimit.ts';
import { newTotpSecret, otpauthUri, verifyTotp } from './totp.ts';

/**
 * Tweestapsverificatie voor gebruikers van de klantomgeving, met een authenticator-app (TOTP).
 *
 * Verplicht voor beheerders en eigenaren van een IT-partner in het partnerportaal (zij kunnen
 * bij veel klanten tegelijk). Het geheim staat versleuteld in de kluis (QBICLE_SECRETS_KEYS),
 * gebonden aan de gebruiker, en elke code werkt maar één keer. Na een geldige code is de sessie
 * "sterk" (user_session.mfa_at). Herstelcodes en reset lopen voorlopig via support (pentestlijst).
 */

type UserActor = Actor & { userId: string };

const MFA_LIMIT = { bucket: 'mfa-gebruiker', max: 6, windowSeconds: 900 } as const;
const ctx = (userId: string) => ({ organizationId: 'qbicle-gebruiker', sourceId: `totp:${userId}` });

function kluis(p: Platform) {
  if (!p.kluis) throw new PlatformError('conflict', 'Tweestapsverificatie is hier nog niet ingesteld (QBICLE_SECRETS_KEYS ontbreekt).');
  return p.kluis;
}

export interface MfaStand {
  ingesteld: boolean;
  /** Deze sessie heeft de tweede stap gedaan. */
  sessieSterk: boolean;
}

export async function mfaStand(p: Platform, session: Pick<Session, 'id' | 'user'>): Promise<MfaStand> {
  const r = await one<{ ingesteld: boolean; sterk: boolean }>(
    p.pool,
    `SELECT EXISTS (SELECT 1 FROM user_mfa WHERE user_id = $1 AND confirmed_at IS NOT NULL) AS ingesteld,
            EXISTS (SELECT 1 FROM user_session WHERE id = $2 AND mfa_at IS NOT NULL) AS sterk`,
    [session.user.id, session.id],
  );
  return { ingesteld: Boolean(r?.ingesteld), sessieSterk: Boolean(r?.ingesteld && r?.sterk) };
}

/** Nieuw geheim voor de authenticator-app. Overschrijft alleen een nog niet bevestigd geheim. */
export async function startMfaInstellen(p: Platform, session: Pick<Session, 'id' | 'user'>): Promise<{ sleutel: string; uri: string }> {
  const k = kluis(p);
  const bestaand = await one<{ confirmed_at: Date | null }>(p.pool, 'SELECT confirmed_at FROM user_mfa WHERE user_id = $1', [session.user.id]);
  if (bestaand?.confirmed_at) throw new PlatformError('conflict', 'Tweestapsverificatie staat al aan.');
  const sleutel = newTotpSecret();
  await p.pool.query(
    `INSERT INTO user_mfa (user_id, secret_sealed) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET secret_sealed = EXCLUDED.secret_sealed, last_step = NULL, created_at = now()
       WHERE user_mfa.confirmed_at IS NULL`,
    [session.user.id, k.seal(sleutel, ctx(session.user.id))],
  );
  return { sleutel, uri: otpauthUri(sleutel, session.user.email, 'Qbicle') };
}

/**
 * Code uit de app controleren. Bij het instellen bevestigt de eerste geldige code het geheim;
 * daarna maakt een geldige code de huidige sessie sterk.
 */
export async function controleerMfaCode(p: Platform, actor: UserActor, session: Pick<Session, 'id' | 'user'>, code: string, nowMs = Date.now()): Promise<MfaStand> {
  const k = kluis(p);
  await hit(p.pool, MFA_LIMIT, session.user.id);
  return withTransaction(p.pool, async (q) => {
    const row = await one<{ secret_sealed: string; confirmed_at: Date | null; last_step: string | null }>(
      q,
      'SELECT secret_sealed, confirmed_at, last_step FROM user_mfa WHERE user_id = $1 FOR UPDATE',
      [session.user.id],
    );
    if (!row) throw new PlatformError('conflict', 'Stel eerst tweestapsverificatie in.');
    const step = verifyTotp(k.open(row.secret_sealed, ctx(session.user.id)), code, nowMs, row.last_step === null ? -1 : Number(row.last_step));
    if (step === undefined) throw new PlatformError('ongeldige_invoer', 'Deze code klopt niet. Kijk in je authenticator-app en probeer de nieuwste code.');
    await q.query('UPDATE user_mfa SET last_step = $2, confirmed_at = coalesce(confirmed_at, now()) WHERE user_id = $1', [session.user.id, step]);
    await q.query('UPDATE user_session SET mfa_at = now() WHERE id = $1 AND user_id = $2', [session.id, session.user.id]);
    await audit(q, actor, { organizationId: null, action: row.confirmed_at ? 'mfa.gecontroleerd' : 'mfa.ingesteld', subject: session.user.id });
    return { ingesteld: true, sessieSterk: true };
  });
}

/** Het nog niet bevestigde geheim, om de QR-code opnieuw te tonen tot de eerste code klopt. */
export async function openstaandeMfaSleutel(p: Platform, session: Pick<Session, 'user'>): Promise<{ sleutel: string; uri: string } | null> {
  if (!p.kluis) return null;
  const row = await one<{ secret_sealed: string }>(p.pool, 'SELECT secret_sealed FROM user_mfa WHERE user_id = $1 AND confirmed_at IS NULL', [session.user.id]);
  if (!row) return null;
  const sleutel = p.kluis.open(row.secret_sealed, ctx(session.user.id));
  return { sleutel, uri: otpauthUri(sleutel, session.user.email, 'Qbicle') };
}
