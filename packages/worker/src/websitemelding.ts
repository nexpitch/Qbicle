import type pg from 'pg';
import { recordError } from '@qbicle/ops';
import {
  HERHAAL_SECONDEN,
  HERSTEL_OP_RIJ,
  LEER_DAGEN,
  MAX_MAILS_PER_DAG,
  NORMAAL_DAGEN,
  SAMENVATTING_UUR,
  ZELFDE_STORING_MINUTEN,
  beoordeelSnelheid,
  many,
  mediaan,
  one,
  websiteMail,
  websiteOntvangers,
  type WebsiteMailInhoud,
  type WebsiteMailSoort,
} from '@qbicle/platform';
import { meldKanalen, type WorkerContext } from './worker.ts';

/**
 * Mail als je website plat ligt of veel te traag is (vlag QBICLE_WEBSITE_MELDING). De regels staan in
 * packages/platform/src/websitemelding-regels.ts; hier het verwerken van één meting en het mailen.
 *
 * Volgorde per meting: opslaan, storing openen of sluiten (eerst vastleggen in website_storing),
 * dan pas mailen. Een mail gaat alleen bij een overgang (plat, traag, weer in orde), nooit per meting.
 */

type Q = pg.Pool | pg.PoolClient;

export interface NieuwDoel {
  assetId: string;
  organizationId: string;
  url: string;
}

export interface NieuweUitkomst {
  ok: boolean;
  status: number | null;
  ms: number;
  fout: string | null;
}

export interface WebsiteGebeurtenis {
  soort: 'plat' | 'traag' | 'hersteld';
  storingId: string;
  organizationId: string;
  assetId: string;
  host: string;
  inhoud: WebsiteMailInhoud;
  /** Tweede (of latere) poging na een mislukte verzending: Teams en Slack niet nog eens. */
  opnieuw?: boolean;
}

/** Zo vaak proberen we een mislukte storings- of herstelmail opnieuw (elke ronde één keer). */
export const MAX_MAIL_POGINGEN = 5;
/** Een open storing zonder meting in zoveel uur sluiten we stil. */
export const OUDE_STORING_UREN = 6;

const hostVan = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

/** Werkt ons eigen internet? Eén van de controleadressen moet antwoorden. null = geen controleadressen ingesteld. */
export async function eigenInternetOk(f: typeof fetch = fetch, env: NodeJS.ProcessEnv = process.env): Promise<boolean | null> {
  const lijst = (env.QBICLE_BEREIK_CONTROLE ?? 'https://www.google.com/generate_204,https://www.cloudflare.com/cdn-cgi/trace')
    .split(',')
    .map((x) => x.trim())
    .filter((x) => /^https:\/\//.test(x));
  if (!lijst.length) return null;
  for (const url of lijst) {
    try {
      const res = await f(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(10_000) });
      await res.body?.cancel().catch(() => undefined);
      if (res.status < 500) return true;
    } catch {
      // volgende proberen
    }
  }
  return false;
}

/** Legt vast dat de fout bij ons ligt: geen klantmail, wel een melding in de cockpit. */
export async function meldEigenFout(q: Q, ronde: { gecontroleerd: number; neer: number }, eigenOk: boolean | null): Promise<void> {
  await recordError(q, {
    source: 'worker',
    fingerprint: 'bereikbaarheid:eigen-fout',
    message:
      eigenOk === false
        ? 'Bereikbaarheid: ons eigen internet werkt niet (controleadressen geven geen antwoord). Geen klantmails verstuurd.'
        : `Bereikbaarheid: ${ronde.neer} van ${ronde.gecontroleerd} websites tegelijk niet bereikbaar. Dat ligt waarschijnlijk bij ons; geen klantmails verstuurd.`,
  });
}

