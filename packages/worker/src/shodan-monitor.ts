import { createHash } from 'node:crypto';
import type pg from 'pg';
import { many, one, shodanMonitorAdressen } from '@qbicle/platform';
import { MONITOR_TRIGGERS, shodanMonitorAan, shodanWebhookUrl, type MonitorApi } from '@qbicle/shodan';

/**
 * Shodan Monitor bijhouden (vlag QBICLE_SHODAN_MONITOR, standaard uit):
 *   - één webhook-melder voor alles (eenmalig aangemaakt, id in shodan_monitor_instelling);
 *   - per organisatie één melding ("alert") met precies de adressen die we ook verversen
 *     (klant bevestigd, geldig bewijs). Verandert die lijst, dan passen we hem aan; is hij leeg,
 *     dan verwijderen we de melding.
 * Het seintje van Shodan komt binnen op de API (/api/v1/shodan/monitor/<geheim>) en zet het adres
 * alleen vooraan in de rij; de Shodan-ronde haalt het daarna zelf op en maakt de signalen.
 */

export interface MonitorUitslag {
  aangemaakt: number;
  bijgewerkt: number;
  verwijderd: number;
  fouten: number;
}

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const zelfde = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join(',') === [...b].sort().join(',');

export async function syncShodanMonitor(pool: pg.Pool, api: MonitorApi, opts: { env?: NodeJS.ProcessEnv; nu?: Date; log?: (m: string) => void } = {}): Promise<MonitorUitslag | null> {
  const env = opts.env ?? process.env;
  if (!shodanMonitorAan(env)) return null;
  const url = shodanWebhookUrl(env)!;
  const uit: MonitorUitslag = { aangemaakt: 0, bijgewerkt: 0, verwijderd: 0, fouten: 0 };

  // De melder: opnieuw aanmaken als het webhookadres veranderde.
  let inst = await one<{ notifier_id: string; webhook_hash: string }>(pool, `SELECT notifier_id, webhook_hash FROM shodan_monitor_instelling WHERE id = 1`);
  if (!inst || inst.webhook_hash !== hash(url)) {
    const id = await api.maakWebhook(url);
    await pool.query(
      `INSERT INTO shodan_monitor_instelling (id, notifier_id, webhook_hash) VALUES (1, $1, $2)
       ON CONFLICT (id) DO UPDATE SET notifier_id = EXCLUDED.notifier_id, webhook_hash = EXCLUDED.webhook_hash, created_at = now()`,
      [id, hash(url)],
    );
    // Bestaande meldingen aan de nieuwe melder koppelen.
    for (const m of await many<{ alert_id: string }>(pool, `SELECT alert_id FROM shodan_monitor`)) await api.koppelNotifier(m.alert_id, id).catch(() => undefined);
    inst = { notifier_id: id, webhook_hash: hash(url) };
  }

  const gewenst = await shodanMonitorAdressen(pool, opts.nu ?? new Date());
  const bestaand = new Map((await many<{ organization_id: string; alert_id: string; adressen: string[] }>(pool, `SELECT organization_id, alert_id, adressen FROM shodan_monitor`)).map((r) => [r.organization_id, r]));

  for (const [org, ips] of gewenst) {
    const b = bestaand.get(org);
    try {
      if (!b) {
        // Geen namen of andere gegevens van de klant bij Shodan: alleen een willekeurig kenmerk.
        const id = await api.maakAlert(`qbicle-${hash(org).slice(0, 12)}`, ips);
        await api.zetTriggers(id, MONITOR_TRIGGERS);
        await api.koppelNotifier(id, inst.notifier_id);
        await pool.query(`INSERT INTO shodan_monitor (organization_id, alert_id, adressen) VALUES ($1, $2, $3)`, [org, id, ips]);
        uit.aangemaakt++;
      } else if (!zelfde(b.adressen, ips)) {
        await api.wijzigAlert(b.alert_id, ips);
        await pool.query(`UPDATE shodan_monitor SET adressen = $2, gesynced_at = now(), laatste_fout = NULL WHERE organization_id = $1`, [org, ips]);
        uit.bijgewerkt++;
      }
    } catch (err) {
      uit.fouten++;
      const melding = err instanceof Error ? err.message : 'Onbekende fout';
      opts.log?.(`Shodan Monitor voor een organisatie mislukt: ${melding}`);
      if (b) await pool.query(`UPDATE shodan_monitor SET laatste_fout = $2 WHERE organization_id = $1`, [org, melding.slice(0, 300)]);
    }
  }
  for (const [org, b] of bestaand) {
    if (gewenst.has(org)) continue;
    try {
      await api.verwijderAlert(b.alert_id);
      await pool.query(`DELETE FROM shodan_monitor WHERE organization_id = $1`, [org]);
      uit.verwijderd++;
    } catch (err) {
      uit.fouten++;
      opts.log?.(`Shodan Monitor opruimen mislukt: ${err instanceof Error ? err.message : 'Onbekende fout'}`);
    }
  }
  return uit;
}
