import type pg from "pg";
import { audit, type Actor } from "./audit.ts";
import type { Platform } from "./context.ts";
import { many, one, withTransaction, type Queryable } from "./db.ts";
import { PlatformError, type Upgrade } from "./errors.ts";
import { authorize } from "./organizations.ts";
import { can } from "./roles.ts";
import {
  geldendPakket,
  nietInPakketFout,
  nietInPakketZin,
  pakketHeeft,
  upgradeKnop,
  upgradeNaar,
} from "./pakketfuncties.ts";
import {
  DATALEK_BEWIJS_SQL,
  datalekStand,
  datalekTestdomeinen,
  nepHibpFetch,
  type DatalekBron,
} from "./datalek.ts";

/**
 * Datalekcheck slim inplannen (Erik 2-12-2026, docs/datalekcheck-planning.md).
 *
 * - Elk domein met TXT-record krijgt één eerste controle. Daarna controleert Qbicle zelf, in het ritme dat
 *   de klant kiest: elke maand, elk kwartaal (standaard) of alleen op verzoek.
 * - Staat er een nieuw lek in de openbare lijst van HIBP (gratis, zonder sleutel), dan kijken we eerder,
 *   maar nooit vaker dan eens per 7 dagen per domein.
 * - Alles binnen een maandbudget voor alle klanten samen (QBICLE_DATALEK_MAANDBUDGET, standaard 50). Wat niet
 *   past, schuift door naar de volgende ronde; de klant ziet "in de wachtrij", nooit "in orde".
 * - Alleen voor organisaties met "datalekcheck" in het pakket (Business en Corporate, zie datalekcheckInPakket).
 */

export type DatalekRitme = "maand" | "kwartaal" | "op_verzoek";
export const DATALEK_RITMES: readonly DatalekRitme[] = [
  "maand",
  "kwartaal",
  "op_verzoek",
];
export const RITME_DAGEN: Record<
  Exclude<DatalekRitme, "op_verzoek">,
  number
> = { maand: 30, kwartaal: 91 };
export const RITME_NAAM: Record<DatalekRitme, string> = {
  maand: "Elke maand",
  kwartaal: "Elk kwartaal",
  op_verzoek: "Alleen als ik erom vraag",
};
/** Nooit vaker dan dit per domein, ook niet bij een nieuw lek of op verzoek. */
export const MIN_DAGEN_TUSSEN = 7;

export type ZoekReden = "eerste" | "nieuw_lek" | "ritme" | "op_verzoek";

export function datalekMaandbudget(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const n = Number.parseInt(env.QBICLE_DATALEK_MAANDBUDGET ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 100_000) : 50;
}

/**
 * Pakketschakelaar (Erik 2-12-2026): de datalekcheck via HIBP (domeinen, losse adressen, automatisch inplannen)
 * zit voor nu alleen in Business en Corporate (config/abonnementen.json, "datalekcheck" in nietInbegrepen bij
 * Start, MKB en het basisaccount). MKB en Start krijgen alleen de gratis wachtwoordcheck en de lekkenlijst.
 */
export async function datalekcheckInPakket(
  p: Pick<Platform, "catalog">,
  q: Queryable,
  organizationId: string,
): Promise<{
  ok: boolean;
  pakket: string | null;
  zin: string | null;
  upgrade: Upgrade | null;
}> {
  const g = await geldendPakket(p, q, organizationId);
  if (pakketHeeft(g, "datalekcheck"))
    return { ok: true, pakket: g.naam, zin: null, upgrade: null };
  const naar = upgradeNaar(
    p.catalog,
    "datalekcheck",
    g.soort === "pakket" ? g.plan : undefined,
  );
  return {
    ok: false,
    pakket: g.naam,
    zin: nietInPakketZin("datalekcheck", g.naam ?? "je pakket", naar),
    upgrade: naar ? upgradeKnop(organizationId, naar) : null,
  };
}

export async function eisDatalekcheck(
  p: Pick<Platform, "catalog">,
  q: Queryable,
  organizationId: string,
): Promise<void> {
  const g = await geldendPakket(p, q, organizationId);
  if (!pakketHeeft(g, "datalekcheck"))
    throw nietInPakketFout(p, organizationId, g, "datalekcheck");
}

