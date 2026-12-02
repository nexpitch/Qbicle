import type { Pool } from 'pg';
import { many } from './db.ts';
import { PlatformError } from './errors.ts';

/**
 * Partnersoort (Erik 2-12-2026): wat een partner doet. Een partner kan meerdere soorten hebben.
 * - it-beheer: IT-beheer en beveiliging (de gewone IT-partner).
 * - webbouw: bouwt en onderhoudt websites.
 * - marketing: vindbaarheid in zoekmachines en AI, online marketing.
 *
 * Qbicle adviseert alleen wat er aantoonbaar mis is en verwijst door; het oplossen doet de partner.
 */
export const PARTNER_SOORTEN = ['it-beheer', 'webbouw', 'marketing'] as const;
export type PartnerSoort = (typeof PARTNER_SOORTEN)[number];

export const PARTNER_SOORT_NAAM: Record<PartnerSoort, string> = {
  'it-beheer': 'IT-beheer',
  webbouw: 'Webbouw',
  marketing: 'Marketing en vindbaarheid',
};

export function leesSoorten(tekst: string): PartnerSoort[] {
  const delen = tekst.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const fout = delen.filter((d) => !(PARTNER_SOORTEN as readonly string[]).includes(d));
  if (fout.length) throw new PlatformError('ongeldige_invoer', `Onbekende partnersoort: ${fout.join(', ')}. Kies uit ${PARTNER_SOORTEN.join(', ')}.`);
  return [...new Set(delen)] as PartnerSoort[];
}

/** Zet de soorten van een partner (alleen organisaties van het soort it-partner). Voor de cockpit. */
export async function zetPartnerSoorten(pool: Pool, partnerOrgId: string, soorten: PartnerSoort[]): Promise<{ naam: string }> {
  const r = await pool.query<{ name: string }>(
    `UPDATE organization SET partner_soorten = $2 WHERE id = $1 AND kind = 'it-partner' RETURNING name`,
    [partnerOrgId, soorten],
  );
  if (!r.rows[0]) throw new PlatformError('niet_gevonden', 'Geen IT-partner met dit id.');
  return { naam: r.rows[0].name };
}

export interface WebPartner {
  naam: string;
  soorten: PartnerSoort[];
  /** E-mailadres van een eigenaar van de partner, voor de knop "Stuur naar ...". */
  email: string | null;
}

/**
 * Partners van deze klant (actieve toegang) die helpen met websites of vindbaarheid.
 * Leest alleen gegevens van de eigen partners van de klant.
 */
export async function webPartnersVanKlant(pool: Pool, klantOrgId: string): Promise<WebPartner[]> {
  const rows = await many<{ name: string; partner_soorten: string[]; email: string | null }>(
    pool,
    `SELECT o.name, o.partner_soorten,
            (SELECT u.email FROM membership m JOIN app_user u ON u.id = m.user_id
              WHERE m.organization_id = o.id AND m.role = 'eigenaar' AND u.disabled_at IS NULL
              ORDER BY m.created_at LIMIT 1) AS email
       FROM partner_access pa JOIN organization o ON o.id = pa.partner_org_id
      WHERE pa.client_org_id = $1 AND pa.revoked_at IS NULL
        AND o.partner_soorten && ARRAY['webbouw', 'marketing']::text[]
      ORDER BY o.name`,
    [klantOrgId],
  );
  return rows.map((r) => ({ naam: r.name, soorten: r.partner_soorten as PartnerSoort[], email: r.email }));
}
