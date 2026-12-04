import { audit, type Actor } from './audit.ts';
import { backupBewijsVoorStand, type BackupOordeel } from './backup.ts';
import type { Platform } from './context.ts';
import { assetLabel, getDashboard, type Dashboard } from './dashboard.ts';
import { many, one } from './db.ts';
import { PlatformError } from './errors.ts';
import { authorize } from './organizations.ts';

/**
 * "Download mijn stand": één pdf met de stand van de organisatie (kleine versie van het
 * deelbare bewijs, akkoord Erik 1-12-2026; deellink en vragenlijst komen in 1.1).
 *
 * Twee delen, nooit door elkaar:
 * - Gecontroleerd door Qbicle: urgentie, domeinen, wat we controleerden en wat niet, open acties,
 *   en per update hoeveel dagen die openstond (verzekeraars vragen "binnen 30 dagen").
 * - Opgegeven door jou: back-up, virusscanner, training. Dat kunnen we van buitenaf niet zien.
 * Niet gecontroleerd is nooit in orde, en de datum staat overal bij.
 */

export const ZELFOPGAVE_VRAGEN = {
  backup: {
    titel: 'Back-up',
    vraag: 'Maken jullie minstens elke dag een back-up die los van je systemen staat, en is terugzetten het afgelopen jaar getest?',
  },
  antivirus: {
    titel: 'Virusscanner',
    vraag: 'Draait er op alle laptops en computers een bijgewerkte virusscanner (bijvoorbeeld Microsoft Defender)?',
  },
  training: {
    titel: 'Training',
    vraag: 'Hebben alle medewerkers het afgelopen jaar uitleg gehad over phishing en veilig werken?',
  },
} as const;
export type ZelfopgaveVraag = keyof typeof ZELFOPGAVE_VRAGEN;
export const ZELFOPGAVE_ANTWOORDEN = ['ja', 'deels', 'nee'] as const;
export type ZelfopgaveAntwoord = (typeof ZELFOPGAVE_ANTWOORDEN)[number];
export const ZELFOPGAVE_LABEL: Record<ZelfopgaveAntwoord, string> = { ja: 'Ja', deels: 'Deels', nee: 'Nee' };

/** Termijn die verzekeraars noemen voor het installeren van updates (o.a. Achmea). */
export const UPDATE_TERMIJN_DAGEN = 30;

/** Bevindingen die over een ontbrekende update of verouderde software gaan. "Binnenkort einde" is nog geen achterstand. */
export function isUpdateBevinding(findingKey: string): boolean {
  if (/binnenkort/.test(findingKey)) return false;
  return /update|kwetsbaar|einde_ondersteuning|einde_distro|bibliotheek_einde/.test(findingKey);
}

export interface UpdateRegel {
  titel: string;
  asset: string;
  gezien: Date;
  opgelost: Date | null;
  /** Hele dagen tussen eerst gezien en opgelost (of nu, als hij nog openstaat). */
  dagen: number;
  binnenTermijn: boolean;
}

export function updateDagen(r: { first_seen: Date; resolved_at: Date | null }, now: Date): number {
  return Math.max(0, Math.floor(((r.resolved_at ?? now).getTime() - r.first_seen.getTime()) / 86_400_000));
}

export interface Stand {
  organisatie: string;
  gemaakt: Date;
  dashboard: Pick<Dashboard, 'urgency' | 'band' | 'lastScanAt' | 'coverage' | 'domains' | 'groups' | 'actions' | 'perDomein'>;
  updates: {
    regels: UpdateRegel[];
    open: number;
    opgelostBinnenTermijn: number;
    opgelost: number;
  };
  /**
   * Back-up-bewijs uit doorgestuurde back-upmails (vlag QBICLE_BACKUP). Null = niet gecontroleerd:
   * dan blijft back-up alleen "Opgegeven door jou".
   */
  backup: BackupOordeel | null;
  zelfopgave: { vraag: ZelfopgaveVraag; titel: string; tekst: string; antwoord: ZelfopgaveAntwoord | null; toelichting: string | null; door: string | null; op: Date | null }[];
}

