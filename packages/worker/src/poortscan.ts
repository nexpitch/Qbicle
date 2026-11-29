import type pg from 'pg';
import {
  bevindingen,
  binnenTijdvenster,
  magScannen,
  poortscanAan,
  scanPoorten,
  volgendeRun,
  webbestandKlopt,
  ptrOnderDomein,
  type BewijsMethode,
  type Frequentie,
  type OpdrachtStatus,
  type Profiel,
  type Regel,
  type Verbind,
} from '@qbicle/poortscan';
import { many, one, type IpBron } from '@qbicle/platform';

/**
 * Runner voor poortscans met scanopdracht. Los van de gewone scan-worker, zodat de
 * passieve scans nooit ongemerkt poorten gaan scannen.
 *
 * Elke run toetst opnieuw, per adres, vlak voor het scannen:
 *   vlag aan · opdracht actief · binnen periode en tijdvenster · niet uitgesloten ·
 *   bevestigd waar nodig · bewijs aanwezig en niet verlopen. ptr en webbestand
 *   controleren we bij elke run opnieuw; klopt het niet meer, dan vervalt het bewijs.
 * Tijdens de scan vraagt de scanner vóór elke poging of hij door mag (noodrem).
 */

export interface PoortscanContext {
  pool: pg.Pool;
  ipbron: IpBron;
  /** Vast afzender-IP waar de scanner vanaf verbindt (optioneel). */
  bronIp?: string | undefined;
  verbind?: Verbind;
  slaap?: (ms: number) => Promise<void>;
  nu?: () => Date;
  log?: (m: string) => void;
}

interface OpdrachtR {
  id: string;
  organization_id: string;
  status: OpdrachtStatus;
  frequentie: Frequentie;
  profiel: Profiel;
  vanaf: Date;
  tot: Date;
  uur_van: number;
  uur_tot: number;
  per_seconde: number;
}

interface DoelR {
  id: string;
  adres: string;
  regel: Regel;
  bevestigd: boolean;
  bewijs_code: string;
  bewijs_methode: BewijsMethode | null;
  bewijs_at: Date | null;
}

/** Zet verlopen opdrachten op 'verlopen' en plant de volgende run van actieve opdrachten. */
export async function planPoortscans(pool: pg.Pool, nu = new Date()): Promise<number> {
  await pool.query(`UPDATE scanopdracht SET status = 'verlopen' WHERE status = 'actief' AND tot < $1`, [nu]);
  await pool.query(
    `UPDATE poortscan_run r SET status = 'overgeslagen', melding = 'Opdracht niet meer actief'
       FROM scanopdracht o WHERE o.id = r.opdracht_id AND r.status = 'gepland' AND o.status <> 'actief'`,
  );
  const open = await many<OpdrachtR & { laatste: Date | null }>(
    pool,
    `SELECT o.id, o.frequentie, o.vanaf, o.tot,
            (SELECT max(gepland_op) FROM poortscan_run r WHERE r.opdracht_id = o.id) AS laatste
       FROM scanopdracht o
      WHERE o.status = 'actief'
        AND NOT EXISTS (SELECT 1 FROM poortscan_run r WHERE r.opdracht_id = o.id AND r.status IN ('gepland', 'bezig'))`,
  );
  let n = 0;
  for (const o of open) {
    const volgende = volgendeRun(o.frequentie, o.laatste, o.vanaf);
    if (!volgende || volgende > o.tot) continue;
    await pool.query(`INSERT INTO poortscan_run (opdracht_id, gepland_op) VALUES ($1, $2)`, [o.id, volgende]);
    n++;
  }
  return n;
}

/** Bewijs dat we bij elke run opnieuw kunnen controleren. */
async function bewijsNogGeldig(ctx: PoortscanContext, orgId: string, d: DoelR): Promise<boolean> {
  if (d.bewijs_methode === 'webbestand') {
    const inhoud = await ctx.ipbron.webbestand(d.adres).catch(() => null);
    return inhoud !== null && webbestandKlopt(inhoud, d.bewijs_code);
  }
  if (d.bewijs_methode === 'ptr') {
    const domeinen = (await many<{ name: string }>(ctx.pool, `SELECT name FROM domain WHERE organization_id = $1 AND verified_at IS NOT NULL`, [orgId])).map((r) => r.name);
    for (const naam of await ctx.ipbron.ptr(d.adres).catch(() => [])) {
      if (!ptrOnderDomein(naam, domeinen)) continue;
      const terug: string[] = await ctx.ipbron.adressenVan(naam).catch(() => []);
      if (terug.includes(d.adres)) return true;
    }
    return false;
  }
  return true; // ripe-mail en ripe-domein: geldig tot de termijn verloopt (magScannen toetst dat).
}

export type RunUitkomst =
  | { status: 'geen' }
  | { status: 'wacht'; reden: string }
  | { status: 'klaar' | 'gestopt' | 'overgeslagen'; runId: string; pogingen: number; open: number };

