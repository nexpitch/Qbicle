import type pg from "pg";
import { audit, type Actor } from "./audit.ts";
import type { Platform } from "./context.ts";
import { many, one, withTransaction } from "./db.ts";
import { PlatformError } from "./errors.ts";
import { authorize } from "./organizations.ts";
import { hit, LIMITS } from "./ratelimit.ts";
import { can } from "./roles.ts";
import { hashToken, looksLikeToken, newToken } from "./tokens.ts";
import {
  bevatInlog,
  DATALEK_BEWIJS_SQL,
  datalekStand,
  type DatalekBron,
} from "./datalek.ts";
import { datalekcheckInPakket, eisDatalekcheck } from "./datalek-planning.ts";

/**
 * Losse mailadressen buiten een bevestigd domein (Erik 2-12-2026), bijv. de Gmail van de eigenaar.
 * Het bewijs is een bevestigingslink naar dat adres zelf: wie de mailbox leest, geeft toestemming.
 * - 24 uur geldig, één keer bruikbaar, alleen de SHA-256-hash in de database.
 * - Bevestiging vervalt na een jaar; daarna niets meer opvragen en niets meer tonen.
 * - Adressen op een domein met TXT-record horen bij de domeincheck, niet hier.
 * - Maximaal 10 per organisatie. Geen wachtwoorden, net als bij domeinen.
 * Wie de uitkomst mag zien is jurist-punt 109; voorstel: iedereen die de datalekpagina ziet.
 */
export const MAX_LOSSE_ADRESSEN = 10;
export const ADRES_BEVESTIGING_UUR = 24;
export const ADRES_GELDIG_DAGEN = 365;
const GELDIG_SQL = `(a.bevestigd_at IS NOT NULL AND a.bevestigd_at > now() - interval '${ADRES_GELDIG_DAGEN} days')`;

function normaliseer(adres: string): string {
  const a = adres.trim().toLowerCase();
  const at = a.lastIndexOf("@");
  const local = at > 0 ? a.slice(0, at) : "";
  const host = at > 0 ? a.slice(at + 1) : "";
  if (
    !/^[a-z0-9._%+-]{1,64}$/.test(local) ||
    local.startsWith(".") ||
    local.endsWith(".") ||
    local.includes("..") ||
    !/^[a-z0-9.-]{1,253}\.[a-z]{2,63}$/.test(host)
  ) {
    throw new PlatformError(
      "ongeldige_invoer",
      "Vul een geldig e-mailadres in.",
    );
  }
  return a;
}

export async function voegDatalekAdresToe(
  p: Platform,
  actor: Actor & { userId: string; email?: string | null },
  organizationId: string,
  adresRuw: string,
): Promise<{ ok: true; adres: string }> {
  await authorize(
    p.pool,
    actor.userId,
    organizationId,
    "bevindingen:accepteren",
  );
  await eisDatalekcheck(p, p.pool, organizationId);
  const adres = normaliseer(adresRuw);
  const host = adres.slice(adres.lastIndexOf("@") + 1);
  const domein = await one<{ name: string }>(
    p.pool,
    `SELECT d.name FROM domain d WHERE d.organization_id = $1 AND ${DATALEK_BEWIJS_SQL} AND ($2 = d.name OR $2 LIKE '%.' || d.name)`,
    [organizationId, host],
  );
  if (domein)
    throw new PlatformError(
      "conflict",
      `Dit adres valt al onder ${domein.name}: dat domein controleren we in zijn geheel.`,
    );
  const n = await one<{ n: number }>(
    p.pool,
    "SELECT count(*)::int AS n FROM datalek_adres WHERE organization_id = $1",
    [organizationId],
  );
  if ((n?.n ?? 0) >= MAX_LOSSE_ADRESSEN)
    throw new PlatformError(
      "conflict",
      `Je kunt maximaal ${MAX_LOSSE_ADRESSEN} losse adressen toevoegen.`,
    );
  await hit(p.pool, LIMITS.datalekAdresmailPerOrg, organizationId);
  const { token, hash } = newToken("datalekadres");
  await p.pool.query(
    `INSERT INTO datalek_adres (organization_id, adres, toegevoegd_door, token_hash, token_verloopt_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(hours => $5))
     ON CONFLICT (organization_id, adres) DO UPDATE SET token_hash = EXCLUDED.token_hash, token_verloopt_at = EXCLUDED.token_verloopt_at`,
    [organizationId, adres, actor.userId, hash, ADRES_BEVESTIGING_UUR],
  );
  const org = await one<{ name: string }>(
    p.pool,
    "SELECT name FROM organization WHERE id = $1",
    [organizationId],
  );
  // Geen adres in het audit-log: alleen dat het gebeurde.
  await audit(p.pool, actor, {
    organizationId,
    action: "datalek.adres_toegevoegd",
  });
  await p.mailer.send({
    to: adres,
    subject: "Mag Qbicle dit adres controleren op datalekken?",
    text:
      `${actor.email ?? "Iemand"} van ${org?.name ?? "een organisatie"} wil via Qbicle laten controleren of ${adres} voorkomt in bekende datalekken.\n\n` +
      `Dan ziet ${org?.name ?? "die organisatie"} in welke lekken dit adres stond, wanneer, en welk soort gegevens. Nooit wachtwoorden.\n\n` +
      `Goed zo? Bevestig het via deze link (${ADRES_BEVESTIGING_UUR} uur geldig):\n` +
      `${p.config.appOrigin}/datalek-adres-bevestigen#token=${token}\n\n` +
      `Ken je dit verzoek niet? Doe dan niets. Zonder bevestiging controleren we niets.`,
  });
  return { ok: true, adres };
}

