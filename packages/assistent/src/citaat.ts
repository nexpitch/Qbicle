/**
 * Citaatcontrole van de helpagent: harde waarden moeten letterlijk uit een bron komen.
 *
 * De bron-id-controle (controleerBronnen) zegt alleen dát er een bron is. Deze controle
 * kijkt naar wat het gevaarlijkst is om te verzinnen: DNS-regels, bedragen, percentages,
 * termijnen en poortnummers. Elke zo'n waarde in het antwoord moet terug te vinden zijn in
 * de teksten die de tools in dit gesprek teruggaven (of in de vraag zelf). Zo niet, dan
 * wordt het antwoord "dat weet ik niet" en telt het als les voor de kennisbank.
 */

export type WaardeSoort = 'dns' | 'bedrag' | 'percentage' | 'termijn' | 'poort';

export interface HardeWaarde {
  soort: WaardeSoort;
  /** Zoals in het antwoord. */
  tekst: string;
  /** Voor dns: de genormaliseerde regel. Voor de rest: het getal. */
  sleutel: string;
}

const DNS: RegExp[] = [
  /v=(?:spf1|dmarc1|dkim1|stsv1|tlsrptv1)\b[^\n`"'<>]*/gi,
  /\binclude:[a-z0-9._-]+/gi,
  /\b(?:rua|ruf)=mailto:[^\s;"'`<>]+/gi,
  /\bp=(?:none|quarantine|reject)\b/gi,
  /\bmode:\s*(?:enforce|testing|none)\b/gi,
];
const GETAL = '(\\d{1,6}(?:[.,]\\d{1,2})?)';
const BEDRAG: RegExp[] = [new RegExp(`€\\s?${GETAL}`, 'g'), new RegExp(`${GETAL}\\s?(?:euro|eur)\\b`, 'gi')];
const PERCENTAGE = new RegExp(`${GETAL}\\s?(?:%|procent)`, 'gi');
const TERMIJN = new RegExp(`\\b${GETAL}\\s?(?:dagen|dag|werkdagen|weken|week|maanden|maand|jaar|jaren|uur|uren|minuten|minuut)\\b`, 'gi');
const POORT = /\bpoort(?:nummer)?\s?(\d{1,5})\b/gi;

function dnsNorm(s: string): string {
  return s
    .toLowerCase()
    .replace(/\\"/g, '')
    .replace(/["'`\s]/g, '')
    .replace(/[.;,]+$/, '');
}

/** Een DNS-record loopt door zolang de woorden op recordonderdelen lijken (v=, p=, include:, ~all). */
const RECORD_WOORD = /^(?:[~+?-]?(?:all|a|mx|ptr)|[^\s]*[=:][^\s]*)[;,]?$/i;
function knipRecord(s: string): string {
  const woorden = s.split(/\s+/);
  const uit: string[] = [];
  for (const w of woorden) {
    const kaal = w.replace(/[.]+$/, '');
    if (!RECORD_WOORD.test(kaal)) break;
    uit.push(kaal);
    if (kaal !== w) break; // zin eindigt met een punt
  }
  return uit.join(' ');
}

function getalNorm(s: string): string {
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? String(n) : s;
}

/** Alle harde waarden in een tekst. */
export function hardeWaarden(tekst: string): HardeWaarde[] {
  const uit: HardeWaarde[] = [];
  const zie = new Set<string>();
  const voeg = (soort: WaardeSoort, t: string, sleutel: string) => {
    const k = `${soort}|${sleutel}`;
    if (!sleutel || zie.has(k)) return;
    zie.add(k);
    uit.push({ soort, tekst: t.trim(), sleutel });
  };
  for (const r of DNS) for (const m of tekst.matchAll(r)) {
    const regel = r === DNS[0] ? knipRecord(m[0]) : m[0];
    voeg('dns', regel, dnsNorm(regel));
  }
  for (const r of BEDRAG) for (const m of tekst.matchAll(r)) voeg('bedrag', m[0], getalNorm(m[1]!));
  for (const m of tekst.matchAll(PERCENTAGE)) voeg('percentage', m[0], getalNorm(m[1]!));
  for (const m of tekst.matchAll(TERMIJN)) voeg('termijn', m[0], getalNorm(m[1]!));
  for (const m of tekst.matchAll(POORT)) voeg('poort', m[0], m[1]!);
  return uit;
}

/** Komt dit getal los voor in de bron? Bedragen mogen ook in centen staan (2900 = €29). */
function getalInBron(n: string, bron: string, metCenten: boolean): boolean {
  const vormen = new Set([n, n.replace('.', ',')]);
  const num = Number(n);
  if (Number.isInteger(num)) {
    vormen.add(`${num}.00`);
    vormen.add(`${num},00`);
    if (metCenten) vormen.add(String(num * 100));
  } else if (metCenten && Number.isFinite(num)) {
    vormen.add(String(Math.round(num * 100)));
  }
  for (const v of vormen) {
    const esc = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?<![0-9.,])${esc}(?![0-9]|[.,][0-9])`).test(bron)) return true;
  }
  return false;
}

export interface CitaatUitslag {
  ok: boolean;
  /** Waarden die in geen enkele bron staan. */
  ontbrekend: HardeWaarde[];
}

/**
 * Controleert of elke harde waarde in het antwoord in de bronnen (of de vraag) staat.
 * bronnen: de ruwe teksten die de tools teruggaven (JSON of artikeltekst).
 */
export function controleerWaarden(antwoord: string, bronnen: string[], vraag = ''): CitaatUitslag {
  const ruw = [...bronnen, vraag].join('\n');
  const dnsBron = dnsNorm(ruw);
  const ontbrekend = hardeWaarden(antwoord).filter((w) => {
    if (w.soort === 'dns') return !dnsBron.includes(w.sleutel);
    return !getalInBron(w.sleutel, ruw, w.soort === 'bedrag');
  });
  return { ok: ontbrekend.length === 0, ontbrekend };
}
