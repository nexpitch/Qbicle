import { audit, type Actor } from './audit.ts';
import type { Session } from './auth.ts';
import type { Platform } from './context.ts';
import { many, one, withTransaction, type Queryable } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import { isUuid } from './organizations.ts';
import { eisSterkeSessie, portaalToegang } from './partnerportaal.ts';
import { rank } from './roles.ts';

/**
 * Partnercommissie (Erik, 1-12-2026): de klant betaalt zelf aan Qbicle, de IT-partner krijgt een
 * vast percentage (config/abonnementen.json, nu 20%) van elke betaalde klantfactuur, excl. btw.
 *
 * - Commissie ontstaat per klantfactuur, voor de partner die op het moment van de factuur
 *   toegang had tot die klant (bij meer partners: de partner met de oudste toegang). Eén factuur
 *   geeft hooguit één keer commissie (unieke invoice_id), dus berekenen mag vaak en is idempotent.
 * - Uitbetalen vanaf een openstaand saldo (nu €150, config/abonnementen.json): de eigenaar van de partner uploadt een
 *   factuur (pdf) voor precies het openstaande bedrag. De regels worden dan aan die factuur
 *   gekoppeld. Qbicle keurt goed of af (afgewezen = terug naar openstaand) en zet hem op betaald
 *   nadat het geld via de bank is overgemaakt. Qbicle betaalt hier zelf niets uit.
 * - Testfacturen (testbetalingen) tellen alleen buiten productie mee, gemarkeerd als test.
 * - Teruggeboekte betalingen (storno) geven geen commissie; nog niet uitbetaalde commissie
 *   vervalt bij de terugboeking (betaalwebhook.ts).
 */

type UserActor = Actor & { userId: string };
export type UitbetalingStatus = 'ingediend' | 'goedgekeurd' | 'afgewezen' | 'betaald';

export const MAX_FACTUUR_BYTES = 5 * 1024 * 1024;
const testTelt = (env: Record<string, string | undefined> = process.env) => env.NODE_ENV !== 'production';

/** Commissieregels aanmaken voor betaalde klantfacturen die nog geen commissie hebben. */
export async function berekenCommissie(p: Platform, q: Queryable = p.pool, partnerOrgId?: string): Promise<number> {
  const r = await q.query(
    `INSERT INTO partner_commissie (partner_org_id, client_org_id, invoice_id, periode, basis_cents, procent, bedrag_cents, test)
     SELECT DISTINCT ON (i.id) pa.partner_org_id, i.organization_id, i.id,
            date_trunc('month', i.issued_at AT TIME ZONE 'Europe/Amsterdam')::date,
            i.amount_excl_cents, $1::numeric, round(i.amount_excl_cents * $1::numeric / 100)::int, i.test
       FROM invoice i
       JOIN organization o ON o.id = i.organization_id AND o.kind = 'klant'
       JOIN partner_access pa ON pa.client_org_id = i.organization_id
                             AND pa.created_at <= i.issued_at
                             AND (pa.revoked_at IS NULL OR pa.revoked_at > i.issued_at)
       JOIN organization po ON po.id = pa.partner_org_id AND po.kind IN ('it-partner', 'adviseur')
      WHERE i.amount_excl_cents > 0
        AND ($2::boolean OR NOT i.test)
        AND ($3::uuid IS NULL OR pa.partner_org_id = $3::uuid)
        AND NOT EXISTS (SELECT 1 FROM partner_commissie c WHERE c.invoice_id = i.id)
        -- Teruggeboekt (storno): niet betaald, dus geen commissie.
        AND NOT EXISTS (SELECT 1 FROM payment pm WHERE pm.id = i.payment_id AND pm.charged_back_at IS NOT NULL)
      ORDER BY i.id, pa.created_at
     ON CONFLICT (invoice_id) DO NOTHING`,
    [p.catalog.partnerCommissie.procent, testTelt(), partnerOrgId ?? null],
  );
  return r.rowCount ?? 0;
}

export interface CommissieMaand {
  /** Eerste dag van de maand (JJJJ-MM-01). */
  periode: string;
  totaalCenten: number;
  klanten: { klantId: string; naam: string; basisCenten: number; bedragCenten: number; facturen: number; test: boolean }[];
}

export interface Uitbetaling {
  id: string;
  bedragCenten: number;
  factuurnummer: string;
  bestandsnaam: string;
  status: UitbetalingStatus;
  notitie: string | null;
  ingediendDoor: string | null;
  ingediendOp: Date;
  beoordeeldOp: Date | null;
  betaaldOp: Date | null;
  test: boolean;
}