/** Zoekopdrachten deze kalendermaand (Nederlandse tijd), voor alle klanten samen. */
export async function datalekGebruiktDezeMaand(
  q: Queryable,
  now = new Date(),
): Promise<number> {
  const r = await one<{ n: number }>(
    q,
    `SELECT count(*)::int AS n FROM datalek_zoekopdracht
      WHERE at >= (date_trunc('month', $1::timestamptz AT TIME ZONE 'Europe/Amsterdam') AT TIME ZONE 'Europe/Amsterdam')`,
    [now],
  );
  return r?.n ?? 0;
}

interface Kandidaat {
  id: string;
  organization_id: string;
  naam: string;
  laatst: Date | null;
  aangevraagd: Date | null;
  ritme: DatalekRitme;
  bij_nieuw_lek: boolean;
  nieuw_lek: boolean;
}

async function kandidaten(
  q: Queryable,
  alleen?: string[],
  organizationId?: string,
  bronVerificatie = false,
): Promise<Kandidaat[]> {
  return many<Kandidaat>(
    q,
    `SELECT d.id, d.organization_id, d.name::text AS naam, c.gecontroleerd_at AS laatst, a.aangevraagd_at AS aangevraagd,
            COALESCE(i.ritme, 'kwartaal') AS ritme, COALESCE(i.bij_nieuw_lek, true) AS bij_nieuw_lek,
            (c.gecontroleerd_at IS NOT NULL AND EXISTS (SELECT 1 FROM datalek_lek l WHERE NOT l.overslaan AND l.toegevoegd_at > c.gecontroleerd_at)) AS nieuw_lek
       FROM domain d JOIN organization o ON o.id = d.organization_id AND o.kind = 'klant'
       LEFT JOIN datalek_controle c ON c.domain_id = d.id
       LEFT JOIN datalek_aanvraag a ON a.domain_id = d.id
       LEFT JOIN datalek_instelling i ON i.organization_id = d.organization_id
      WHERE ${DATALEK_BEWIJS_SQL}
        AND ($1::text[] IS NULL OR d.name = ANY($1::text[]))
        AND ($2::uuid IS NULL OR d.organization_id = $2)
        -- Bron met eigen domeinverificatie (HIBP): pas vragen als de bron het domein ook geverifieerd heeft.
        AND (NOT $3::boolean OR EXISTS (SELECT 1 FROM datalek_bron_verificatie v WHERE v.domain_id = d.id AND v.geverifieerd_at IS NOT NULL))
      ORDER BY c.gecontroleerd_at NULLS FIRST, d.name COLLATE "C"
      LIMIT 2000`,
    [alleen ?? null, organizationId ?? null, bronVerificatie],
  );
}

const DAG = 24 * 3600_000;

/** Waarom dit domein nu aan de beurt is, of null. Puur, zodat de klantpagina en de worker hetzelfde rekenen. */
export function redenVoor(
  k: Pick<
    Kandidaat,
    "laatst" | "aangevraagd" | "ritme" | "bij_nieuw_lek" | "nieuw_lek"
  >,
  automatisch: boolean,
  now: Date,
): ZoekReden | null {
  if (!k.laatst) return "eerste";
  const sinds = now.getTime() - k.laatst.getTime();
  if (sinds < MIN_DAGEN_TUSSEN * DAG) return null;
  if (k.aangevraagd && k.aangevraagd > k.laatst) return "op_verzoek";
  if (!automatisch || k.ritme === "op_verzoek") return null;
  if (k.bij_nieuw_lek && k.nieuw_lek) return "nieuw_lek";
  if (sinds >= RITME_DAGEN[k.ritme] * DAG) return "ritme";
  return null;
}

const VOLGORDE: Record<ZoekReden, number> = {
  eerste: 0,
  op_verzoek: 1,
  nieuw_lek: 2,
  ritme: 3,
};

/**
 * Welke domeinen de worker nu mag laten controleren, in volgorde, binnen het maandbudget.
 * Uit: niets. Test: alleen de testdomeinen. Aan: iedereen met een TXT-record.
 */
