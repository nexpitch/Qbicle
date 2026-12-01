/**
 * Vlag voor het partnerportaal. Standaard uit.
 *
 *   QBICLE_PARTNERPORTAAL=aan                      voor alle IT-partners
 *   QBICLE_PARTNERPORTAAL=<partner-org-id>,...     alleen voor deze partners (bèta)
 *
 * Uit betekent: geen portaal, en een partner kan bij een klant nooit het abonnement wijzigen,
 * ook niet als de klant dat had toegestaan. Zo blijft alles bij het oude tot Erik hem aanzet.
 */
export function partnerportaalAan(partnerOrgId?: string | null, env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.QBICLE_PARTNERPORTAAL ?? '').trim();
  if (!v || v === 'uit') return false;
  if (v === 'aan') return true;
  if (!partnerOrgId) return false;
  return v.split(',').map((x) => x.trim()).includes(partnerOrgId);
}