export interface PartnerCommissie {
  partner: { id: string; naam: string };
  procent: number;
  drempelCenten: number;
  /** Nog niet in een ingediende factuur opgenomen. */
  openstaandCenten: number;
  /** Ingediend of goedgekeurd, nog niet betaald. */
  onderwegCenten: number;
  uitbetaaldCenten: number;
  /** Mag deze gebruiker nu een factuur indienen (eigenaar, saldo boven de drempel)? */
  magIndienen: boolean;
  isEigenaar: boolean;
  bevatTest: boolean;
  maanden: CommissieMaand[];
  uitbetalingen: Uitbetaling[];
}

async function toegangFinancieel(p: Platform, session: Pick<Session, 'id' | 'user'>, partnerOrgId: string) {
  const t = await portaalToegang(p, session, partnerOrgId);
  eisSterkeSessie(t);
  // Geld is niet voor lezers: beheerders kijken mee, alleen de eigenaar dient facturen in.
  if (rank(t.rol) < rank('beheerder')) throw new PlatformError('geen_toegang', 'Alleen beheerders en de eigenaar van de partner zien de commissie.');
  return t;
}

const UIT_COLS = `u.id, u.bedrag_cents, u.factuurnummer, u.bestandsnaam, u.status, u.notitie, au.email::text AS door,
                  u.ingediend_at, u.beoordeeld_at, u.betaald_at, u.test`;
type UitRow = {
  id: string;
  bedrag_cents: number;
  factuurnummer: string;
  bestandsnaam: string;
  status: UitbetalingStatus;
  notitie: string | null;
  door: string | null;
  ingediend_at: Date;
  beoordeeld_at: Date | null;
  betaald_at: Date | null;
  test: boolean;
};
const toUit = (r: UitRow): Uitbetaling => ({
  id: r.id,
  bedragCenten: r.bedrag_cents,
  factuurnummer: r.factuurnummer,
  bestandsnaam: r.bestandsnaam,
  status: r.status,
  notitie: r.notitie,
  ingediendDoor: r.door,
  ingediendOp: r.ingediend_at,
  beoordeeldOp: r.beoordeeld_at,
  betaaldOp: r.betaald_at,
  test: r.test,
});

export async function getPartnerCommissie(p: Platform, session: Pick<Session, 'id' | 'user'>, partnerOrgId: string): Promise<PartnerCommissie> {
  const t = await toegangFinancieel(p, session, partnerOrgId);
  await berekenCommissie(p, p.pool, partnerOrgId);
  const regels = await many<{ periode: string; client_org_id: string; naam: string; basis: number; bedrag: number; n: number; test: boolean }>(
    p.pool,
    `SELECT to_char(c.periode, 'YYYY-MM-DD') AS periode, c.client_org_id, o.name AS naam,
            sum(c.basis_cents)::int AS basis, sum(c.bedrag_cents)::int AS bedrag, count(*)::int AS n, bool_or(c.test) AS test
       FROM partner_commissie c JOIN organization o ON o.id = c.client_org_id
      WHERE c.partner_org_id = $1 AND ($2::boolean OR NOT c.test)
      GROUP BY c.periode, c.client_org_id, o.name
      ORDER BY c.periode DESC, bedrag DESC, o.name`,
    [partnerOrgId, testTelt()],
  );
  const saldo = (await one<{ open: number; onderweg: number; betaald: number }>(
    p.pool,
    `SELECT coalesce(sum(c.bedrag_cents) FILTER (WHERE c.uitbetaling_id IS NULL), 0)::int AS open,
            coalesce(sum(c.bedrag_cents) FILTER (WHERE u.status IN ('ingediend', 'goedgekeurd')), 0)::int AS onderweg,
            coalesce(sum(c.bedrag_cents) FILTER (WHERE u.status = 'betaald'), 0)::int AS betaald
       FROM partner_commissie c LEFT JOIN partner_uitbetaling u ON u.id = c.uitbetaling_id
      WHERE c.partner_org_id = $1 AND ($2::boolean OR NOT c.test)`,
    [partnerOrgId, testTelt()],
  ))!;
  const uit = await many<UitRow>(
    p.pool,
    `SELECT ${UIT_COLS} FROM partner_uitbetaling u LEFT JOIN app_user au ON au.id = u.ingediend_door
      WHERE u.partner_org_id = $1 ORDER BY u.ingediend_at DESC LIMIT 50`,
    [partnerOrgId],
  );
  const maanden = new Map<string, CommissieMaand>();
  for (const r of regels) {
    const m = maanden.get(r.periode) ?? { periode: r.periode, totaalCenten: 0, klanten: [] };
    m.totaalCenten += r.bedrag;
    m.klanten.push({ klantId: r.client_org_id, naam: r.naam, basisCenten: r.basis, bedragCenten: r.bedrag, facturen: r.n, test: r.test });
    maanden.set(r.periode, m);
  }
  const regelsCfg = p.catalog.partnerCommissie;
  const isEigenaar = t.rol === 'eigenaar';
  return {
    partner: t.partner,
    procent: regelsCfg.procent,
    drempelCenten: regelsCfg.uitbetaalDrempelCenten,
    openstaandCenten: saldo.open,
    onderwegCenten: saldo.onderweg,
    uitbetaaldCenten: saldo.betaald,
    magIndienen: isEigenaar && saldo.open > 0 && saldo.open >= regelsCfg.uitbetaalDrempelCenten,
    isEigenaar,
    bevatTest: regels.some((r) => r.test),
    maanden: [...maanden.values()],
    uitbetalingen: uit.map(toUit),
  };
}