export async function datalekPlanning(
  p: Pick<Platform, "pool" | "catalog">,
  env: NodeJS.ProcessEnv = process.env,
  now = new Date(),
  max = 20,
  /** De bron verifieert domeinen zelf (HIBP): alleen domeinen die daar al geverifieerd zijn. */
  bronVerificatie = false,
): Promise<{ domainId: string; reden: ZoekReden }[]> {
  const stand = datalekStand(env);
  if (stand === "uit") return [];
  const ruimte = Math.max(
    0,
    datalekMaandbudget(env) - (await datalekGebruiktDezeMaand(p.pool, now)),
  );
  if (!ruimte) return [];
  const rijen = await kandidaten(
    p.pool,
    stand === "test" ? datalekTestdomeinen(env) : undefined,
    undefined,
    bronVerificatie,
  );
  const auto = new Map<string, boolean>();
  const uit: { domainId: string; reden: ZoekReden; laatst: number }[] = [];
  for (const k of rijen) {
    if (!auto.has(k.organization_id))
      auto.set(
        k.organization_id,
        (await datalekcheckInPakket(p, p.pool, k.organization_id)).ok,
      );
    // Niet in het pakket: helemaal niets opvragen, ook geen eerste controle.
    if (!auto.get(k.organization_id)) continue;
    const reden = redenVoor(k, true, now);
    if (reden)
      uit.push({ domainId: k.id, reden, laatst: k.laatst?.getTime() ?? 0 });
  }
  uit.sort(
    (a, b) => VOLGORDE[a.reden] - VOLGORDE[b.reden] || a.laatst - b.laatst,
  );
  return uit
    .slice(0, Math.min(max, ruimte))
    .map(({ domainId, reden }) => ({ domainId, reden }));
}

export interface DatalekInstelling {
  ritme: DatalekRitme;
  bijNieuwLek: boolean;
  /** Pakketschakelaar. Uit: alleen eerste controle en op verzoek, met één zin en een upgradeknop. */
  automatisch: { ok: boolean; zin: string | null; upgrade: Upgrade | null };
  magWijzigen: boolean;
  domeinen: {
    id: string;
    naam: string;
    laatst: Date | null;
    /** Verwachte volgende controle; null = alleen op verzoek. */
    volgende: Date | null;
    aangevraagd: boolean;
    /** Nu al aan de beurt, maar het budget van deze maand is op: schuift door. */
    wachtrij: boolean;
    magAanvragen: boolean;
  }[];
}

export async function getDatalekInstelling(
  p: Platform,
  userId: string,
  organizationId: string,
  env: NodeJS.ProcessEnv = process.env,
  now = new Date(),
): Promise<DatalekInstelling> {
  const access = await authorize(
    p.pool,
    userId,
    organizationId,
    "bevindingen:lezen",
  );
  const i = await one<{ ritme: DatalekRitme; bij_nieuw_lek: boolean }>(
    p.pool,
    "SELECT ritme, bij_nieuw_lek FROM datalek_instelling WHERE organization_id = $1",
    [organizationId],
  );
  const t = await datalekcheckInPakket(p, p.pool, organizationId);
  const ritme = t.ok ? (i?.ritme ?? "kwartaal") : "op_verzoek";
  const vol =
    datalekMaandbudget(env) - (await datalekGebruiktDezeMaand(p.pool, now)) <=
    0;
  const rijen = t.ok ? await kandidaten(p.pool, undefined, organizationId) : [];
  return {
    ritme,
    bijNieuwLek: t.ok ? (i?.bij_nieuw_lek ?? true) : false,
    automatisch: { ok: t.ok, zin: t.zin, upgrade: t.upgrade },
    magWijzigen: t.ok && can(access, "bevindingen:accepteren"),
    domeinen: rijen.map((k) => {
      const reden = redenVoor(
        { ...k, ritme, bij_nieuw_lek: t.ok ? k.bij_nieuw_lek : false },
        t.ok,
        now,
      );
      const volgende = !k.laatst
        ? now
        : reden
          ? now
          : t.ok && ritme !== "op_verzoek"
            ? new Date(k.laatst.getTime() + RITME_DAGEN[ritme] * DAG)
            : null;
      return {
        id: k.id,
        naam: k.naam,
        laatst: k.laatst,
        volgende,
        aangevraagd: Boolean(
          k.aangevraagd && (!k.laatst || k.aangevraagd > k.laatst),
        ),
        wachtrij: Boolean(reden) && vol,
        magAanvragen:
          t.ok &&
          can(access, "bevindingen:accepteren") &&
          Boolean(k.laatst) &&
          now.getTime() - k.laatst!.getTime() >= MIN_DAGEN_TUSSEN * DAG,
      };
    }),
  };
}