/** Alles voor de pdf. Updates: open, plus opgelost in de afgelopen 12 maanden. */
export async function getStand(p: Pick<Platform, 'pool'>, userId: string, organizationId: string, now = new Date()): Promise<Stand> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  const org = (await one<{ name: string }>(p.pool, 'SELECT name FROM organization WHERE id = $1', [organizationId]))!;
  const d = await getDashboard(p, userId, organizationId, now, { metDmarcKaart: false });
  const rijen = await many<{ finding_key: string; title: string; type: string; value: string; first_seen: Date; resolved_at: Date | null }>(
    p.pool,
    `SELECT f.finding_key, f.title, a.type, a.value, f.first_seen, f.resolved_at
       FROM finding f JOIN asset a ON a.id = f.asset_id
      WHERE a.organization_id = $1 AND f.certainty IN ('vastgesteld', 'opgegeven')
        AND (f.resolved_at IS NULL OR f.resolved_at > $2::timestamptz - interval '365 days')
      ORDER BY f.resolved_at IS NOT NULL, f.first_seen`,
    [organizationId, now],
  );
  const regels: UpdateRegel[] = rijen
    .filter((r) => isUpdateBevinding(r.finding_key))
    .map((r) => {
      const dagen = updateDagen(r, now);
      return { titel: r.title, asset: assetLabel(r), gezien: r.first_seen, opgelost: r.resolved_at, dagen, binnenTermijn: dagen <= UPDATE_TERMIJN_DAGEN };
    });
  const opgelost = regels.filter((r) => r.opgelost);
  const opgaven = await many<{ vraag: ZelfopgaveVraag; antwoord: ZelfopgaveAntwoord; toelichting: string | null; email: string | null; opgegeven_at: Date }>(
    p.pool,
    `SELECT z.vraag, z.antwoord, z.toelichting, u.email::text AS email, z.opgegeven_at
       FROM zelfopgave z LEFT JOIN app_user u ON u.id = z.opgegeven_door WHERE z.organization_id = $1`,
    [organizationId],
  );
  const perVraag = new Map(opgaven.map((o) => [o.vraag, o]));
  return {
    organisatie: org.name,
    gemaakt: now,
    dashboard: d,
    backup: await backupBewijsVoorStand(p.pool, organizationId, now),
    updates: {
      regels,
      open: regels.filter((r) => !r.opgelost).length,
      opgelost: opgelost.length,
      opgelostBinnenTermijn: opgelost.filter((r) => r.binnenTermijn).length,
    },
    zelfopgave: (Object.keys(ZELFOPGAVE_VRAGEN) as ZelfopgaveVraag[]).map((v) => {
      const o = perVraag.get(v);
      return {
        vraag: v,
        titel: ZELFOPGAVE_VRAGEN[v].titel,
        tekst: ZELFOPGAVE_VRAGEN[v].vraag,
        antwoord: o?.antwoord ?? null,
        toelichting: o?.toelichting ?? null,
        door: o?.email ?? null,
        op: o?.opgegeven_at ?? null,
      };
    }),
  };
}

export async function setZelfopgave(
  p: Pick<Platform, 'pool'>,
  actor: Actor & { userId: string },
  organizationId: string,
  input: { vraag: string; antwoord: string; toelichting?: string | null },
): Promise<void> {
  await authorize(p.pool, actor.userId, organizationId, 'bevindingen:accepteren');
  if (!(input.vraag in ZELFOPGAVE_VRAGEN)) throw new PlatformError('ongeldige_invoer', 'Onbekende vraag.');
  if (!(ZELFOPGAVE_ANTWOORDEN as readonly string[]).includes(input.antwoord)) throw new PlatformError('ongeldige_invoer', 'Kies ja, deels of nee.');
  const toelichting = input.toelichting?.trim().slice(0, 300) || null;
  await p.pool.query(
    `INSERT INTO zelfopgave (organization_id, vraag, antwoord, toelichting, opgegeven_door, opgegeven_at) VALUES ($1, $2, $3, $4, $5, now())
     ON CONFLICT (organization_id, vraag) DO UPDATE SET antwoord = EXCLUDED.antwoord, toelichting = EXCLUDED.toelichting,
       opgegeven_door = EXCLUDED.opgegeven_door, opgegeven_at = now()`,
    [organizationId, input.vraag, input.antwoord, toelichting, actor.userId],
  );
  await audit(p.pool, actor, { organizationId, action: 'stand.opgegeven', subject: input.vraag });
}
