/**
 * Ontwerp v0.8 (lichte dashboardstijl met verhaalplaat, besluit Erik 2-12-2026).
 * Vlag QBICLE_ONTWERP_V08: leeg of 'uit' = huidige stijl, 'aan' = voor iedereen in de klantomgeving en het
 * partnerportaal, of een lijst organisatie-id's (komma's) voor een bèta; een IT-partner is ook een organisatie. Alleen een extra stijllaag (static/v08.css),
 * geen andere opbouw of tekst. Zie docs/ontwerp-v08.md.
 */
export function ontwerpV08Aan(organizationId?: string | null, env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.QBICLE_ONTWERP_V08 ?? '').trim();
  if (!v || v === 'uit') return false;
  if (!organizationId) return false;
  if (v === 'aan') return true;
  return v.split(',').map((x) => x.trim()).includes(organizationId);
}
