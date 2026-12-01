import { one, purgeExpiredDeals } from '@qbicle/platform';
import { DnsUnavailableError, DomainNotFoundError, OptOutError, rdapVoor, scanDomain, type ScanReport } from '@qbicle/scanner';
import type { WorkerContext } from './worker.ts';

/**
 * Qbicle Audit: de buitenkant-scan van de domeinen van een doelonderneming.
 *
 * Zelfde scangrenzen als altijd: alleen de passieve scanner (niveau 0 en 1: DNS,
 * één TLS-verbinding, de homepage en security.txt), plus de openbare
 * registratiegegevens (RDAP). Niets uitproberen, niet inloggen. Een domein op de
 * opt-outlijst slaan we over. De domeinen zijn niet van de besteller, dus er is
 * geen domeinbevestiging; daarom doen we bewust niet meer dan een gewone bezoeker.
 *
 * Het rapport komt als JSON bij de deal (tabel deal_scan) en gaat niet naar de
 * gewone assets en bevindingen van een organisatie. Zijn alle domeinen klaar,
 * dan gaat de deal naar review door een Qbicle-expert.
 */

interface DealScanJob {
  id: string;
  dealId: string;
  domain: string;
}

/** Na zoveel pogingen geven we een domein op (DNS-storing aan onze kant). */
const MAX_POGINGEN = 3;

export async function claimNextDealScan(ctx: WorkerContext): Promise<DealScanJob | null> {
  const r = await one<{ id: string; deal_id: string; domain: string }>(
    ctx.pool,
    `WITH next AS (SELECT id FROM deal_scan WHERE status = 'wachtrij' ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1)
     UPDATE deal_scan s SET status = 'bezig', started_at = now(), claimed_by = $1, attempts = s.attempts + 1
       FROM next WHERE s.id = next.id
     RETURNING s.id, s.deal_id, s.domain`,
    [ctx.workerId],
  );
  return r ? { id: r.id, dealId: r.deal_id, domain: r.domain } : null;
}

async function afronden(ctx: WorkerContext, dealId: string): Promise<void> {
  // Alle domeinen klaar of mislukt: naar review (vier-ogen) vóór oplevering.
  await ctx.pool.query(
    `UPDATE deal SET status = 'in_review'
      WHERE id = $1 AND status = 'scan_bezig'
        AND NOT EXISTS (SELECT 1 FROM deal_scan WHERE deal_id = $1 AND status IN ('wachtrij', 'bezig'))`,
    [dealId],
  );
}

export async function runDealScanJob(ctx: WorkerContext, job: DealScanJob): Promise<'klaar' | 'mislukt' | 'opnieuw'> {
  const log = ctx.log ?? (() => {});
  try {
    const opt = await one(ctx.pool, 'SELECT 1 FROM scan_opt_out WHERE name = $1', [job.domain]);
    if (opt) throw new OptOutError(`${job.domain} heeft gevraagd niet gescand te worden.`);
    const run = ctx.scan ?? scanDomain;
    const report: ScanReport = await run(job.domain, { net: ctx.net, maxLevel: 1, optOut: ctx.optOut });
    const rdap = await rdapVoor(ctx.net, job.domain).catch(() => null);
    await ctx.pool.query(
      `UPDATE deal_scan SET status = 'klaar', report = $3, rdap = $4, error = NULL, finished_at = now() WHERE id = $1 AND claimed_by = $2`,
      [job.id, ctx.workerId, JSON.stringify(report), rdap ? JSON.stringify(rdap) : null],
    );
    log(`Audit-scan ${job.domain} klaar (urgentie ${report.score.urgency}).`);
    await afronden(ctx, job.dealId);
    return 'klaar';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const tijdelijk = err instanceof DnsUnavailableError;
    const r = await one<{ attempts: number }>(ctx.pool, 'SELECT attempts FROM deal_scan WHERE id = $1', [job.id]);
    if (tijdelijk && (r?.attempts ?? MAX_POGINGEN) < MAX_POGINGEN) {
      await ctx.pool.query(`UPDATE deal_scan SET status = 'wachtrij', error = $2 WHERE id = $1`, [job.id, message.slice(0, 500)]);
      return 'opnieuw';
    }
    const uitleg = err instanceof DomainNotFoundError || err instanceof OptOutError || tijdelijk ? message : 'De scan liep vast. Een Qbicle-expert kijkt ernaar.';
    await ctx.pool.query(`UPDATE deal_scan SET status = 'mislukt', error = $2, finished_at = now() WHERE id = $1`, [job.id, uitleg.slice(0, 500)]);
    log(`Audit-scan ${job.domain} mislukt: ${message}`);
    await afronden(ctx, job.dealId);
    return 'mislukt';
  }
}

/** Werkt de Audit-wachtrij af en ruimt deals op waarvan de bewaartermijn voorbij is. */
export async function drainDealQueue(ctx: WorkerContext, max = 50): Promise<{ klaar: number; mislukt: number; verwijderd: number }> {
  const stats = { klaar: 0, mislukt: 0, verwijderd: 0 };
  for (let i = 0; i < max; i++) {
    const job = await claimNextDealScan(ctx);
    if (!job) break;
    const r = await runDealScanJob(ctx, job);
    if (r === 'klaar') stats.klaar++;
    if (r === 'mislukt') stats.mislukt++;
    if (r === 'opnieuw') break;
  }
  stats.verwijderd = await purgeExpiredDeals(ctx.pool);
  return stats;
}
