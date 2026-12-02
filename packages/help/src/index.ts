import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { maakZoeker, normaal as normaalZoek, type Zoeker } from './zoeken.ts';

export { alleenSpelling, hoogsteRisico, risicoVanWijziging, type Risico, type RisicoUitslag } from './risico.ts';
export { woorden as zoekwoorden } from './zoeken.ts';
export { maakZoeker, DREMPEL, ZEKER, type Zoekbaar, type ZoekTreffer, type ZoekUitslag, type Zoeker } from './zoeken.ts';

/**
 * Helpcentrum van Qbicle.
 *
 * De artikelen staan als Markdown in packages/help/artikelen, één bestand per onderwerp,
 * met een kopje (frontmatter) bovenaan. Zo kan iedereen ze lezen en verbeteren zonder code,
 * en gebruikt de AI-assistent precies dezelfde tekst als kennisbank (zie kennisbankArtikelen() en fragmenten()).
 *
 * Regels voor een artikel: gewone taal, korte zinnen, eerst het antwoord, dan de stappen.
 * Geen beloftes die het platform niet waarmaakt (zie docs/helpcentrum.md).
 */

export const ONDERWERPEN = {
  start: 'Aan de slag',
  bevindingen: 'Bevindingen en acties',
  mail: 'E-mail',
  koppelingen: 'Koppelingen',
  account: 'Account en meldingen',
  qbicle: 'Over Qbicle',
} as const;
export type Onderwerp = keyof typeof ONDERWERPEN;

export interface Artikel {
  slug: string;
  titel: string;
  /** Eén zin: het antwoord in het kort. */
  samenvatting: string;
  onderwerp: Onderwerp;
  trefwoorden: string[];
  volgorde: number;
  /** De tekst in Markdown (beperkte vorm, zie naarHtml). */
  tekst: string;
  /** Andere artikelen om hierna te lezen. */
  zieOok: string[];
  /** Actiesleutels uit het scoremodel (ACTIONS in @qbicle/score) waar dit artikel bij hoort. */
  acties: string[];
  /** Wel in de kennisbank van de assistent, niet in de lijst en zoekresultaten van het helpcentrum. */
  verborgen: boolean;
  /**
   * Waar de inhoud vandaan komt (helpagent, 2-12-2026): bestanden in de repository (docs/…, config/…)
   * of id's uit het bronnenregister (config/bronnen.json). Verplicht voor artikelen van de conceptagent.
   */
  bronnen: string[];
}

export interface Fragment {
  /** Unieke sleutel: slug#sectie. */
  id: string;
  slug: string;
  titel: string;
  sectie: string | null;
  tekst: string;
  url: string;
}

const here = dirname(fileURLToPath(import.meta.url));
const MAP = join(here, '..', 'artikelen');

/** Leest een artikelbestand. Gooit bij een fout, zodat een kapot artikel in de test opvalt. */
export function leesArtikel(slug: string, bron: string): Artikel {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(bron.replace(/\r\n/g, '\n'));
  if (!m) throw new Error(`Artikel ${slug}: kopje (--- ... ---) ontbreekt`);
  const kop: Record<string, string> = {};
  for (const regel of m[1]!.split('\n')) {
    const i = regel.indexOf(':');
    if (i > 0) kop[regel.slice(0, i).trim()] = regel.slice(i + 1).trim();
  }
  const onderwerp = kop.onderwerp as Onderwerp;
  if (!kop.titel || !kop.samenvatting) throw new Error(`Artikel ${slug}: titel of samenvatting ontbreekt`);
  if (!(onderwerp in ONDERWERPEN)) throw new Error(`Artikel ${slug}: onbekend onderwerp ${kop.onderwerp}`);
  const lijst = (v: string | undefined) => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  return {
    slug,
    titel: kop.titel,
    samenvatting: kop.samenvatting,
    onderwerp,
    trefwoorden: lijst(kop.trefwoorden),
    volgorde: Number(kop.volgorde ?? 100) || 100,
    tekst: m[2]!.trim(),
    zieOok: lijst(kop.zieook),
    acties: lijst(kop.acties).map((x) => x.toLowerCase()),
    verborgen: kop.verborgen === 'ja',
    bronnen: lijst(kop.bronnen),
  };
}

let cache: Artikel[] | undefined;