export async function setDatalekInstelling(
  p: Platform,
  actor: Actor & { userId: string },
  organizationId: string,
  input: { ritme: DatalekRitme; bijNieuwLek: boolean },
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ ok: true }> {
  await authorize(
    p.pool,
    actor.userId,
    organizationId,
    "bevindingen:accepteren",
  );
  if (!DATALEK_RITMES.includes(input.ritme))
    throw new PlatformError(
      "ongeldige_invoer",
      "Kies hoe vaak we controleren.",
    );
  await eisDatalekcheck(p, p.pool, organizationId);
  await p.pool.query(
    `INSERT INTO datalek_instelling (organization_id, ritme, bij_nieuw_lek, gewijzigd_at, gewijzigd_door) VALUES ($1, $2, $3, now(), $4)
     ON CONFLICT (organization_id) DO UPDATE SET ritme = EXCLUDED.ritme, bij_nieuw_lek = EXCLUDED.bij_nieuw_lek, gewijzigd_at = now(), gewijzigd_door = EXCLUDED.gewijzigd_door`,
    [organizationId, input.ritme, input.bijNieuwLek, actor.userId],
  );
  await audit(p.pool, actor, {
    organizationId,
    action: "datalek.instelling",
    detail: { ritme: input.ritme, bij_nieuw_lek: input.bijNieuwLek },
  });
  return { ok: true };
}

/** Knop "Nu controleren": alleen met TXT-record en niet vaker dan eens per 7 dagen. De worker pakt hem binnen het budget. */
export async function vraagDatalekControleAan(
  p: Platform,
  actor: Actor & { userId: string },
  organizationId: string,
  domainId: string,
  now = new Date(),
): Promise<{ ok: true }> {
  await authorize(
    p.pool,
    actor.userId,
    organizationId,
    "bevindingen:accepteren",
  );
  await eisDatalekcheck(p, p.pool, organizationId);
  const d = await one<{ bewijs: boolean; laatst: Date | null }>(
    p.pool,
    `SELECT ${DATALEK_BEWIJS_SQL} AS bewijs, c.gecontroleerd_at AS laatst FROM domain d LEFT JOIN datalek_controle c ON c.domain_id = d.id WHERE d.id = $1 AND d.organization_id = $2`,
    [domainId, organizationId],
  );
  if (!d) throw new PlatformError("niet_gevonden", "Domein niet gevonden.");
  if (!d.bewijs)
    throw new PlatformError(
      "niet_geverifieerd",
      "Zet eerst het TXT-record met jullie Qbicle-code.",
    );
  if (d.laatst && now.getTime() - d.laatst.getTime() < MIN_DAGEN_TUSSEN * DAG) {
    throw new PlatformError(
      "te_veel_verzoeken",
      `Dit domein is minder dan ${MIN_DAGEN_TUSSEN} dagen geleden gecontroleerd. Probeer het later opnieuw.`,
    );
  }
  await p.pool.query(
    `INSERT INTO datalek_aanvraag (domain_id, aangevraagd_at, aangevraagd_door) VALUES ($1, $2, $3)
     ON CONFLICT (domain_id) DO UPDATE SET aangevraagd_at = EXCLUDED.aangevraagd_at, aangevraagd_door = EXCLUDED.aangevraagd_door`,
    [domainId, now, actor.userId],
  );
  await audit(p.pool, actor, {
    organizationId,
    action: "datalek.aangevraagd",
    subject: domainId,
  });
  return { ok: true };
}

interface HibpCatalogusLek {
  Name: string;
  Title?: string;
  Domain?: string;
  BreachDate?: string;
  AddedDate?: string;
  PwnCount?: number;
  DataClasses?: string[];
  IsSensitive?: boolean;
  IsFabricated?: boolean;
  IsSpamList?: boolean;
  IsRetired?: boolean;
  IsVerified?: boolean;
}