/** Verwerkt één meting voor een organisatie met de vlag aan. Geeft de overgangen terug die gemeld moeten worden. */
export async function verwerkMeting(q: Q, d: NieuwDoel, u: NieuweUitkomst, now: Date): Promise<WebsiteGebeurtenis[]> {
  const host = hostVan(d.url);
  const st = (await one<{
    fouten_op_rij: number; goed_op_rij: number; recent_ms: number[]; normaal_ms: number | null; normaal_at: Date | null; eerste_at: Date; sinds: Date;
  }>(
    q,
    `INSERT INTO website_bereikbaarheid AS b (asset_id, organization_id, laatst_at, ok, status, ms, fout, fouten_op_rij, sinds, controles_24u, mislukt_24u, teller_sinds,
                                              herhaal_at, recent_ms, goed_op_rij, eerste_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $4 THEN 0 ELSE 1 END, $3, 1, CASE WHEN $4 THEN 0 ELSE 1 END, $3,
             CASE WHEN $4 THEN NULL ELSE $3::timestamptz + make_interval(secs => $8) END, CASE WHEN $4 THEN ARRAY[$6::int] ELSE '{}'::int[] END,
             CASE WHEN $4 THEN 1 ELSE 0 END, $3)
     ON CONFLICT (asset_id) DO UPDATE SET
       laatst_at = EXCLUDED.laatst_at, ok = EXCLUDED.ok, status = EXCLUDED.status, ms = EXCLUDED.ms, fout = EXCLUDED.fout,
       fouten_op_rij = CASE WHEN EXCLUDED.ok THEN 0 ELSE b.fouten_op_rij + 1 END,
       goed_op_rij = CASE WHEN EXCLUDED.ok THEN b.goed_op_rij + 1 ELSE 0 END,
       -- Eerste keer mis: na een minuut opnieuw. Daarna weer het gewone ritme.
       herhaal_at = CASE WHEN NOT EXCLUDED.ok AND b.fouten_op_rij = 0 THEN EXCLUDED.herhaal_at ELSE NULL END,
       recent_ms = CASE WHEN EXCLUDED.ok THEN (b.recent_ms || EXCLUDED.ms)[greatest(cardinality(b.recent_ms) - 1, 1):] ELSE b.recent_ms END,
       sinds = CASE WHEN EXCLUDED.ok = b.ok THEN b.sinds ELSE EXCLUDED.laatst_at END,
       controles_24u = CASE WHEN b.teller_sinds < EXCLUDED.laatst_at - interval '24 hours' THEN 1 ELSE b.controles_24u + 1 END,
       mislukt_24u = CASE WHEN b.teller_sinds < EXCLUDED.laatst_at - interval '24 hours' THEN (CASE WHEN EXCLUDED.ok THEN 0 ELSE 1 END)
                          ELSE b.mislukt_24u + (CASE WHEN EXCLUDED.ok THEN 0 ELSE 1 END) END,
       teller_sinds = CASE WHEN b.teller_sinds < EXCLUDED.laatst_at - interval '24 hours' THEN EXCLUDED.laatst_at ELSE b.teller_sinds END,
       eerste_at = coalesce(b.eerste_at, b.teller_sinds)
     RETURNING fouten_op_rij, goed_op_rij, recent_ms, normaal_ms, normaal_at, coalesce(eerste_at, teller_sinds) AS eerste_at, sinds`,
    [d.assetId, d.organizationId, now, u.ok, u.status, Math.round(u.ms), u.fout?.slice(0, 200) ?? null, HERHAAL_SECONDEN - 20],
  ))!;

  // Responstijd per uur bewaren (alleen geslaagde metingen), voor het eigen normaal.
  let normaal = st.normaal_ms;
  if (u.ok) {
    await q.query(
      `INSERT INTO website_snelheid_uur AS s (asset_id, uur, ms) VALUES ($1, date_trunc('hour', $2::timestamptz), ARRAY[$3::int])
       ON CONFLICT (asset_id, uur) DO UPDATE SET ms = CASE WHEN cardinality(s.ms) < 60 THEN s.ms || EXCLUDED.ms ELSE s.ms END`,
      [d.assetId, now, Math.round(u.ms)],
    );
    if (!st.normaal_at || now.getTime() - new Date(st.normaal_at).getTime() > 3600_000) {
      const rows = await many<{ ms: number[] }>(q, `SELECT ms FROM website_snelheid_uur WHERE asset_id = $1 AND uur > $2::timestamptz - make_interval(days => $3)`, [
        d.assetId,
        now,
        NORMAAL_DAGEN,
      ]);
      normaal = mediaan(rows.flatMap((r) => r.ms));
      await q.query(`UPDATE website_bereikbaarheid SET normaal_ms = $2, normaal_at = $3 WHERE asset_id = $1`, [d.assetId, normaal, now]);
    }
  }

  const uit: WebsiteGebeurtenis[] = [];
  const openPlat = await one<{ id: string; begon_at: Date; haperingen: number; gemeld_at: Date | null }>(
    q,
    `SELECT id, begon_at, haperingen, gemeld_at FROM website_storing WHERE asset_id = $1 AND soort = 'plat' AND hersteld_at IS NULL`,
    [d.assetId],
  );

  // --- Plat ----------------------------------------------------------------------------------
  if (!u.ok) {
    if (st.fouten_op_rij < 2) return uit;
    if (openPlat) {
      await q.query(`UPDATE website_storing SET laatst_at = $2, fout = $3 WHERE id = $1`, [openPlat.id, now, u.fout?.slice(0, 200) ?? null]);
    } else {
      // Plat gaat voor traag: een open traag-melding sluit stil.
      await q.query(`UPDATE website_storing SET hersteld_at = $2, herstel_gemeld_at = $2 WHERE asset_id = $1 AND soort = 'traag' AND hersteld_at IS NULL`, [d.assetId, now]);
      await sluitSignaal(q, d.assetId, 'web.traag', now);
      // Terug binnen een uur na herstel = dezelfde storing.
      const kort = await one<{ id: string; begon_at: Date; haperingen: number }>(
        q,
        `UPDATE website_storing SET hersteld_at = NULL, laatst_at = $2, haperingen = haperingen + 1, fout = $4,
                -- Was het herstel al gemaild, dan is dit een nieuwe mail waard ("opnieuw niet bereikbaar").
                gemeld_at = CASE WHEN herstel_gemeld_at IS NOT NULL THEN NULL ELSE gemeld_at END,
                overgeslagen_at = CASE WHEN herstel_gemeld_at IS NOT NULL THEN NULL ELSE overgeslagen_at END,
                mail_pogingen = CASE WHEN herstel_gemeld_at IS NOT NULL THEN 0 ELSE mail_pogingen END, herstel_gemeld_at = NULL
          WHERE id = (SELECT id FROM website_storing WHERE asset_id = $1 AND soort = 'plat' AND hersteld_at > $2::timestamptz - make_interval(mins => $3)
                       ORDER BY hersteld_at DESC LIMIT 1)
          RETURNING id, begon_at, haperingen`,
        [d.assetId, now, ZELFDE_STORING_MINUTEN, u.fout?.slice(0, 200) ?? null],
      );
      let storing: { id: string; begon_at: Date; haperingen: number } | undefined = kort;
      if (!storing) {
        storing = await one<{ id: string; begon_at: Date; haperingen: number }>(
          q,
          `INSERT INTO website_storing (organization_id, asset_id, soort, begon_at, laatst_at, fout) VALUES ($1, $2, 'plat', $3, $4, $5)
           ON CONFLICT (asset_id, soort) WHERE hersteld_at IS NULL DO UPDATE SET laatst_at = EXCLUDED.laatst_at
           RETURNING id, begon_at, haperingen`,
          [d.organizationId, d.assetId, st.sinds, now, u.fout?.slice(0, 200) ?? null],
        );
      }
      await openSignaal(q, d, host, 'web.bereikbaar', 'crit', `${host} is niet bereikbaar`, `We konden ${host} twee keer op rij niet openen. ${u.fout ?? ''}`.trim(),
        'Bel of mail je webbouwer of hostingpartij. Werkt de website weer, dan zie je dat hier vanzelf.', now);
      if (storing) {
        uit.push({
          soort: 'plat',
          storingId: storing.id,
          organizationId: d.organizationId,
          assetId: d.assetId,
          host,
          // "Sinds": sinds wanneer hij nu plat ligt. Bij een heropende storing niet het begin van de eerste keer.
          inhoud: { soort: 'plat', host, organisatie: '', begon: new Date(st.sinds), fout: u.fout, haperingen: storing.haperingen },
        });
      }
    }
    return uit;
  }

  // --- Weer bereikbaar: pas na HERSTEL_OP_RIJ goede metingen ----------------------------------
  if (openPlat) {
    if (st.goed_op_rij < HERSTEL_OP_RIJ) return uit;
    const eind = new Date(st.sinds);
    await q.query(`UPDATE website_storing SET hersteld_at = $2 WHERE id = $1`, [openPlat.id, eind]);
    await sluitSignaal(q, d.assetId, 'web.bereikbaar', now);
    uit.push({
      soort: 'hersteld',
      storingId: openPlat.id,
      organizationId: d.organizationId,
      assetId: d.assetId,
      host,
      inhoud: { soort: 'hersteld', wasSoort: 'plat', host, organisatie: '', begon: new Date(openPlat.begon_at), hersteld: eind, haperingen: openPlat.haperingen },
    });
    return uit;
  }

  // --- Traag ---------------------------------------------------------------------------------
  const leren = !normaal || now.getTime() - new Date(st.eerste_at).getTime() < LEER_DAGEN * 86400_000;
  const oordeel = beoordeelSnelheid(st.recent_ms, normaal, leren);
  const openTraag = await one<{ id: string; begon_at: Date }>(q, `SELECT id, begon_at FROM website_storing WHERE asset_id = $1 AND soort = 'traag' AND hersteld_at IS NULL`, [d.assetId]);
  const nu = mediaan(st.recent_ms) ?? Math.round(u.ms);
  if (oordeel === 'traag') {
    if (openTraag) {
      await q.query(`UPDATE website_storing SET laatst_at = $2, ms = $3 WHERE id = $1`, [openTraag.id, now, nu]);
      return uit;
    }
    const s = await one<{ id: string; begon_at: Date }>(
      q,
      `INSERT INTO website_storing (organization_id, asset_id, soort, begon_at, laatst_at, ms, normaal_ms) VALUES ($1, $2, 'traag', $3, $3, $4, $5)
       ON CONFLICT (asset_id, soort) WHERE hersteld_at IS NULL DO NOTHING RETURNING id, begon_at`,
      [d.organizationId, d.assetId, now, nu, leren ? null : normaal],
    );
    if (!s) return uit;
    await openSignaal(
      q, d, host, 'web.traag', 'warn', `${host} is erg traag`,
      `De server doet er nu ${(nu / 1000).toLocaleString('nl-NL', { maximumFractionDigits: 1 })} seconden over om te antwoorden${!leren && normaal ? `, normaal ${(normaal / 1000).toLocaleString('nl-NL', { maximumFractionDigits: 1 })}` : ''}. We maten dit drie keer op rij.`,
      'Vaak ligt het aan de server of de hosting. Vraag je webbouwer of hostingpartij om te kijken. Is het weer normaal, dan zie je dat hier vanzelf.',
      now,
    );
    uit.push({
      soort: 'traag', storingId: s.id, organizationId: d.organizationId, assetId: d.assetId, host,
      inhoud: { soort: 'traag', host, organisatie: '', ms: nu, normaalMs: leren ? null : normaal },
    });
  } else if (oordeel === 'normaal' && openTraag) {
    await q.query(`UPDATE website_storing SET hersteld_at = $2 WHERE id = $1`, [openTraag.id, now]);
    await sluitSignaal(q, d.assetId, 'web.traag', now);
    uit.push({
      soort: 'hersteld', storingId: openTraag.id, organizationId: d.organizationId, assetId: d.assetId, host,
      inhoud: { soort: 'hersteld', wasSoort: 'traag', host, organisatie: '', begon: new Date(openTraag.begon_at), hersteld: now },
    });
  }
  return uit;
}