/** Alle artikelen, op onderwerp en volgorde. */
export function artikelen(): Artikel[] {
  if (!cache) {
    const onderwerpen = Object.keys(ONDERWERPEN);
    cache = readdirSync(MAP)
      .filter((f) => /^[a-z0-9-]+\.md$/.test(f))
      .map((f) => leesArtikel(f.slice(0, -3), readFileSync(join(MAP, f), 'utf8')))
      .sort((a, b) => onderwerpen.indexOf(a.onderwerp) - onderwerpen.indexOf(b.onderwerp) || a.volgorde - b.volgorde || a.titel.localeCompare(b.titel, 'nl'));
  }
  return cache;
}

/** Wat het helpcentrum laat zien (zonder verborgen artikelen). */
export function zichtbareArtikelen(): Artikel[] {
  return artikelen().filter((a) => !a.verborgen);
}

/** Eén artikel voor het helpcentrum. Verborgen artikelen geven undefined. */
export function artikel(slug: string): Artikel | undefined {
  return zichtbareArtikelen().find((a) => a.slug === slug);
}

// Zoeken -------------------------------------------------------------------------------

function normaal(s: string): string {
  return normaalZoek(s);
}

export interface Treffer {
  artikel: Artikel;
  /** 0 tot 1: hoe goed het artikel bij de vraag past. */
  score: number;
}

export interface HelpZoekUitslag {
  /** Alleen artikelen boven de drempel, beste eerst. */
  treffers: Treffer[];
  /** true als het beste artikel echt over de vraag gaat. false: zeg eerlijk dat er geen artikel over is. */
  zeker: boolean;
}

let zoeker: Zoeker<Artikel> | undefined;

/**
 * Zoeken in het helpcentrum (zie zoeken.ts): zeldzame woorden tellen zwaarder, woordgroepen en
 * kleine tikfouten worden herkend, en alleen artikelen boven een drempel komen terug.
 */
export function zoekHelp(vraag: string, max = 6): HelpZoekUitslag {
  zoeker ??= maakZoeker(zichtbareArtikelen());
  const r = zoeker.zoek(vraag, max);
  return { treffers: r.treffers.map((t) => ({ artikel: t.doc, score: t.relevantie })), zeker: r.zeker };
}

/** Alleen de treffers (oude vorm). */
export function zoek(vraag: string, max = 6): Treffer[] {
  return zoekHelp(vraag, max).treffers;
}

/** Wat we tonen als er geen artikel over een vraag is: de artikelen waar de meeste mensen mee beginnen. */
export const POPULAIR = ['score-uitleg', 'bevinding-oplossen', 'domein-bevestigen'] as const;

export function populaireArtikelen(): Artikel[] {
  return POPULAIR.map((s) => artikel(s)).filter((a): a is Artikel => Boolean(a));
}

// Kennisbank voor de AI-assistent --------------------------------------------------------

/** Vorm die @qbicle/assistent verwacht (maakKennisbank). */
export interface KennisbankArtikel {
  id: string;
  titel: string;
  acties: string[];
  trefwoorden: string[];
  tekst: string;
}

/**
 * Alle artikelen (ook verborgen) als kennisbank voor de assistent: één bron met het helpcentrum.
 * De tekst is platte tekst met de samenvatting erboven, zonder opmaaktekens of HTML.
 */
export function kennisbankArtikelen(): KennisbankArtikel[] {
  return artikelen().map((a) => ({
    id: a.slug,
    titel: a.titel,
    acties: a.acties,
    trefwoorden: a.trefwoorden.map((t) => t.toLowerCase()),
    tekst: `${a.samenvatting}\n\n${platteTekst(a.tekst.replace(/^#{2,3} /gm, ''))}`.trim(),
  }));
}

/** Artikelen bij een actie uit het scoremodel. */
export function voorActie(actionKey: string): KennisbankArtikel[] {
  const k = actionKey.toLowerCase();
  return kennisbankArtikelen().filter((a) => a.acties.includes(k));
}

/**
 * De artikelen in stukken per kopje (##), met een link terug naar het artikel.
 * Bedoeld voor de AI-assistent: hij zoekt hierin en verwijst naar de bron,
 * zodat zijn antwoord altijd te controleren is en gelijk loopt met het helpcentrum.
 */