/**
 * Werkt de openbare lijst met lekken bij (GET /api/v3/breaches: gratis, geen sleutel, mag commercieel; bron
 * vermelden). Eens per dag is genoeg. Alleen metadata; nooit adressen.
 */
export async function werkLekkenlijstBij(
  q: pg.Pool,
  opts: { fetch?: typeof fetch; now?: Date; force?: boolean } = {},
): Promise<{ bijgewerkt: boolean; lekken: number; nieuw: number }> {
  const now = opts.now ?? new Date();
  if (!opts.force) {
    const r = await one<{ at: Date | null }>(
      q,
      "SELECT max(bijgewerkt_at) AS at FROM datalek_lek",
    );
    if (r?.at && now.getTime() - r.at.getTime() < 20 * 3600_000)
      return { bijgewerkt: false, lekken: 0, nieuw: 0 };
  }
  const res = await (opts.fetch ?? fetch)(
    "https://haveibeenpwned.com/api/v3/breaches",
    {
      headers: {
        "user-agent": "Qbicle-datalekcheck",
        accept: "application/json",
      },
      signal: AbortSignal.timeout(20_000),
    },
  );
  if (!res.ok) throw new Error(`lijst met lekken: HTTP ${res.status}`);
  const lijst = (await res.json()) as HibpCatalogusLek[];
  if (!Array.isArray(lijst)) throw new Error("lijst met lekken: onleesbaar");
  let nieuw = 0;
  await withTransaction(q, async (t) => {
    for (const l of lijst) {
      if (!l?.Name || typeof l.Name !== "string") continue;
      const toegevoegd = Date.parse(l.AddedDate ?? "");
      const r = await one<{ nieuw: boolean }>(
        t,
        `INSERT INTO datalek_lek (naam, titel, website, lek_datum, toegevoegd_at, aantal, gegevens, overslaan, bijgewerkt_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (naam) DO UPDATE SET titel = EXCLUDED.titel, website = EXCLUDED.website, lek_datum = EXCLUDED.lek_datum, aantal = EXCLUDED.aantal,
               gegevens = EXCLUDED.gegevens, overslaan = EXCLUDED.overslaan, bijgewerkt_at = EXCLUDED.bijgewerkt_at
         RETURNING (xmax = 0) AS nieuw`,
        [
          l.Name.slice(0, 200),
          (l.Title || l.Name).slice(0, 200),
          l.Domain ? l.Domain.slice(0, 253) : null,
          /^\d{4}-\d{2}-\d{2}$/.test(l.BreachDate ?? "") ? l.BreachDate : null,
          new Date(Number.isFinite(toegevoegd) ? toegevoegd : now.getTime()),
          Number.isFinite(l.PwnCount) ? l.PwnCount : null,
          (l.DataClasses ?? [])
            .filter((x) => typeof x === "string")
            .slice(0, 50),
          Boolean(
            l.IsSensitive || l.IsFabricated || l.IsSpamList || l.IsRetired,
          ),
          now,
        ],
      );
      if (r?.nieuw) nieuw++;
    }
  });
  return { bijgewerkt: true, lekken: lijst.length, nieuw };
}

/** Bron voor de lekkenlijst: echte HIBP, of de nagemaakte bij QBICLE_DATALEK_BRON=nep-hibp/test (nooit in productie). */
export function lekkenlijstFetch(
  env: NodeJS.ProcessEnv = process.env,
): typeof fetch {
  const soort = (env.QBICLE_DATALEK_BRON ?? "hibp").trim().toLowerCase();
  if (
    (soort === "nep-hibp" || soort === "test") &&
    env.NODE_ENV !== "production"
  )
    return nepHibpFetch;
  return fetch;
}

/**
 * Domeinverificatie bij de bron (HIBP Pro): HIBP wil elk klantdomein zelf geverifieerd zien. De worker vraagt per
 * domein met ons TXT-record (en in het pakket) een eigen TXT-waarde aan, de klant zet die als tweede regel op het
 * domein (zie "Alvast klaarzetten"), en zodra wij die regel in de DNS zien, laten we HIBP controleren.
 * Eerste 14 dagen hooguit eens per uur, daarna eens per dag.
 */