async function openSignaal(q: Q, d: NieuwDoel, _host: string, feit: string, ernst: 'crit' | 'warn', titel: string, uitleg: string, watNu: string, now: Date): Promise<void> {
  await q.query(
    `INSERT INTO bewaking_signaal AS x (organization_id, asset_id, feit, ernst, titel, uitleg, wat_nu, voor, na, created_at, gemaild_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'true', 'false', $8, $8)
     ON CONFLICT (asset_id, feit) WHERE status IN ('nieuw', 'niet_herkend') DO UPDATE SET uitleg = EXCLUDED.uitleg`,
    [d.organizationId, d.assetId, feit, ernst, titel, uitleg, watNu, now],
  );
}

async function sluitSignaal(q: Q, assetId: string, feit: string, now: Date): Promise<void> {
  await q.query(
    `UPDATE bewaking_signaal SET status = 'vanzelf_hersteld', afgehandeld_at = $3 WHERE asset_id = $1 AND feit = $2 AND status IN ('nieuw', 'niet_herkend')`,
    [assetId, feit, now],
  );
}

/** Begin van de dag (Nederlandse tijd) waarin `now` valt, plus `dagen` dagen. */
function dagBegin(now: Date, dagen = 0): Date {
  const nl = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const [y, m, dd] = nl.split('-').map(Number) as [number, number, number];
  // Middernacht in Amsterdam: probeer UTC+1 en UTC+2 en neem die in de juiste dag valt.
  for (const offset of [1, 2]) {
    const t = new Date(Date.UTC(y, m - 1, dd + dagen, -offset));
    const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', hourCycle: 'h23' }).format(t));
    if (h === 0) return t;
  }
  return new Date(Date.UTC(y, m - 1, dd + dagen, -1));
}

