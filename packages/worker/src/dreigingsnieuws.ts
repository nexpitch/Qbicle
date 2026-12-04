import type pg from 'pg';
import { haalDreigingenOp, many, nieuwsIntervalUur, one, toetsDreigingen, webBronnen, type NieuwsBronnen, type ToetsResultaat } from '@qbicle/platform';
import { recordError } from '@qbicle/ops';
import { meldKanalen, type WorkerContext } from './worker.ts';
import { meldEenmaal } from './meld-eenmaal.ts';

/**
 * Ronde "Raakt dit nieuws jou?" (elk uur of elke dag, zie nieuwsIntervalUur): KEV en EPSS ophalen, alle klanten
 * toetsen, en wie geraakt kan zijn één mail sturen. Draait in de worker naast de scans.
 */

/** Vaste sleutel voor het slot: twee workers halen nooit tegelijk op. */
const NIEUWS_LOCK = 0x51b1c1f;
/**
 * Hoe vaak: elk uur bij het snelle ritme (standaard, 1-12-2026), anders elke ~20 uur zodat het
 * ritme niet elke dag een paar minuten verschuift. NVD halen we alleen op voor nieuwe lekken.
 */
export const NIEUWS_INTERVAL_UUR = 20;

export async function nieuwsNodig(pool: pg.Pool, now = new Date(), intervalUur = nieuwsIntervalUur()): Promise<boolean> {
  const r = await one<{ opgehaald_at: Date | null }>(pool, `SELECT opgehaald_at FROM kennis_bron WHERE bron = 'kev'`);
  return !r?.opgehaald_at || now.getTime() - new Date(r.opgehaald_at).getTime() >= intervalUur * 3600000;
}

export interface NieuwsRonde {
  overgeslagen?: boolean;
  kev: number;
  relevant: number;
  nieuw: number;
  kevBijgewerkt: number;
  gemeld: number;
}

export async function runDreigingsnieuws(ctx: WorkerContext, bronnen: NieuwsBronnen = webBronnen({ nvdApiKey: process.env.QBICLE_NVD_API_KEY || undefined }), now = new Date()): Promise<NieuwsRonde> {
  const client = await ctx.pool.connect();
  try {
    const lock = await one<{ ok: boolean }>(client, 'SELECT pg_try_advisory_lock($1) AS ok', [NIEUWS_LOCK]);
    if (!lock?.ok) return { overgeslagen: true, kev: 0, relevant: 0, nieuw: 0, kevBijgewerkt: 0, gemeld: 0 };
    try {
      const op = await haalDreigingenOp(client, bronnen, now);
      const toets = await toetsDreigingen(client, { now });
      for (const t of toets) await mailNieuws(ctx, t);
      const r = { kev: op.kev, relevant: op.relevant, nieuw: op.nieuw.length, kevBijgewerkt: op.kevBijgewerkt, gemeld: toets.reduce((n, t) => n + t.melden.length, 0) };
      ctx.log?.(`Dreigingsnieuws: ${r.kev} lekken op de KEV-lijst, ${r.relevant} recent in herkenbare software (${r.nieuw} nieuw), ${r.kevBijgewerkt} bestaande lekken nu als actief misbruikt gemarkeerd, ${r.gemeld} signalen.`);
      return r;
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [NIEUWS_LOCK]);
    }
  } catch (err) {
    await recordError(ctx.pool, { source: 'scanner', message: `Dreigingsnieuws mislukt: ${err instanceof Error ? err.message : String(err)}` }).catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Eén mail per klant, alleen bij crit of warn. Een mislukte mail stopt de ronde niet. */
async function mailNieuws(ctx: WorkerContext, toets: ToetsResultaat): Promise<void> {
  // Eén wijziging, één melding: wat al gemeld is, valt eraf.
  await meldEenmaal(ctx.pool, toets.melden, (melden) => verstuurNieuws(ctx, { ...toets, melden }));
}

async function verstuurNieuws(ctx: WorkerContext, t: ToetsResultaat): Promise<'verstuurd' | 'niemand' | 'mislukt'> {
  const viaKanaal = await meldKanalen(ctx, t.organizationId, {
    ernst: t.melden.some((m) => m.ernst === 'crit') ? 'crit' : 'warn',
    titel: 'Een lek in het nieuws kan jullie website raken',
    regels: t.melden.map((m) => m.titel),
    link: `${ctx.appOrigin ?? 'http://localhost:3000'}/o/${t.organizationId}/bewaking#nieuws`,
  });
  // Geen mailer (bijv. sleutel kapot): alleen gemeld als een kanaal het echt afleverde.
  if (!ctx.mailer) return viaKanaal > 0 ? 'verstuurd' : 'mislukt';
  const to = await many<{ email: string }>(
    ctx.pool,
    `SELECT u.email FROM membership m JOIN app_user u ON u.id = m.user_id
      WHERE m.organization_id = $1 AND m.role IN ('eigenaar', 'beheerder') ORDER BY u.email LIMIT 10`,
    [t.organizationId],
  );
  const link = `${ctx.appOrigin ?? 'http://localhost:3000'}/o/${t.organizationId}/bewaking#nieuws`;
  const urgent = t.melden.some((m) => m.ernst === 'crit');
  const subject = urgent ? 'Belangrijk: een lek in het nieuws raakt jullie website' : 'Een lek in het nieuws kan jullie website raken';
  const regels = t.melden.slice(0, 5).map((m) => `- ${m.titel}`).join('\n');
  let verstuurd = false;
  for (const { email } of to) {
    try {
      await ctx.mailer.send({
        to: email,
        subject,
        text:
          `Criminelen misbruiken sinds kort een lek in software die we bij jullie zien draaien:\n\n${regels}\n\n` +
          `We hebben alleen de zichtbare versie vergeleken met de officiële lijst; we hebben niets uitgeprobeerd. ` +
          `In Qbicle staat per website wat je nu moet doen en wie dat kan.\n\n${link}`,
      });
      verstuurd = true;
    } catch {
      // LoggingMailer legt de fout al vast in de cockpit.
    }
  }
  if (!verstuurd) return to.length ? 'mislukt' : 'niemand';
  await ctx.pool.query('UPDATE bewaking_signaal SET gemaild_at = now() WHERE id = ANY($1::uuid[])', [t.melden.map((m) => m.id)]);
  return 'verstuurd';
}
