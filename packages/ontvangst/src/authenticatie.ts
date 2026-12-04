import type { Koppen } from './bericht.ts';

/**
 * Wat onze eigen ontvangende mailserver over de afzender vaststelde (Authentication-Results,
 * RFC 8601). Een afzender kan zelf zo'n kopregel meesturen, dus:
 * - alleen kopregels met de authserv-id van onze eigen mailserver (QBICLE_ONTVANGST_AUTHSERV);
 * - daarvan alleen de bovenste: die voegt de laatste server (de onze) toe. Een nagemaakte regel
 *   met dezelfde id staat altijd lager.
 * Zonder geconfigureerde id: niets (dan controleren we niets en tellen rapporten niet als bewezen).
 */
export interface DkimUitslag {
  resultaat: string;
  /** header.d (of het domein uit header.i), kleine letters. */
  domein: string;
}

export function leesAuthenticatie(koppen: Koppen | undefined, authservId: string | undefined): DkimUitslag[] {
  const id = (authservId ?? '').trim().toLowerCase();
  if (!koppen || !id) return [];
  const regel = (koppen.get('authentication-results') ?? []).find((r) => authserv(r) === id);
  if (!regel) return [];
  const uit: DkimUitslag[] = [];
  for (const deel of zonderCommentaar(regel).split(';').slice(1)) {
    const m = deel.trim().match(/^dkim\s*=\s*([a-z]+)\b(.*)$/i);
    if (!m) continue;
    const d = m[2]!.match(/\bheader\.d\s*=\s*"?([a-z0-9.-]+)"?/i)?.[1] ?? m[2]!.match(/\bheader\.i\s*=\s*"?[^@\s;"]*@([a-z0-9.-]+)"?/i)?.[1];
    if (d) uit.push({ resultaat: m[1]!.toLowerCase(), domein: d.toLowerCase().replace(/\.$/, '') });
  }
  return uit;
}

/** De authserv-id: het eerste woord vóór de eerste puntkomma (eventueel gevolgd door een versie). */
function authserv(regel: string): string {
  return zonderCommentaar(regel).split(';')[0]!.trim().split(/\s+/)[0]!.toLowerCase();
}

function zonderCommentaar(s: string): string {
  // Commentaar tussen haakjes (mag genest) weghalen; begrensd tegen rare invoer.
  let uit = s.slice(0, 8000);
  for (let i = 0; i < 5 && /\([^()]*\)/.test(uit); i++) uit = uit.replace(/\([^()]*\)/g, ' ');
  return uit;
}