/** De link uit de mail. Geen account nodig: wie de mailbox leest, bevestigt. */
export async function bevestigDatalekAdres(
  p: Platform,
  token: string,
  actor: Actor,
): Promise<{ adres: string }> {
  const ongeldig = new PlatformError(
    "verlopen",
    "Deze bevestigingslink is verlopen of al gebruikt.",
  );
  if (!looksLikeToken("datalekadres", token)) throw ongeldig;
  const r = await one<{ adres: string; organization_id: string }>(
    p.pool,
    `UPDATE datalek_adres SET bevestigd_at = now(), token_hash = NULL, token_verloopt_at = NULL
      WHERE token_hash = $1 AND token_verloopt_at > now() RETURNING adres, organization_id`,
    [hashToken(token)],
  );
  if (!r) throw ongeldig;
  await audit(p.pool, actor, {
    organizationId: r.organization_id,
    action: "datalek.adres_bevestigd",
  });
  return { adres: r.adres };
}

export async function verwijderDatalekAdres(
  p: Platform,
  actor: Actor & { userId: string },
  organizationId: string,
  id: string,
): Promise<{ ok: true }> {
  await authorize(
    p.pool,
    actor.userId,
    organizationId,
    "bevindingen:accepteren",
  );
  const r = await p.pool.query(
    "DELETE FROM datalek_adres WHERE id = $1 AND organization_id = $2",
    [id, organizationId],
  );
  if (!r.rowCount)
    throw new PlatformError("niet_gevonden", "Adres niet gevonden.");
  await audit(p.pool, actor, {
    organizationId,
    action: "datalek.adres_verwijderd",
  });
  return { ok: true };
}

export interface LosAdres {
  id: string;
  adres: string;
  stand: "wacht_op_bevestiging" | "verlopen" | "bevestigd";
  gecontroleerd: Date | null;
  /** Alleen bij een geldige bevestiging. */
  lekken: { titel: string; datum: string | null; gegevens: string[] }[];
  inlog: boolean;
}

