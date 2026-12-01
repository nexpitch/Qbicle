/**
 * Vlag voor "Apps met toegang en vergeten accounts". Standaard uit.
 *
 *   QBICLE_APPS_TOEGANG=aan                     voor iedereen met een M365- of Google-koppeling
 *   QBICLE_APPS_TOEGANG=<organisatie-id>,...    alleen voor deze organisaties (bèta)
 *
 * Uit betekent: Qbicle vraagt geen extra recht, leest de apps niet en toont de kaart niet.
 * Erik beslist per dienst bij de go/no-go van 22 januari 2027.
 */
export function appsToegangAan(organisatieId?: string | null, env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.QBICLE_APPS_TOEGANG ?? '').trim();
  if (!v || v === 'uit') return false;
  if (v === 'aan') return true;
  if (!organisatieId) return false;
  return v.split(',').map((x) => x.trim()).includes(organisatieId);
}