/** Alleen echte pdf's: begint met %PDF-, niet groter dan 5 MB. */
export function controleerPdf(base64: string): Buffer {
  if (typeof base64 !== 'string' || !/^[A-Za-z0-9+/=\s]+$/.test(base64)) throw new PlatformError('ongeldige_invoer', 'Upload je factuur als pdf.');
  const buf = Buffer.from(base64, 'base64');
  if (buf.length === 0) throw new PlatformError('ongeldige_invoer', 'Upload je factuur als pdf.');
  if (buf.length > MAX_FACTUUR_BYTES) throw new PlatformError('ongeldige_invoer', 'Je factuur is groter dan 5 MB.');
  if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new PlatformError('ongeldige_invoer', 'Upload je factuur als pdf.');
  return buf;
}

/**
 * De eigenaar van de partner dient een factuur in voor het hele openstaande saldo. Het bedrag op de
 * factuur (excl. btw) moet gelijk zijn aan dat saldo; Qbicle controleert de factuur zelf bij goedkeuren.
 */
export async function dienCommissiefactuurIn(
  p: Platform,
  actor: UserActor,
  session: Pick<Session, 'id' | 'user'>,
  partnerOrgId: string,
  input: { factuurnummer: string; bestandBase64: string; bestandsnaam?: string | null },
): Promise<Uitbetaling> {
  const t = await toegangFinancieel(p, session, partnerOrgId);
  if (t.rol !== 'eigenaar') throw new PlatformError('geen_toegang', 'Alleen de eigenaar van de partner dient een factuur in.');
  const nummer = input.factuurnummer.replace(/\s+/g, ' ').trim();
  if (nummer.length < 1 || nummer.length > 60) throw new PlatformError('ongeldige_invoer', 'Vul het nummer van je factuur in.');
  const pdf = controleerPdf(input.bestandBase64);
  const naam = (input.bestandsnaam ?? 'factuur.pdf').replace(/[^\w .()-]+/g, '_').slice(0, 200) || 'factuur.pdf';
  await berekenCommissie(p, p.pool, partnerOrgId);
  return withTransaction(p.pool, async (q) => {
    await q.query('SELECT 1 FROM organization WHERE id = $1 FOR UPDATE', [partnerOrgId]);
    const open = (await one<{ som: number; test: boolean }>(
      q,
      `SELECT coalesce(sum(bedrag_cents), 0)::int AS som, coalesce(bool_or(test), false) AS test
         FROM partner_commissie WHERE partner_org_id = $1 AND uitbetaling_id IS NULL AND ($2::boolean OR NOT test)`,
      [partnerOrgId, testTelt()],
    ))!;
    const drempel = p.catalog.partnerCommissie.uitbetaalDrempelCenten;
    if (open.som <= 0 || open.som < drempel) {
      throw new PlatformError('conflict', `Uitbetalen kan vanaf € ${(drempel / 100).toFixed(2).replace('.', ',')} openstaande commissie.`);
    }
    const dubbel = await one(q, `SELECT 1 FROM partner_uitbetaling WHERE partner_org_id = $1 AND lower(factuurnummer) = lower($2) AND status <> 'afgewezen'`, [partnerOrgId, nummer]);
    if (dubbel) throw new PlatformError('conflict', 'Je hebt al een factuur met dit nummer ingediend.');
    const row = await one<{ id: string }>(
      q,
      `INSERT INTO partner_uitbetaling (partner_org_id, bedrag_cents, factuurnummer, bestand, bestandsnaam, ingediend_door, test)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [partnerOrgId, open.som, nummer, pdf, naam, actor.userId, open.test],
    );
    await q.query(`UPDATE partner_commissie SET uitbetaling_id = $2 WHERE partner_org_id = $1 AND uitbetaling_id IS NULL AND ($3::boolean OR NOT test)`, [
      partnerOrgId,
      row!.id,
      testTelt(),
    ]);
    await audit(q, actor, { organizationId: partnerOrgId, action: 'commissie.factuur_ingediend', subject: row!.id, detail: { bedrag: open.som, factuurnummer: nummer } });
    const r = await one<UitRow>(q, `SELECT ${UIT_COLS} FROM partner_uitbetaling u LEFT JOIN app_user au ON au.id = u.ingediend_door WHERE u.id = $1`, [row!.id]);
    return toUit(r!);
  });
}

/** De geüploade factuur, voor de partner zelf (beheerder of eigenaar). */
export async function getCommissiefactuurBestand(
  p: Platform,
  session: Pick<Session, 'id' | 'user'>,
  partnerOrgId: string,
  uitbetalingId: string,
): Promise<{ bestand: Buffer; bestandsnaam: string }> {
  await toegangFinancieel(p, session, partnerOrgId);
  if (!isUuid(uitbetalingId)) throw notFound('Deze factuur');
  const r = await one<{ bestand: Buffer; bestandsnaam: string }>(
    p.pool,
    'SELECT bestand, bestandsnaam FROM partner_uitbetaling WHERE id = $1 AND partner_org_id = $2',
    [uitbetalingId, partnerOrgId],
  );
  if (!r) throw notFound('Deze factuur');
  return r;
}

// Voor Qbicle (cockpit/opdrachtregel): controleren, goedkeuren of afwijzen, en op betaald zetten. ---

export async function listCommissiefacturen(p: Platform, status?: UitbetalingStatus): Promise<(Uitbetaling & { partner: string; partnerId: string })[]> {
  const rows = await many<UitRow & { partner: string; partner_org_id: string }>(
    p.pool,
    `SELECT ${UIT_COLS}, o.name AS partner, u.partner_org_id
       FROM partner_uitbetaling u JOIN organization o ON o.id = u.partner_org_id LEFT JOIN app_user au ON au.id = u.ingediend_door
      WHERE ($1::text IS NULL OR u.status = $1) ORDER BY u.ingediend_at`,
    [status ?? null],
  );
  return rows.map((r) => ({ ...toUit(r), partner: r.partner, partnerId: r.partner_org_id }));
}

export async function commissiefactuurVoorQbicle(p: Platform, id: string): Promise<{ bestand: Buffer; bestandsnaam: string }> {
  if (!isUuid(id)) throw notFound('Deze factuur');
  const r = await one<{ bestand: Buffer; bestandsnaam: string }>(p.pool, 'SELECT bestand, bestandsnaam FROM partner_uitbetaling WHERE id = $1', [id]);
  if (!r) throw notFound('Deze factuur');
  return r;
}

const OVERGANG: Record<'goedgekeurd' | 'afgewezen' | 'betaald', UitbetalingStatus[]> = {
  goedgekeurd: ['ingediend'],
  afgewezen: ['ingediend', 'goedgekeurd'],
  betaald: ['goedgekeurd'],
};

/**
 * Status wijzigen door Qbicle. Afgewezen: de commissie gaat terug naar openstaand, zodat de partner
 * een verbeterde factuur kan indienen. Betaald: alleen na goedkeuren; het geld gaat via de bank.
 */
export async function zetCommissiefactuurStatus(
  p: Platform,
  actor: Actor,
  id: string,
  status: 'goedgekeurd' | 'afgewezen' | 'betaald',
  notitie?: string | null,
): Promise<Uitbetaling> {
  if (!isUuid(id)) throw notFound('Deze factuur');
  return withTransaction(p.pool, async (q) => {
    const cur = await one<{ status: UitbetalingStatus; partner_org_id: string; bedrag_cents: number }>(
      q,
      'SELECT status, partner_org_id, bedrag_cents FROM partner_uitbetaling WHERE id = $1 FOR UPDATE',
      [id],
    );
    if (!cur) throw notFound('Deze factuur');
    if (!OVERGANG[status].includes(cur.status)) throw new PlatformError('conflict', `Van ${cur.status} naar ${status} kan niet.`);
    const tekst = notitie?.replace(/\s+/g, ' ').trim().slice(0, 1000) || null;
    await q.query(
      `UPDATE partner_uitbetaling SET status = $2, notitie = coalesce($3, notitie),
              beoordeeld_at = CASE WHEN $2 IN ('goedgekeurd', 'afgewezen') THEN now() ELSE beoordeeld_at END,
              betaald_at = CASE WHEN $2 = 'betaald' THEN now() ELSE betaald_at END
        WHERE id = $1`,
      [id, status, tekst],
    );
    if (status === 'afgewezen') await q.query('UPDATE partner_commissie SET uitbetaling_id = NULL WHERE uitbetaling_id = $1', [id]);
    await audit(q, actor, { organizationId: cur.partner_org_id, action: `commissie.factuur_${status}`, subject: id, detail: { bedrag: cur.bedrag_cents, notitie: tekst } });
    const r = await one<UitRow>(q, `SELECT ${UIT_COLS} FROM partner_uitbetaling u LEFT JOIN app_user au ON au.id = u.ingediend_door WHERE u.id = $1`, [id]);
    return toUit(r!);
  });
}