/** Pakt één geplande run die aan de beurt is en voert hem uit. */
export async function voerVolgendePoortscanUit(ctx: PoortscanContext): Promise<RunUitkomst> {
  const nu = ctx.nu ?? (() => new Date());
  const log = ctx.log ?? (() => {});
  if (!poortscanAan()) return { status: 'wacht', reden: 'Poortscannen staat uit (QBICLE_POORTSCAN).' };

  const kandidaat = await one<{ id: string; opdracht_id: string }>(
    ctx.pool,
    `SELECT r.id, r.opdracht_id FROM poortscan_run r JOIN scanopdracht o ON o.id = r.opdracht_id
      WHERE r.status = 'gepland' AND r.gepland_op <= $1 AND o.status = 'actief' ORDER BY r.gepland_op LIMIT 1`,
    [nu()],
  );
  if (!kandidaat) return { status: 'geen' };
  const o = (await one<OpdrachtR>(
    ctx.pool,
    `SELECT id, organization_id, status, frequentie, profiel, vanaf, tot, uur_van, uur_tot, per_seconde FROM scanopdracht WHERE id = $1`,
    [kandidaat.opdracht_id],
  ))!;
  // Buiten het tijdvenster: laten staan, de volgende ronde probeert het opnieuw.
  if (!binnenTijdvenster(o.uur_van, o.uur_tot, nu())) return { status: 'wacht', reden: 'Buiten het tijdvenster van de opdracht.' };

  const geclaimd = await ctx.pool.query(`UPDATE poortscan_run SET status = 'bezig', started_at = now(), bron_ip = $2 WHERE id = $1 AND status = 'gepland'`, [
    kandidaat.id,
    ctx.bronIp ?? null,
  ]);
  if (geclaimd.rowCount !== 1) return { status: 'geen' };

  const regels = { status: o.status, frequentie: o.frequentie, vanaf: o.vanaf, tot: o.tot, uurVan: o.uur_van, uurTot: o.uur_tot, profiel: o.profiel };
  const doelen = await many<DoelR>(
    ctx.pool,
    `SELECT id, host(adres) AS adres, regel, bevestigd, bewijs_code, bewijs_methode, bewijs_at FROM scandoel WHERE opdracht_id = $1 ORDER BY adres`,
    [o.id],
  );
  const toetsing: { adres: string; ok: boolean; reden?: string }[] = [];
  const adressen: string[] = [];
  for (const d of doelen) {
    let t = magScannen(regels, { regel: d.regel, bevestigd: d.bevestigd, bewijsMethode: d.bewijs_methode, bewijsOp: d.bewijs_at }, nu(), poortscanAan());
    if (t.ok && !(await bewijsNogGeldig(ctx, o.organization_id, d))) {
      await ctx.pool.query(`UPDATE scandoel SET bewijs_methode = NULL, bewijs_at = NULL WHERE id = $1`, [d.id]);
      t = { ok: false, reden: 'Het bewijs van beheer klopt niet meer (PTR of bestand weg). Dit adres slaan we over tot het weer klopt.' };
    }
    toetsing.push(t.ok ? { adres: d.adres, ok: true } : { adres: d.adres, ok: false, reden: t.reden });
    if (t.ok) adressen.push(d.adres);
  }

  if (!adressen.length) {
    await ctx.pool.query(`UPDATE poortscan_run SET status = 'overgeslagen', finished_at = now(), toetsing = $2, melding = $3 WHERE id = $1`, [
      kandidaat.id,
      JSON.stringify(toetsing),
      'Geen enkel adres voldeed op dit moment aan de voorwaarden.',
    ]);
    return { status: 'overgeslagen', runId: kandidaat.id, pogingen: 0, open: 0 };
  }

  const doorgaan = async () => {
    if (!poortscanAan()) return false;
    const s = await one<{ status: string }>(ctx.pool, `SELECT status FROM scanopdracht WHERE id = $1`, [o.id]);
    return s?.status === 'actief' && nu() <= o.tot && binnenTijdvenster(o.uur_van, o.uur_tot, nu());
  };

  log(`poortscan run ${kandidaat.id}: ${adressen.length} adres(sen), profiel ${o.profiel}`);
  const uitslag = await scanPoorten({
    adressen,
    profiel: o.profiel,
    perSeconde: o.per_seconde,
    bronIp: ctx.bronIp,
    doorgaan,
    verbind: ctx.verbind,
    slaap: ctx.slaap,
    log: async (p) => {
      await ctx.pool.query(
        `INSERT INTO poortscan_log (run_id, adres, poort, uitkomst, ms, banner, bron_ip) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [kandidaat.id, p.adres, p.poort, p.uitkomst, p.ms, p.banner ?? null, ctx.bronIp ?? null],
      );
    },
  });
  const b = bevindingen(uitslag.open);
  const status = uitslag.gestopt ? 'gestopt' : 'klaar';
  await ctx.pool.query(
    `UPDATE poortscan_run SET status = $2, finished_at = now(), pogingen = $3, bevindingen = $4, toetsing = $5, melding = $6 WHERE id = $1`,
    [kandidaat.id, status, uitslag.pogingen, JSON.stringify(b), JSON.stringify(toetsing), uitslag.gestopt ? 'Gestopt: opdracht ingetrokken, vlag uit of tijdvenster voorbij.' : null],
  );
  return { status, runId: kandidaat.id, pogingen: uitslag.pogingen, open: uitslag.open.length };
}

