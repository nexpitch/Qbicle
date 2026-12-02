import { leesArtikel, type Artikel } from './index.ts';

/**
 * Risicoregel voor wijzigingen aan de kennisbank (helpagent, 2-12-2026). Bepaalt wie een
 * wijziging aan een helpartikel moet keuren voordat de helpagent het gebruikt:
 *
 *  groen  Alleen zoekwoorden toegevoegd of spelling verbeterd; de inhoud blijft gelijk.
 *         Mag automatisch samenvoegen als de evaluatieset groen is én de repository-variabele
 *         QBICLE_HELPAGENT_AUTOMERGE = 1 staat (standaard uit).
 *  oranje Nieuw artikel of nieuwe uitleg. Eén mens leest en keurt in de PR.
 *  rood   Juridisch (voorwaarden, privacy, AVG, NIS2, wet), de score en urgentie, klantacties
 *         (DNS-waarden, instellingen, stappen bij een actie), prijzen en abonnement, en
 *         uitspraken over de beveiliging van Qbicle zelf. Mens plus primaire bron; juridisch via de jurist.
 *
 * Zie docs/helpagent.md. Agents voegen oranje en rood nooit zelf samen.
 */
export type Risico = 'groen' | 'oranje' | 'rood';

export interface RisicoUitslag {
  risico: Risico;
  redenen: string[];
}

const ROOD: { naam: string; r: RegExp }[] = [
  { naam: 'juridisch', r: /\b(?:avg|gdpr|privacy\w*|voorwaarden|verwerkersovereenkomst|aansprakelijk\w*|nis2|cyberbeveiligingswet|wet(?:telijk|ten)?|strafbaar|computervredebreuk|boete|toezichthouder|autoriteit persoonsgegevens|juridisch\w*|data act|cra|ai-verordening)\b/i },
  { naam: 'score of urgentie', r: /\b(?:urgentiescore|score\w*|urgentie|band (?:rood|oranje|groen)|zwaarte|ernst)\b/i },
  { naam: 'prijs of abonnement', r: /€|\b(?:euro|prijs\w*|kost(?:en|t)?|abonnement\w*|opzeg\w*|proefperiode|factu\w*|incasso|btw|terugbetal\w*)\b/i },
  { naam: 'klantactie met DNS-waarde of instelling', r: /\bv=(?:spf1|dmarc1|dkim1|stsv1)\b|\binclude:|\b(?:txt|cname|mx)-record\b|\bp=(?:none|quarantine|reject)\b/i },
  { naam: 'beveiliging van Qbicle zelf', r: /\b(?:qbicle (?:is|wordt|zelf) (?:veilig|beveiligd|getest)|pentest van qbicle|versleutel\w*|encryptie|certificering|iso ?27001|soc ?2)\b/i },
];

function inhoudRisico(a: Pick<Artikel, 'titel' | 'samenvatting' | 'tekst' | 'acties'>): RisicoUitslag {
  const tekst = `${a.titel}\n${a.samenvatting}\n${a.tekst}`;
  const redenen = ROOD.filter((x) => x.r.test(tekst)).map((x) => x.naam);
  if (a.acties.length) redenen.push(`hoort bij een klantactie (${a.acties.join(', ')})`);
  return redenen.length ? { risico: 'rood', redenen } : { risico: 'oranje', redenen: ['nieuwe of gewijzigde uitleg'] };
}

function woorden(s: string): string[] {
  return s.toLowerCase().split(/[^\p{L}\p{N}=:~%€.-]+/u).filter(Boolean);
}

/** Levenshtein op woorden, met een plafond (we willen alleen weten of het "klein" is). */
function woordAfstand(a: string[], b: string[], max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let vorige = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const rij = [i];
    let minRij = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(vorige[j]! + 1, rij[j - 1]! + 1, vorige[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      rij.push(v);
      if (v < minRij) minRij = v;
    }
    if (minRij > max) return max + 1;
    vorige = rij;
  }
  return vorige[b.length]!;
}

/** Letterafstand tussen twee woorden (voor "is dit een tikfout?"). */
function letterAfstand(a: string, b: string): number {
  return woordAfstand([...a], [...b], 3);
}

const GETAL = /\d/;

/**
 * Is het verschil tussen twee teksten alleen spelling? Hooguit een paar woorden anders,
 * elk woord hooguit twee letters verschil, en geen getal of DNS-waarde aangeraakt.
 */
export function alleenSpelling(oud: string, nieuw: string): boolean {
  if (oud === nieuw) return true;
  const a = woorden(oud);
  const b = woorden(nieuw);
  if (a.length !== b.length) return false;
  let anders = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    anders++;
    if (GETAL.test(a[i]!) || GETAL.test(b[i]!) || /[=:%€]/.test(a[i]! + b[i]!)) return false;
    if (letterAfstand(a[i]!, b[i]!) > 2) return false;
  }
  return anders <= Math.max(3, Math.round(a.length * 0.01));
}

/**
 * Risico van één wijziging aan een artikelbestand.
 * oud = inhoud vóór de wijziging (undefined bij een nieuw artikel), nieuw = erna (undefined bij verwijderen).
 */
export function risicoVanWijziging(slug: string, oud: string | undefined, nieuw: string | undefined): RisicoUitslag {
  if (nieuw === undefined) return { risico: 'oranje', redenen: ['artikel verwijderd'] };
  const n = leesArtikel(slug, nieuw);
  if (oud === undefined) {
    const r = inhoudRisico(n);
    return { risico: r.risico, redenen: ['nieuw artikel', ...r.redenen.filter((x) => x !== 'nieuwe of gewijzigde uitleg')] };
  }
  const o = leesArtikel(slug, oud);
  const zelfde = (x: Artikel, y: Artikel) =>
    x.onderwerp === y.onderwerp && x.verborgen === y.verborgen && x.acties.join(',') === y.acties.join(',') && x.zieOok.join(',') === y.zieOok.join(',');
  const alleenTrefwoordenErbij = o.trefwoorden.every((t) => n.trefwoorden.includes(t));
  if (
    zelfde(o, n) &&
    alleenTrefwoordenErbij &&
    alleenSpelling(o.titel, n.titel) &&
    alleenSpelling(o.samenvatting, n.samenvatting) &&
    alleenSpelling(o.tekst, n.tekst)
  ) {
    const redenen: string[] = [];
    if (n.trefwoorden.length > o.trefwoorden.length) redenen.push(`zoekwoorden toegevoegd: ${n.trefwoorden.filter((t) => !o.trefwoorden.includes(t)).join(', ')}`);
    if (o.tekst !== n.tekst || o.titel !== n.titel || o.samenvatting !== n.samenvatting) redenen.push('alleen spelling');
    return { risico: 'groen', redenen: redenen.length ? redenen : ['geen inhoudelijke wijziging'] };
  }
  return inhoudRisico(n);
}

const VOLGORDE: Risico[] = ['groen', 'oranje', 'rood'];
/** Het hoogste risico van een reeks wijzigingen. */
export function hoogsteRisico(lijst: Risico[]): Risico {
  return lijst.reduce<Risico>((h, r) => (VOLGORDE.indexOf(r) > VOLGORDE.indexOf(h) ? r : h), 'groen');
}