export async function getLosseAdressen(
  p: Platform,
  userId: string,
  organizationId: string,
): Promise<{ adressen: LosAdres[]; magBeheren: boolean; max: number }> {
  const access = await authorize(
    p.pool,
    userId,
    organizationId,
    "bevindingen:lezen",
  );
  const rijen = await many<{
    id: string;
    adres: string;
    geldig: boolean;
    bevestigd_at: Date | null;
    gecontroleerd_at: Date | null;
  }>(
    p.pool,
    `SELECT a.id, a.adres, ${GELDIG_SQL} AS geldig, a.bevestigd_at, a.gecontroleerd_at FROM datalek_adres a WHERE a.organization_id = $1 ORDER BY a.adres`,
    [organizationId],
  );
  const treffers = await many<{
    adres_id: string;
    lek_titel: string;
    lek_datum: string | null;
    gegevens: string[];
  }>(
    p.pool,
    `SELECT t.adres_id, t.lek_titel, to_char(t.lek_datum, 'YYYY-MM-DD') AS lek_datum, t.gegevens
       FROM datalek_adres_treffer t JOIN datalek_adres a ON a.id = t.adres_id
      WHERE a.organization_id = $1 AND ${GELDIG_SQL} ORDER BY t.lek_datum DESC NULLS LAST`,
    [organizationId],
  );
  return {
    magBeheren: can(access, "bevindingen:accepteren"),
    max: MAX_LOSSE_ADRESSEN,
    adressen: rijen.map((r) => {
      const lekken = r.geldig
        ? treffers
            .filter((t) => t.adres_id === r.id)
            .map((t) => ({
              titel: t.lek_titel,
              datum: t.lek_datum,
              gegevens: t.gegevens,
            }))
        : [];
      return {
        id: r.id,
        adres: r.adres,
        stand: r.geldig
          ? "bevestigd"
          : r.bevestigd_at
            ? "verlopen"
            : "wacht_op_bevestiging",
        gecontroleerd: r.geldig ? r.gecontroleerd_at : null,
        lekken,
        inlog: lekken.some((l) => bevatInlog(l.gegevens)),
      };
    }),
  };
}

/** Controleert één bevestigd adres. Zonder geldige bevestiging vragen we de bron niets. */
export async function controleerLosAdres(
  pool: pg.Pool,
  bron: DatalekBron,
  adresId: string,
  now = new Date(),
): Promise<{ status: string; nieuw: number }> {
  const a = await one<{ adres: string; geldig: boolean }>(
    pool,
    `SELECT a.adres, ${GELDIG_SQL} AS geldig FROM datalek_adres a WHERE a.id = $1`,
    [adresId],
  );
  if (!a?.geldig || !bron.zoekAdres) return { status: "onbevestigd", nieuw: 0 };
  const antwoord = await bron.zoekAdres(a.adres);
  return withTransaction(pool, async (q) => {
    await q.query(
      "UPDATE datalek_adres SET gecontroleerd_at = $2, status = $3 WHERE id = $1",
      [adresId, now, antwoord.status],
    );
    if (antwoord.status !== "ok") return { status: antwoord.status, nieuw: 0 };
    let nieuw = 0;
    for (const t of antwoord.treffers) {
      const r = await q.query(
        `INSERT INTO datalek_adres_treffer (adres_id, lek, lek_titel, lek_datum, gegevens, eerst_gezien) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (adres_id, lek) DO UPDATE SET lek_titel = EXCLUDED.lek_titel, gegevens = EXCLUDED.gegevens RETURNING (xmax = 0) AS nieuw`,
        [adresId, t.lek, t.titel, t.datum, t.gegevens, now],
      );
      if (r.rows[0]?.nieuw) nieuw++;
    }
    return { status: "ok", nieuw };
  });
}

/**
 * Losse adressen die de worker nu mag controleren: bevestigd, en nog nooit of langer dan een kwartaal geleden
 * gecontroleerd. Zoeken op adres valt onder de minuutlimiet van HIBP, niet onder het domeinbudget.
 */
export async function losseAdressenVoorControle(
  p: Pick<Platform, "pool" | "catalog">,
  env: NodeJS.ProcessEnv = process.env,
  max = 50,
): Promise<string[]> {
  if (datalekStand(env) !== "aan") return [];
  const r = await many<{ id: string; organization_id: string }>(
    p.pool,
    `SELECT a.id, a.organization_id FROM datalek_adres a JOIN organization o ON o.id = a.organization_id AND o.kind = 'klant'
      WHERE ${GELDIG_SQL} AND (a.gecontroleerd_at IS NULL OR a.gecontroleerd_at < now() - interval '91 days')
      ORDER BY a.gecontroleerd_at NULLS FIRST LIMIT $1`,
    [max],
  );
  const inPakket = new Map<string, boolean>();
  const uit: string[] = [];
  for (const x of r) {
    if (!inPakket.has(x.organization_id))
      inPakket.set(
        x.organization_id,
        (await datalekcheckInPakket(p, p.pool, x.organization_id)).ok,
      );
    if (inPakket.get(x.organization_id)) uit.push(x.id);
  }
  return uit;
}
