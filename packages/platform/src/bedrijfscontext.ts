import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { many, one } from './db.ts';
import { notFound } from './errors.ts';
import { authorize, isUuid } from './organizations.ts';

/**
 * Bedrijfscontext voor de score (scoremodel v0.9, akkoord Erik 2-12-2026).
 *
 * Een bevinding op een asset waar het bedrijf op draait, weegt zwaarder (factor c), en een
 * vastgesteld lek dat gijzelsoftwarebendes gebruiken op zo'n asset is altijd Direct oppakken.
 *
 * Wat is bedrijfskritisch? De klant beslist; zolang die niets zegt, bepaalt Qbicle het zelf:
 * - mail (mailserver-assets): zonder mail ligt het bedrijf stil;
 * - inlog op afstand (VPN, Citrix, extern bureaublad): de favoriete ingang van gijzelsoftware;
 * - het webadres van een systeem uit het systeemregister (webshop, klantportaal, ...).
 *
 * Vlag (standaard uit, dan rekent de score precies als v0.8):
 *   QBICLE_SCORE_CONTEXT=aan                 voor iedereen
 *   QBICLE_SCORE_CONTEXT=<org-id>,...        alleen voor deze organisaties (bèta)
 */
export function scoreContextAan(organizationId?: string | null, env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.QBICLE_SCORE_CONTEXT ?? '').trim();
  if (!v || v === 'uit') return false;
  if (v === 'aan') return true;
  if (!organizationId) return false;
  return v.split(',').map((x) => x.trim()).includes(organizationId);
}

export type KritiekReden = 'klant' | 'mail' | 'inlog-op-afstand' | 'systeem';

/** Hostnaam uit een assetwaarde ("https://vpn.voorbeeld.nl/x" of "vpn.voorbeeld.nl"). */
export function hostVan(waarde: string): string {
  const s = waarde.trim().toLowerCase();
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//.test(s)) return new URL(s).hostname.replace(/\.$/, '');
  } catch {
    // val terug op de ruwe waarde
  }
  return s.split('/')[0]!.split(':')[0]!.replace(/\.$/, '');
}

export interface KritiekInvoer {
  assets: { id: string; type: string; value: string; kritiek?: 'ja' | 'nee' | null }[];
  /** Open bevindingen: alleen asset en sleutel zijn nodig. */
  findings: { asset_id: string; finding_key: string }[];
  /** Webadressen uit het systeemregister. */
  systeemAdressen: string[];
}

/** Per asset-id of het bedrijfskritisch is, en waarom. Pure functie, zodat hij los te testen is. */
export function bepaalKritiek(inv: KritiekInvoer): Map<string, KritiekReden> {
  const hostsOpAfstand = new Set<string>();
  const byId = new Map(inv.assets.map((a) => [a.id, a]));
  for (const f of inv.findings) {
    if (f.finding_key !== 'inlog.op_afstand') continue;
    const a = byId.get(f.asset_id);
    if (a) hostsOpAfstand.add(hostVan(a.value));
  }
  const systeemHosts = new Set(inv.systeemAdressen.filter(Boolean).map(hostVan));
  const uit = new Map<string, KritiekReden>();
  for (const a of inv.assets) {
    if (a.kritiek === 'nee') continue;
    if (a.kritiek === 'ja') {
      uit.set(a.id, 'klant');
      continue;
    }
    const host = hostVan(a.value);
    if (a.type === 'mailserver') uit.set(a.id, 'mail');
    else if (hostsOpAfstand.has(host)) uit.set(a.id, 'inlog-op-afstand');
    else if (systeemHosts.has(host)) uit.set(a.id, 'systeem');
  }
  return uit;
}

export async function systeemAdressen(p: Pick<Platform, 'pool'>, organizationId: string): Promise<string[]> {
  const rows = await many<{ adres: string }>(p.pool, `SELECT adres FROM systeem WHERE organization_id = $1 AND adres IS NOT NULL`, [organizationId]);
  return rows.map((r) => r.adres);
}

/**
 * De klant zegt zelf of een asset bedrijfskritisch is: 'ja', 'nee', of null (Qbicle bepaalt het).
 * Zelfde recht als bevindingen accepteren: het verandert hoe zwaar bevindingen wegen.
 */
export async function zetKritiek(
  p: Pick<Platform, 'pool'>,
  actor: Actor & { userId: string },
  organizationId: string,
  assetId: string,
  kritiek: 'ja' | 'nee' | null,
): Promise<void> {
  await authorize(p.pool, actor.userId, organizationId, 'bevindingen:accepteren');
  if (!isUuid(assetId)) throw notFound('Dit asset');
  const r = await one<{ value: string }>(
    p.pool,
    `UPDATE asset SET kritiek = $3 WHERE id = $1 AND organization_id = $2 RETURNING value`,
    [assetId, organizationId, kritiek],
  );
  if (!r) throw notFound('Dit asset');
  await audit(p.pool, actor, { organizationId, action: 'asset.kritiek_gezet', subject: r.value, detail: { kritiek } });
}
