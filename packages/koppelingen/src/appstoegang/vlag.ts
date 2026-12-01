/**
 * Vlag voor "Apps met toegang en vergeten accounts". Standaard uit.
 *
 *   QBICLE_APPS_TOEGANG=<organisatie-id>,...    alleen deze organisaties (bèta)
 *   QBICLE_APPS_TOEGANG=aan                     iedereen met een M365- of Google-koppeling
 *
 * Verplichte juristcheck vóór livegang (Erik 1-12-2026): in productie werkt "aan" pas als
 * QBICLE_APPS_TOEGANG_JURIST=akkoord-JJJJ-MM-DD is gezet, de datum van het schriftelijke akkoord van de
 * jurist op Directory.Read.All, de rechtentabel en de toestemmingstekst. Zonder dat akkoord blijft het
 * in productie bij de bèta per organisatie. Zie docs/apps-met-toegang.md, "Voor livegang".
 *
 * Uit betekent: Qbicle vraagt geen extra recht, leest de apps niet en toont de kaart niet.
 */
export const JURIST_AKKOORD = /^akkoord-\d{4}-\d{2}-\d{2}$/;

export function appsToegangAan(organisatieId?: string | null, env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.QBICLE_APPS_TOEGANG ?? '').trim();
  if (!v || v === 'uit') return false;
  if (v === 'aan') return env.NODE_ENV !== 'production' || JURIST_AKKOORD.test((env.QBICLE_APPS_TOEGANG_JURIST ?? '').trim());
  if (!organisatieId) return false;
  return v.split(',').map((x) => x.trim()).includes(organisatieId);
}
