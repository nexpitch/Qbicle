import type { NagemaaktDomein } from '@qbicle/scanner';
import type { Platform } from './context.ts';
import { many } from './db.ts';
import { authorize } from './organizations.ts';

/**
 * Overzicht e-mailbescherming (30-11): nagemaakte domeinen per domein van de
 * klant, uit de laatste geslaagde scan. Wat Gmail of Microsoft 365 zelf aan
 * bescherming heeft, komt uit de koppeling (zie @qbicle/koppelingen).
 */
export interface NagemaaktOverzicht {
  /** Het domein van de klant. */
  domein: string;
  /** Asset-id van het domein, voor de link naar de bevindingen (accepteren als "van ons"). */
  assetId: string;
  gecontroleerd: number;
  gecontroleerdOp: Date;
  nagemaakt: NagemaaktDomein[];
}

export async function nagemaakteDomeinen(p: Platform, userId: string, organizationId: string): Promise<NagemaaktOverzicht[]> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  const rows = await many<{ domein: string; asset_id: string; value: { gecontroleerd?: number; nagemaakt?: NagemaaktDomein[] }; observed_at: Date }>(
    p.pool,
    `SELECT a.value AS domein, a.id AS asset_id, aa.value, aa.observed_at FROM asset_attribute aa
       JOIN asset a ON a.id = aa.asset_id AND a.type = 'domein' AND a.status = 'actief'
      WHERE a.organization_id = $1 AND aa.key = 'domein.nagemaakt'
      ORDER BY a.value`,
    [organizationId],
  );
  return rows.map((r) => ({
    domein: r.domein,
    assetId: r.asset_id,
    gecontroleerd: Number(r.value?.gecontroleerd ?? 0),
    gecontroleerdOp: r.observed_at,
    nagemaakt: Array.isArray(r.value?.nagemaakt) ? r.value.nagemaakt : [],
  }));
}
