/**
 * Vraagtekst schonen voor de leercyclus van de helpagent.
 *
 * Wat de leercyclus bewaart, mag niet naar een klant te herleiden zijn: geen organisatie,
 * geen gebruiker, en in de tekst zelf geen domeinnamen, e-mailadressen, IP-adressen,
 * telefoonnummers, links of lange nummers. Die vervangen we door een label zoals [domein].
 *
 * Lijkt de vraag een wachtwoord, sleutel of token te bevatten, dan bewaren we de vraag
 * helemaal niet (bevatGeheim). Liever een gemiste les dan een gelekt geheim.
 *
 * Namen van personen herkennen we niet betrouwbaar. Daarom bewaren we nooit wie de vraag
 * stelde en ruimen we leervragen na 26 weken op (zie docs/helpagent.md).
 */

const GEHEIM: RegExp[] = [
  /\b(?:wachtwoord|password|passwd|pwd|wachtwoorden|pincode|pin)\s*(?:is|=|:)\s*\S+/i,
  /\b(?:api[-_ ]?key|apikey|sleutel|token|secret|geheim)\s*(?:is|=|:)\s*\S{6,}/i,
  /\bsk-[a-z0-9-]{10,}/i, // Anthropic/OpenAI-achtige sleutels
  /\b(?:ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{10,}/, // GitHub-tokens
  /\bAKIA[0-9A-Z]{12,}/, // AWS-toegangssleutel
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, // JWT
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(?=[A-Za-z0-9+/_-]{24,}\b)(?=[^\s]*[0-9])(?=[^\s]*[a-z])(?=[^\s]*[A-Z])[A-Za-z0-9+/_-]{24,}/, // lange willekeurige reeks
];

/** true als de tekst op een wachtwoord, sleutel of token lijkt: dan bewaren we hem niet. */
export function bevatGeheim(tekst: string): boolean {
  return GEHEIM.some((r) => r.test(tekst));
}

const VERVANG: [RegExp, string][] = [
  [/\bhttps?:\/\/\S+/gi, '[link]'],
  [/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, '[e-mail]'],
  [/\b(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?\b/g, '[ip]'],
  [/\b(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{0,4}\b/gi, '[ip]'],
  [/(?:\+|00)\d{2}[\s-]?\d(?:[\s-]?\d){7,10}\b/g, '[telefoon]'],
  [/\b0\d(?:[\s-]?\d){8}\b/g, '[telefoon]'],
  [/\bNL\d{2}[A-Z]{4}\d{10}\b/gi, '[rekening]'],
  // Domeinnamen (ook subdomeinen). Bekende onderwerpen zoals "v=spf1" vallen hier niet onder.
  [/\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,24})\b/gi, '[domein]'],
  [/\b\d{6,}\b/g, '[nummer]'],
];

/** Woorden met een punt die geen domeinnaam zijn maar een onderwerp. */
const GEEN_DOMEIN = /^(?:v=spf1|v=dmarc1|m365|o365|node\.js|asp\.net|vue\.js|next\.js|e\.d|o\.a|bijv|d\.w\.z)$/i;

/**
 * Schoont een vraag voor de leercyclus. Geeft null als de vraag niet bewaard mag worden
 * (leeg of met een geheim erin). Hooguit 300 tekens.
 */
export function schoonVraag(tekst: string): string | null {
  // eslint-disable-next-line no-control-regex
  let t = String(tekst ?? '').replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || bevatGeheim(t)) return null;
  for (const [r, label] of VERVANG) {
    t = t.replace(r, (m) => (label === '[domein]' && GEEN_DOMEIN.test(m) ? m : label));
  }
  t = t.replace(/(\[(?:domein|link|e-mail|ip|telefoon|nummer|rekening)\])(?:\s*,?\s*\1)+/g, '$1');
  if (t.length > 300) t = `${t.slice(0, 300)}…`;
  return t || null;
}

/** Sleutel om dezelfde vraag te tellen: kleine letters, zonder leestekens. */
export function vraagSleutel(geschoond: string): string {
  return geschoond
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9[\] -]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}
