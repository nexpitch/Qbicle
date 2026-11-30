/**
 * Algemene teksten (uit het scoremodel) noemen soms "dit domein". In een overzicht met
 * meerdere domeinen zegt dat niets, dus vullen we de echte naam in, met extensie.
 */

/** "nexpitch.nl", "nexpitch.nl en nexpitch.com" of "nexpitch.nl en 3 andere". */
export function naamLijst(namen: readonly string[]): string {
  const u = [...new Set(namen.filter(Boolean))];
  if (u.length === 0) return '';
  if (u.length === 1) return u[0]!;
  if (u.length === 2) return `${u[0]} en ${u[1]}`;
  return `${u[0]} en ${u.length - 1} andere`;
}

/** Vervangt "dit domein" (ook aan het begin van een zin) door de namen. Zonder namen blijft de tekst gelijk. */
export function metNamen(tekst: string, namen: readonly string[]): string {
  const lijst = naamLijst(namen);
  if (!lijst) return tekst;
  return tekst.replace(/\b[Dd]it domein\b/g, () => lijst);
}