function uurNl(now: Date): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', hourCycle: 'h23' }).format(now));
}

const links = (ctx: WorkerContext, org: string, afmeldcode?: string) => {
  const base = ctx.appOrigin ?? 'http://localhost:3000';
  return {
    bekijk: `${base}/o/${org}/bewaking`,
    instellingen: `${base}/o/${org}/koppelingen/meldingen#website`,
    afmelden: afmeldcode ? `${base}/meldingen/website/afmelden/${afmeldcode}` : undefined,
  };
};

async function stuur(ctx: WorkerContext, org: string, inhoud: WebsiteMailInhoud, now: Date): Promise<boolean> {
  if (!ctx.mailer) return false;
  const ontvangers = await websiteOntvangers(ctx.pool, org);
  let ok = false;
  for (const o of ontvangers) {
    // Contactpersonen buiten het bedrijf: de websitenaam in plaats van de organisatienaam (vrije tekst van de klant).
    const mail = websiteMail(o.afmeldcode ? { ...inhoud, organisatie: inhoud.host } : inhoud, links(ctx, org, o.afmeldcode), now);
    try {
      await ctx.mailer.send({
        to: o.email,
        naam: o.naam,
        subject: mail.subject,
        text: mail.text,
        opmaak: mail.opmaak,
        tag: 'qbicle-websitemelding',
        ...(o.afmeldcode
          ? { headers: { 'List-Unsubscribe': `<${links(ctx, org, o.afmeldcode).afmelden}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }
          : {}),
      });
      ok = true;
    } catch {
      // LoggingMailer legt de fout vast in de cockpit.
    }
  }
  return ok;
}

/**
 * Mailt één overgang, met de regels: schakelaar per soort, website niet uitgezet, hooguit MAX_MAILS_PER_DAG
 * per website per dag (een herstelmail volgt altijd op een verstuurde storingsmail en telt niet mee),
 * eerst vastleggen (gemeld_at / herstel_gemeld_at), dan versturen.
 */
export async function meldWebsiteGebeurtenis(ctx: WorkerContext, g: WebsiteGebeurtenis, now: Date): Promise<'verstuurd' | 'overgeslagen' | 'uit' | 'niets'> {
  const inst = await one<{ plat_aan: boolean; traag_aan: boolean; uit: boolean; naam: string }>(
    ctx.pool,
    `SELECT coalesce(w.plat_aan, true) AS plat_aan, coalesce(w.traag_aan, true) AS traag_aan, o.name AS naam,
            EXISTS (SELECT 1 FROM website_melding_uit x WHERE x.asset_id = $2) AS uit
       FROM organization o LEFT JOIN website_melding w ON w.organization_id = o.id WHERE o.id = $1`,
    [g.organizationId, g.assetId],
  );
  const wasSoort = g.soort === 'hersteld' ? g.inhoud.wasSoort : g.soort;
  if (!inst || inst.uit || (wasSoort === 'plat' && !inst.plat_aan) || (wasSoort === 'traag' && !inst.traag_aan)) {
    // Bewust niet gemaild: niet opnieuw proberen.
    if (g.soort !== 'hersteld') await ctx.pool.query(`UPDATE website_storing SET overgeslagen_at = $2 WHERE id = $1 AND gemeld_at IS NULL`, [g.storingId, now]);
    return 'uit';
  }
  const inhoud = { ...g.inhoud, organisatie: inst.naam };

  // Teams, Slack en andere meldkanalen: zoals bij de andere bewaking (eigen regels tegen spam).
  if (g.soort !== 'hersteld' && !g.opnieuw) {
    await meldKanalen(ctx, g.organizationId, {
      ernst: g.soort === 'plat' ? 'crit' : 'warn',
      titel: g.soort === 'plat' ? `${g.host} is niet bereikbaar` : `${g.host} is erg traag`,
      regels: [g.soort === 'plat' ? `${g.host} is niet bereikbaar` : `${g.host} is erg traag`],
      link: links(ctx, g.organizationId).bekijk,
    });
  }

  if (g.soort === 'hersteld') {
    // Alleen als we de storing ook gemeld hebben, en maar één keer.
    const claim = await one<{ id: string }>(
      ctx.pool,
      `UPDATE website_storing SET herstel_gemeld_at = $2 WHERE id = $1 AND gemeld_at IS NOT NULL AND herstel_gemeld_at IS NULL RETURNING id`,
      [g.storingId, now],
    );
    if (!claim) return 'niets';
    const ok = await stuur(ctx, g.organizationId, inhoud, now);
    await mislukt(ctx.pool, g.storingId, ok, 'herstel_gemeld_at');
    if (ok) await logMail(ctx.pool, g, 'hersteld', true, now);
    return ok ? 'verstuurd' : 'niets';
  }

  const claim = await one<{ id: string }>(ctx.pool, `UPDATE website_storing SET gemeld_at = $2 WHERE id = $1 AND gemeld_at IS NULL RETURNING id`, [g.storingId, now]);
  if (!claim) return 'niets';
  const vandaag = await one<{ n: number }>(
    ctx.pool,
    `SELECT count(*)::int AS n FROM website_melding_mail WHERE asset_id = $1 AND soort IN ('plat', 'traag') AND verstuurd AND at >= $2`,
    [g.assetId, dagBegin(now)],
  );
  if ((vandaag?.n ?? 0) >= MAX_MAILS_PER_DAG) {
    // Niet mailen; dan ook geen herstelmail. Komt in de samenvatting van morgenochtend.
    await ctx.pool.query(`UPDATE website_storing SET gemeld_at = NULL, overgeslagen_at = $2 WHERE id = $1`, [g.storingId, now]);
    await logMail(ctx.pool, g, g.soort, false, now);
    return 'overgeslagen';
  }
  const ok = await stuur(ctx, g.organizationId, inhoud, now);
  await mislukt(ctx.pool, g.storingId, ok, 'gemeld_at');
  if (ok) await logMail(ctx.pool, g, g.soort, true, now);
  return ok ? 'verstuurd' : 'niets';
}

/** Na verzenden: gelukt = teller terug op 0; mislukt = claim terugdraaien en een poging erbij (meldOnverstuurd probeert het opnieuw). */
async function mislukt(q: Q, storingId: string, ok: boolean, kolom: 'gemeld_at' | 'herstel_gemeld_at'): Promise<void> {
  if (ok) await q.query(`UPDATE website_storing SET mail_pogingen = 0 WHERE id = $1`, [storingId]);
  else await q.query(`UPDATE website_storing SET ${kolom} = NULL, mail_pogingen = mail_pogingen + 1 WHERE id = $1`, [storingId]);
}

/**
 * Mails die nog moeten maar niet gingen: de verzending mislukte, of de worker stopte tussen meten en mailen.
 * Een gebeurtenis ontstaat alleen bij een overgang, dus zonder deze stap hoort de klant niets zolang de site plat ligt.
 * Alleen open storingen die nog gemeten worden en herstel van de afgelopen 2 uur; hooguit MAX_MAIL_POGINGEN keer.
 */
export async function meldOnverstuurd(ctx: WorkerContext, orgs: { alles: boolean; orgs: string[] }, now = new Date()): Promise<number> {
  const rows = await many<{
    id: string; organization_id: string; asset_id: string; value: string; soort: 'plat' | 'traag'; begon_at: Date; hersteld_at: Date | null;
    haperingen: number; ms: number | null; normaal_ms: number | null; fout: string | null; sinds: Date | null;
  }>(
    ctx.pool,
    `SELECT s.id, s.organization_id, s.asset_id, a.value, s.soort, s.begon_at, s.hersteld_at, s.haperingen, s.ms, s.normaal_ms, s.fout,
            CASE WHEN b.ok = false THEN b.sinds END AS sinds
       FROM website_storing s JOIN asset a ON a.id = s.asset_id LEFT JOIN website_bereikbaarheid b ON b.asset_id = s.asset_id
      WHERE ($2::boolean OR s.organization_id = ANY($3::uuid[])) AND s.mail_pogingen < $4
        AND ((s.hersteld_at IS NULL AND s.gemeld_at IS NULL AND s.overgeslagen_at IS NULL AND s.laatst_at > $1::timestamptz - interval '30 minutes')
          OR (s.hersteld_at IS NOT NULL AND s.gemeld_at IS NOT NULL AND s.herstel_gemeld_at IS NULL AND s.hersteld_at > $1::timestamptz - interval '2 hours'))
      ORDER BY s.laatst_at LIMIT 100`,
    [now, orgs.alles, orgs.orgs, MAX_MAIL_POGINGEN],
  );
  let n = 0;
  for (const r of rows) {
    const host = hostVan(r.value);
    const basis = { storingId: r.id, organizationId: r.organization_id, assetId: r.asset_id, host, opnieuw: true };
    const g: WebsiteGebeurtenis = r.hersteld_at
      ? { ...basis, soort: 'hersteld', inhoud: { soort: 'hersteld', wasSoort: r.soort, host, organisatie: '', begon: new Date(r.begon_at), hersteld: new Date(r.hersteld_at), haperingen: r.haperingen } }
      : r.soort === 'plat'
        ? { ...basis, soort: 'plat', inhoud: { soort: 'plat', host, organisatie: '', begon: new Date(r.sinds ?? r.begon_at), fout: r.fout, haperingen: r.haperingen } }
        : { ...basis, soort: 'traag', inhoud: { soort: 'traag', host, organisatie: '', ms: r.ms ?? 0, normaalMs: r.normaal_ms } };
    if ((await meldWebsiteGebeurtenis(ctx, g, now)) === 'verstuurd') n++;
  }
  return n;
}

async function logMail(q: Q, g: { organizationId: string; assetId: string; storingId: string | null }, soort: WebsiteMailSoort, verstuurd: boolean, at: Date): Promise<void> {
  await q.query(`INSERT INTO website_melding_mail (organization_id, asset_id, storing_id, soort, verstuurd, at) VALUES ($1, $2, $3, $4, $5, $6)`, [
    g.organizationId,
    g.assetId,
    g.storingId,
    soort,
    verstuurd,
    at,
  ]);
}

/**
 * Samenvatting de volgende ochtend (vanaf SAMENVATTING_UUR): voor websites waarvoor gisteren een mail
 * overgeslagen is (dagmaximum), één mail met hoe vaak en hoe lang het haperde. Eén keer per website per dag.
 */
export async function verstuurSamenvattingen(ctx: WorkerContext, orgs: { alles: boolean; orgs: string[] }, now = new Date()): Promise<number> {
  if (uurNl(now) < SAMENVATTING_UUR) return 0;
  const vandaag = dagBegin(now);
  const gisteren = dagBegin(now, -1);
  const rows = await many<{ organization_id: string; asset_id: string; value: string; naam: string; keer: number; minuten: number }>(
    ctx.pool,
    `SELECT m.organization_id, m.asset_id, a.value, o.name AS naam,
            (SELECT count(*)::int FROM website_melding_mail x WHERE x.asset_id = m.asset_id AND x.soort IN ('plat', 'traag') AND x.at >= $1 AND x.at < $2) AS keer,
            (SELECT coalesce(sum(extract(epoch FROM least(coalesce(s.hersteld_at, $2), $2) - greatest(s.begon_at, $1)) / 60), 0)::int
               FROM website_storing s WHERE s.asset_id = m.asset_id AND s.soort = 'plat' AND s.begon_at < $2 AND coalesce(s.hersteld_at, $2) > $1) AS minuten
       FROM website_melding_mail m JOIN asset a ON a.id = m.asset_id JOIN organization o ON o.id = m.organization_id
      WHERE NOT m.verstuurd AND m.soort IN ('plat', 'traag') AND m.at >= $1 AND m.at < $2
        AND ($3::boolean OR m.organization_id = ANY($4::uuid[]))
        AND NOT EXISTS (SELECT 1 FROM website_melding_mail y WHERE y.asset_id = m.asset_id AND y.soort = 'samenvatting' AND y.at >= $2)
      GROUP BY m.organization_id, m.asset_id, a.value, o.name`,
    [gisteren, vandaag, orgs.alles, orgs.orgs],
  );
  let n = 0;
  for (const r of rows) {
    // Zelfde regels als de gewone mail: website uitgezet, of beide schakelaars uit = geen samenvatting.
    const inst = await one<{ uit: boolean }>(
      ctx.pool,
      `SELECT (EXISTS (SELECT 1 FROM website_melding_uit WHERE asset_id = $1)
               OR coalesce((SELECT NOT (w.plat_aan OR w.traag_aan) FROM website_melding w WHERE w.organization_id = $2), false)) AS uit`,
      [r.asset_id, r.organization_id],
    );
    // Eerst vastleggen: ook als de mail mislukt, niet elke minuut opnieuw proberen.
    await logMail(ctx.pool, { organizationId: r.organization_id, assetId: r.asset_id, storingId: null }, 'samenvatting', !inst?.uit, now);
    if (inst?.uit) continue;
    const ok = await stuur(ctx, r.organization_id, { soort: 'samenvatting', host: hostVan(r.value), organisatie: r.naam, keer: r.keer, minuten: r.minuten }, now);
    if (ok) n++;
  }
  return n;
}

/**
 * Oude responstijden opruimen (30 dagen) en oude mailregels (90 dagen). Goedkoop; elke ronde mag.
 * Een open storing die al uren niet meer gemeten is (vlag uit- en weer aangezet, website weg) sluiten we
 * stil, zonder herstelmail: anders volgt weken later "lag 3 weken plat".
 */
export async function ruimWebsiteMeldingOp(q: Q, now = new Date()): Promise<void> {
  const oud = await many<{ asset_id: string; soort: 'plat' | 'traag' }>(
    q,
    `UPDATE website_storing SET hersteld_at = laatst_at, herstel_gemeld_at = coalesce(herstel_gemeld_at, $1), overgeslagen_at = coalesce(overgeslagen_at, $1)
      WHERE hersteld_at IS NULL AND laatst_at < $1::timestamptz - make_interval(hours => $2)
      RETURNING asset_id, soort`,
    [now, OUDE_STORING_UREN],
  );
  for (const o of oud) await sluitSignaal(q, o.asset_id, o.soort === 'plat' ? 'web.bereikbaar' : 'web.traag', now);
  await q.query(`DELETE FROM website_snelheid_uur WHERE uur < $1::timestamptz - interval '30 days'`, [now]);
  await q.query(`DELETE FROM website_melding_mail WHERE at < $1::timestamptz - interval '90 days'`, [now]);
  await q.query(`DELETE FROM website_melding_uitnodiging WHERE at < $1::timestamptz - interval '30 days'`, [now]);
  await q.query(`DELETE FROM website_niet_gecontroleerd WHERE laatst_at < $1::timestamptz - interval '30 days'`, [now]);
  await q.query(`DELETE FROM website_storing WHERE begon_at < $1::timestamptz - interval '12 months' AND hersteld_at IS NOT NULL`, [now]);
}