export function fragmenten(): Fragment[] {
  const uit: Fragment[] = [];
  for (const a of artikelen()) {
    const delen = a.tekst.split(/^## /m);
    const intro = delen.shift()!.trim();
    uit.push({ id: `${a.slug}#intro`, slug: a.slug, titel: a.titel, sectie: null, tekst: `${a.samenvatting}\n\n${platteTekst(intro)}`.trim(), url: `/help/${a.slug}` });
    for (const d of delen) {
      const [kop, ...rest] = d.split('\n');
      const sectie = kop!.trim();
      uit.push({
        id: `${a.slug}#${ankerVan(sectie)}`,
        slug: a.slug,
        titel: a.titel,
        sectie,
        tekst: platteTekst(rest.join('\n')).trim(),
        url: `/help/${a.slug}#${ankerVan(sectie)}`,
      });
    }
  }
  return uit;
}

/** Markdown zonder opmaaktekens, voor zoeken en de AI-assistent. */
export function platteTekst(md: string): string {
  return md
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^> ?/gm, '')
    .replace(/\n{3,}/g, '\n\n');
}

export function ankerVan(kop: string): string {
  return normaal(kop).trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

// Weergave -----------------------------------------------------------------------------

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Opmaak binnen een regel: **vet**, `code` en [link](/pad). Alles wordt eerst ge-escaped. */
function inline(s: string): string {
  let out = esc(s);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, tekst: string, href: string) => {
    // Alleen eigen pagina's (beginnend met /) en https-links; nooit javascript: of data:.
    const h = href.replace(/&amp;/g, '&');
    if (h.startsWith('/') && !h.startsWith('//')) return `<a href="${esc(h)}">${tekst}</a>`;
    if (/^https:\/\/[a-z0-9.-]+(\/|$)/i.test(h)) return `<a href="${esc(h)}" rel="noopener noreferrer">${tekst}</a>`;
    return tekst;
  });
  return out;
}

/**
 * Zet de beperkte Markdown van een artikel om in HTML. Ondersteund: ## en ### kopjes,
 * alinea's, lijsten met - en 1., > tip-blok, en de inline-opmaak hierboven.
 * Ruwe HTML in een artikel wordt nooit doorgegeven (alles wordt ge-escaped).
 */
export function naarHtml(md: string): string {
  const regels = md.replace(/\r\n/g, '\n').split('\n');
  const uit: string[] = [];
  let alinea: string[] = [];
  let lijst: { soort: 'ul' | 'ol'; items: string[] } | null = null;
  let tip: string[] = [];
  const sluit = () => {
    if (alinea.length) uit.push(`<p>${inline(alinea.join(' '))}</p>`);
    alinea = [];
    if (lijst) uit.push(`<${lijst.soort}>${lijst.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${lijst.soort}>`);
    lijst = null;
    if (tip.length) uit.push(`<aside class="help-tip"><p>${inline(tip.join(' '))}</p></aside>`);
    tip = [];
  };
  for (const r of regels) {
    const t = r.trimEnd();
    let m: RegExpExecArray | null;
    if (!t.trim()) {
      sluit();
    } else if ((m = /^(#{2,3}) (.+)$/.exec(t))) {
      sluit();
      const n = m[1]!.length;
      uit.push(`<h${n} id="${ankerVan(m[2]!)}">${inline(m[2]!)}</h${n}>`);
    } else if ((m = /^> ?(.*)$/.exec(t))) {
      if (alinea.length || lijst) sluit();
      tip.push(m[1]!);
    } else if ((m = /^- (.+)$/.exec(t))) {
      if (alinea.length || tip.length || (lijst && lijst.soort !== 'ul')) sluit();
      lijst ??= { soort: 'ul', items: [] };
      lijst.items.push(m[1]!);
    } else if ((m = /^\d+\. (.+)$/.exec(t))) {
      if (alinea.length || tip.length || (lijst && lijst.soort !== 'ol')) sluit();
      lijst ??= { soort: 'ol', items: [] };
      lijst.items.push(m[1]!);
    } else if (lijst && /^ {2,}\S/.test(t)) {
      lijst.items[lijst.items.length - 1] += ` ${t.trim()}`;
    } else {
      if (lijst || tip.length) sluit();
      alinea.push(t.trim());
    }
  }
  sluit();
  return uit.join('\n');
}

/** De kopjes van een artikel, voor "Op deze pagina". */
export function kopjes(md: string): { anker: string; tekst: string }[] {
  return [...md.matchAll(/^## (.+)$/gm)].map((m) => ({ anker: ankerVan(m[1]!), tekst: m[1]!.trim() }));
}