export async function regelBronVerificatie(
  p: Pick<Platform, "pool" | "catalog" | "dns">,
  bron: DatalekBron,
  env: NodeJS.ProcessEnv = process.env,
  now = new Date(),
  max = 50,
): Promise<{ aangevraagd: number; geverifieerd: number }> {
  if (
    !bron.vraagVerificatieAan ||
    !bron.controleerVerificatie ||
    datalekStand(env) === "uit"
  )
    return { aangevraagd: 0, geverifieerd: 0 };
  const alleen = datalekStand(env) === "test" ? datalekTestdomeinen(env) : null;
  let aangevraagd = 0;
  let geverifieerd = 0;
  const nieuw = await many<{
    id: string;
    name: string;
    organization_id: string;
  }>(
    p.pool,
    `SELECT d.id, d.name::text AS name, d.organization_id FROM domain d JOIN organization o ON o.id = d.organization_id AND o.kind = 'klant'
      WHERE ${DATALEK_BEWIJS_SQL} AND NOT EXISTS (SELECT 1 FROM datalek_bron_verificatie v WHERE v.domain_id = d.id)
        AND ($1::text[] IS NULL OR d.name = ANY($1::text[]))
      ORDER BY d.name COLLATE "C" LIMIT $2`,
    [alleen, max],
  );
  const inPakket = new Map<string, boolean>();
  for (const d of nieuw) {
    if (!inPakket.has(d.organization_id))
      inPakket.set(
        d.organization_id,
        (await datalekcheckInPakket(p, p.pool, d.organization_id)).ok,
      );
    if (!inPakket.get(d.organization_id)) continue;
    const r = await bron.vraagVerificatieAan(d.name);
    if (r.status === "mislukt") continue;
    await p.pool.query(
      `INSERT INTO datalek_bron_verificatie (domain_id, bron, txt_waarde, aangevraagd_at, geverifieerd_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (domain_id) DO NOTHING`,
      [
        d.id,
        bron.naam,
        r.status === "ok" ? r.txt : "(al geverifieerd)",
        now,
        r.status === "al_geverifieerd" ? now : null,
      ],
    );
    if (r.status === "ok") aangevraagd++;
    else geverifieerd++;
  }
  const open = await many<{
    domain_id: string;
    name: string;
    txt_waarde: string;
  }>(
    p.pool,
    `SELECT v.domain_id, d.name::text AS name, v.txt_waarde FROM datalek_bron_verificatie v JOIN domain d ON d.id = v.domain_id
      WHERE v.geverifieerd_at IS NULL AND ${DATALEK_BEWIJS_SQL}
        AND ($1::text[] IS NULL OR d.name = ANY($1::text[]))
        AND (v.laatste_poging_at IS NULL
             OR (v.aangevraagd_at > $3::timestamptz - interval '14 days' AND v.laatste_poging_at < $3::timestamptz - interval '1 hour')
             OR v.laatste_poging_at < $3::timestamptz - interval '1 day')
      ORDER BY v.laatste_poging_at NULLS FIRST LIMIT $2`,
    [alleen, max, now],
  );
  for (const v of open) {
    // Eerst zelf kijken of de regel er staat: scheelt vragen aan de bron.
    const records = await p.dns
      .resolveTxt(v.name, v.name)
      .catch(() => [] as string[]);
    const staat = records.some(
      (r) =>
        r
          .trim()
          .replace(/^"+|"+$/g, "")
          .trim() === v.txt_waarde,
    );
    let fout: string | null = staat
      ? null
      : "regel nog niet gevonden in de DNS";
    if (staat) {
      const r = await bron.controleerVerificatie(v.name);
      if (r.status === "ok") {
        await p.pool.query(
          "UPDATE datalek_bron_verificatie SET geverifieerd_at = $2, laatste_poging_at = $2, fout = NULL WHERE domain_id = $1",
          [v.domain_id, now],
        );
        geverifieerd++;
        continue;
      }
      fout = r.reden.slice(0, 300);
    }
    await p.pool.query(
      "UPDATE datalek_bron_verificatie SET laatste_poging_at = $2, fout = $3 WHERE domain_id = $1",
      [v.domain_id, now, fout],
    );
  }
  return { aangevraagd, geverifieerd };
}
