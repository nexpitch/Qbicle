import { parse } from 'parse5';
import type { DefaultTreeAdapterMap } from 'parse5';
import { verhoudingTekst, type ContrastResultaat } from './contrast.ts';

/**
 * Toegankelijkheidscheck van één pagina (eerste versie, 30-11-2026).
 *
 * Leest alleen de HTML die de website ons bij één gewoon bezoek stuurt. We proberen niets uit:
 * geen formulieren, geen klikken, geen extra pagina's. Daardoor zien we een deel van de punten
 * uit WCAG 2.1 niveau AA (de norm achter EN 301 549 en de Nederlandse toegankelijkheidsverklaring),
 * niet alles. Wat we niet kunnen meten, krijgt eerlijk de stand "niet gecontroleerd".
 *
 * Telt niet mee in de urgentiescore: die gaat over de kans op een hack of incident.
 * Toegankelijkheid is naleving en krijgt een eigen status bij de website.
 *
 * Dit is een technische waarneming, geen juridisch advies.
 */

export type A11yStand = 'ok' | 'aandacht' | 'niet';

export interface A11yPunt {
  key: string;
  /** Korte naam in gewone taal. */
  titel: string;
  stand: A11yStand;
  /** Eén zin: wat we zagen. */
  zin: string;
  /** Waarom het uitmaakt / wat de webbouwer moet doen. */
  uitleg: string;
  /** WCAG 2.1-succescriteria, bijvoorbeeld "1.1.1". */
  wcag: string[];
  /** Aantal gevonden problemen (bij aandacht). */
  aantal?: number;
  /** Hooguit vijf voorbeelden (bestandsnamen, veldnamen), nooit ingevulde gegevens. */
  voorbeelden?: string[];
  /**
   * Op welke pagina's dit punt gecontroleerd is, met per pagina de uitkomst (sinds 2-12-2026).
   * Ontbreekt bij oudere rapporten: dan geldt alles voor `pagina` (de voorpagina).
   */
  paginas?: A11yPaginaPlek[];
}

/** De uitkomst van één punt op één pagina. */
export interface A11yPaginaPlek {
  url: string;
  stand: A11yStand;
  aantal?: number;
  voorbeelden?: string[];
}

/** Een pagina die we probeerden te controleren. */
export interface GecontroleerdePagina {
  url: string;
  beoordeeld: boolean;
  /** Waarom niet beoordeeld (fout, doorverwijzing, pagina die pas in de browser wordt opgebouwd). */
  reden?: string;
  afgekapt?: boolean;
}

export interface Toegankelijkheidsverklaring {
  gevonden: boolean;
  /** Adres van de link, als we hem vonden. */
  url?: string;
  /** Status volgens het register van toegankelijkheidsverklaring.nl, als het logo die toont. */
  status?: 'A' | 'B' | 'C' | 'D' | 'E';
}

export interface ToegankelijkheidRapport {
  versie: 1;
  website: string;
  /** De pagina die we lazen (na doorverwijzingen). */
  pagina: string;
  /** Kon de pagina beoordeeld worden? Nee bij een lege pagina die pas in de browser wordt opgebouwd. */
  beoordeeld: boolean;
  /** Reden als beoordeeld = false. */
  reden?: string;
  /** De pagina was groter dan we lezen; tellingen kunnen onvolledig zijn. */
  afgekapt: boolean;
  punten: A11yPunt[];
  verklaring: Toegankelijkheidsverklaring;
  /** Contrastmeting in de browser, als die gedaan is (zie metContrast). Alleen op de voorpagina. */
  contrast?: ContrastResultaat;
  /**
   * Alle pagina's die we probeerden, voorpagina eerst (sinds 2-12-2026). Ontbreekt bij oudere
   * rapporten: dan is alleen `pagina` gecontroleerd.
   */
  paginas?: GecontroleerdePagina[];
}

type Node = DefaultTreeAdapterMap['node'];
type Element = DefaultTreeAdapterMap['element'];

const isEl = (n: Node): n is Element => 'tagName' in n;
const attr = (el: Element, name: string): string | undefined => el.attrs.find((a) => a.name === name)?.value;
const has = (el: Element, name: string) => el.attrs.some((a) => a.name === name);

function* walk(n: Node): Generator<Element> {
  const kids = 'childNodes' in n ? n.childNodes : [];
  for (const k of kids) {
    if (isEl(k)) {
      yield k;
      // <template> heeft zijn inhoud in content
      if (k.tagName === 'template' && 'content' in k) yield* walk((k as unknown as { content: Node }).content);
    }
    yield* walk(k);
  }
}

/** Zichtbare tekst onder een element (zonder script/style), met alt-teksten van afbeeldingen. */
function tekstVan(el: Node): string {
  if ('value' in el && (el as { nodeName: string }).nodeName === '#text') return (el as { value: string }).value;
  if (isEl(el)) {
    if (['script', 'style', 'noscript', 'template'].includes(el.tagName)) return '';
    if (verborgen(el)) return '';
    if (el.tagName === 'img') return attr(el, 'alt') ?? '';
    if (el.tagName === 'svg') {
      const t = el.childNodes.find((c) => isEl(c) && c.tagName === 'title');
      return (t ? tekstVan(t) : '') + ' ' + (attr(el, 'aria-label') ?? '');
    }
  }
  const kids = 'childNodes' in el ? el.childNodes : [];
  return kids.map(tekstVan).join(' ');
}

const schoon = (s: string) => s.replace(/\s+/g, ' ').trim();

function verborgen(el: Element): boolean {
  if (has(el, 'hidden') || attr(el, 'aria-hidden') === 'true') return true;
  const style = (attr(el, 'style') ?? '').replace(/\s/g, '').toLowerCase();
  return style.includes('display:none') || style.includes('visibility:hidden');
}

function binnenVerborgen(el: Element): boolean {
  for (let p: Node | null = el; p && isEl(p); p = (p as Element).parentNode as Node | null) {
    if (verborgen(p)) return true;
  }
  return false;
}

/** Toegankelijke naam via aria-label of aria-labelledby (verwijzing naar een id met tekst). */
function ariaNaam(el: Element, ids: Map<string, Element>): string {
  const label = schoon(attr(el, 'aria-label') ?? '');
  if (label) return label;
  const by = attr(el, 'aria-labelledby');
  if (by) {
    const t = schoon(by.split(/\s+/).map((id) => (ids.get(id) ? tekstVan(ids.get(id)!) : '')).join(' '));
    if (t) return t;
  }
  return '';
}

/** Voorbeeld: alleen de bestandsnaam van een afbeelding, zonder querystring. */
function bestandsnaam(src: string | undefined): string {
  if (!src) return '(zonder adres)';
  if (src.startsWith('data:')) return '(ingebouwde afbeelding)';
  const pad = src.split(/[?#]/)[0]!;
  const naam = pad.split('/').filter(Boolean).pop() ?? pad;
  return naam.length > 60 ? `${naam.slice(0, 57)}...` : naam;
}

const vijf = (xs: string[]) => [...new Set(xs)].slice(0, 5);

const VERKLARING_TEKST = /toegankelijkheid|toegankelijkheidsverklaring|accessibility|barrierefreiheit|accessibilit[ée]/i;
const VERKLARING_HREF = /toegankelijk|accessib|barrierefrei|digitoegankelijk/i;

/**
 * Beoordeelt één HTML-pagina. Puur: geen netwerk. `afgekapt` geeft aan dat de body groter
 * was dan we lezen.
 */
export function beoordeelToegankelijkheid(html: string, opts: { website: string; pagina: string; afgekapt?: boolean }): ToegankelijkheidRapport {
  const doc = parse(html);
  const alle = [...walk(doc)];
  const ids = new Map<string, Element>();
  for (const el of alle) {
    const id = attr(el, 'id');
    if (id && !ids.has(id)) ids.set(id, el);
  }
  const htmlEl = alle.find((e) => e.tagName === 'html');
  const body = alle.find((e) => e.tagName === 'body');
  const afgekapt = !!opts.afgekapt;
  const basis = { versie: 1 as const, website: opts.website, pagina: opts.pagina, afgekapt };

  const verklaring = zoekVerklaring(alle, opts.pagina);

  // Een pagina die pas in de browser wordt opgebouwd (React, Vue ...), stuurt bijna niets mee.
  const bodyTekst = body ? schoon(tekstVan(body)) : '';
  const zichtbaar = alle.filter((e) => ['img', 'a', 'h1', 'h2', 'h3', 'p', 'input', 'button', 'li'].includes(e.tagName)).length;
  if (bodyTekst.length < 80 && zichtbaar < 5) {
    return {
      ...basis,
      beoordeeld: false,
      reden:
        'De pagina wordt pas in de browser opgebouwd. Wat bezoekers zien, staat niet in wat de website ons stuurt, dus dit konden we nog niet controleren.',
      punten: [],
      verklaring,
    };
  }

  const punten: A11yPunt[] = [];

  // 1. Taal van de pagina (3.1.1)
  const lang = schoon(attr(htmlEl ?? ({ attrs: [] } as unknown as Element), 'lang') ?? '');
  const langOk = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(lang);
  punten.push({
    key: 'taal',
    titel: 'Taal van de pagina',
    stand: langOk ? 'ok' : 'aandacht',
    zin: langOk ? `De pagina geeft de taal aan (${lang}).` : lang ? `De taal staat er verkeerd in ("${lang.slice(0, 20)}").` : 'De pagina geeft niet aan in welke taal hij is.',
    uitleg: 'Voorleessoftware kiest daarmee de juiste uitspraak. Zonder taal leest hij Nederlandse tekst soms met een Engelse stem voor.',
    wcag: ['3.1.1'],
  });

  // 2. Paginatitel (2.4.2)
  const titleEl = alle.find((e) => e.tagName === 'title' && !binnenSvg(e));
  const titel = titleEl ? schoon(tekstVan(titleEl)) : '';
  punten.push({
    key: 'titel',
    titel: 'Paginatitel',
    stand: titel ? 'ok' : 'aandacht',
    zin: titel ? 'De pagina heeft een titel.' : 'De pagina heeft geen titel.',
    uitleg: 'De titel is het eerste wat voorleessoftware noemt en wat je in een tabblad ziet.',
    wcag: ['2.4.2'],
  });

  // 3. Afbeeldingen zonder alt-tekst (1.1.1). alt="" is goed: dan is het versiering.
  const imgs = alle.filter((e) => e.tagName === 'img' && !binnenVerborgen(e));
  const zonderAlt = imgs.filter((e) => !has(e, 'alt') && !ariaNaam(e, ids) && !has(e, 'title') && !['presentation', 'none'].includes(attr(e, 'role') ?? ''));
  const imgKnoppen = alle.filter((e) => e.tagName === 'input' && (attr(e, 'type') ?? '').toLowerCase() === 'image' && !schoon(attr(e, 'alt') ?? '') && !ariaNaam(e, ids));
  const fotoFout = [...zonderAlt, ...imgKnoppen];
  punten.push({
    key: 'afbeeldingen',
    titel: 'Beschrijving bij afbeeldingen',
    stand: imgs.length === 0 && imgKnoppen.length === 0 ? 'ok' : fotoFout.length ? 'aandacht' : 'ok',
    zin:
      imgs.length === 0
        ? 'Op deze pagina staan geen afbeeldingen in de HTML.'
        : fotoFout.length
          ? `${fotoFout.length} van de ${imgs.length + imgKnoppen.length} afbeeldingen ${fotoFout.length === 1 ? 'heeft' : 'hebben'} geen beschrijving (alt-tekst).`
          : `Alle ${imgs.length} afbeeldingen hebben een beschrijving of zijn als versiering gemarkeerd.`,
    uitleg: 'Blinde en slechtziende bezoekers horen anders niet wat er op de afbeelding staat. Versiering krijgt een lege beschrijving (alt="").',
    wcag: ['1.1.1'],
    ...(fotoFout.length ? { aantal: fotoFout.length, voorbeelden: vijf(fotoFout.map((e) => bestandsnaam(attr(e, 'src') ?? attr(e, 'data-src')))) } : {}),
  });

  // 4. Kopstructuur (1.3.1, 2.4.6)
  const koppen = alle
    .filter((e) => /^h[1-6]$/.test(e.tagName) && !binnenVerborgen(e))
    .map((e) => ({ niveau: Number(e.tagName[1]), tekst: schoon(tekstVan(e)) }));
  const kopNaam = (k: { niveau: number; tekst: string }) => `h${k.niveau}${k.tekst ? ` "${kort(k.tekst, 40)}"` : ' (leeg)'}`;
  const h1 = koppen.filter((k) => k.niveau === 1).length;
  const sprongen: string[] = [];
  for (let i = 1; i < koppen.length; i++) {
    const vorige = koppen[i - 1]!.niveau;
    const nu = koppen[i]!.niveau;
    if (nu > vorige + 1) sprongen.push(`${kopNaam(koppen[i - 1]!)} → ${kopNaam(koppen[i]!)}`);
  }
  const legeKoppen = koppen.filter((k) => !k.tekst).length;
  const kopProblemen = [
    koppen.length === 0 ? 'geen koppen' : '',
    koppen.length > 0 && h1 === 0 ? 'geen hoofdkop (h1)' : '',
    sprongen.length ? `${sprongen.length} ${sprongen.length === 1 ? 'keer een niveau overgeslagen' : 'keer niveaus overgeslagen'}` : '',
    legeKoppen ? `${legeKoppen} lege ${legeKoppen === 1 ? 'kop' : 'koppen'}` : '',
  ].filter(Boolean);
  punten.push({
    key: 'koppen',
    titel: 'Kopjes en structuur',
    stand: kopProblemen.length ? 'aandacht' : 'ok',
    zin: kopProblemen.length ? `De kopjes kloppen niet helemaal: ${kopProblemen.join(', ')}.` : `De pagina heeft een hoofdkop en ${koppen.length} kopjes in een logische volgorde.`,
    uitleg: 'Wie niet kan zien, springt met kopjes door de pagina. Dat werkt alleen als er één hoofdkop is en de niveaus (h1, h2, h3) op volgorde staan.',
    wcag: ['1.3.1', '2.4.6'],
    ...(kopProblemen.length ? { aantal: kopProblemen.length, voorbeelden: vijf(sprongen) } : {}),
  });

  // 5. Formuliervelden zonder label (1.3.1, 3.3.2, 4.1.2)
  const labelFor = new Set(alle.filter((e) => e.tagName === 'label').map((e) => attr(e, 'for')).filter((x): x is string => !!x));
  const velden = alle.filter((e) => {
    if (!['input', 'select', 'textarea'].includes(e.tagName) || binnenVerborgen(e)) return false;
    const type = (attr(e, 'type') ?? 'text').toLowerCase();
    return !(e.tagName === 'input' && ['hidden', 'submit', 'button', 'reset', 'image'].includes(type));
  });
  const zonderLabel = velden.filter((e) => {
    const id = attr(e, 'id');
    if (id && labelFor.has(id)) return false;
    if (ariaNaam(e, ids) || schoon(attr(e, 'title') ?? '')) return false;
    for (let p = e.parentNode as Node | null; p && isEl(p); p = (p as Element).parentNode as Node | null) if ((p as Element).tagName === 'label') return false;
    return true;
  });
  punten.push({
    key: 'formulieren',
    titel: 'Namen bij formuliervelden',
    stand: velden.length && zonderLabel.length ? 'aandacht' : 'ok',
    zin:
      velden.length === 0
        ? 'Op deze pagina staan geen formuliervelden.'
        : zonderLabel.length
          ? `${zonderLabel.length} van de ${velden.length} formuliervelden ${zonderLabel.length === 1 ? 'heeft' : 'hebben'} geen naam (label).`
          : `Alle ${velden.length} formuliervelden hebben een naam.`,
    uitleg: 'Voorleessoftware zegt anders alleen "invoerveld". Een voorbeeldtekst in het veld (placeholder) verdwijnt bij typen en telt niet als naam.',
    wcag: ['1.3.1', '3.3.2', '4.1.2'],
    ...(zonderLabel.length
      ? { aantal: zonderLabel.length, voorbeelden: vijf(zonderLabel.map((e) => veldVoorbeeld(e, alle))) }
      : {}),
  });

  // 6. Links en knoppen zonder tekst (2.4.4, 4.1.2)
  const klikbaar = alle.filter((e) => ((e.tagName === 'a' && has(e, 'href')) || e.tagName === 'button') && !binnenVerborgen(e));
  const naamloos = klikbaar.filter((e) => !schoon(tekstVan(e)) && !ariaNaam(e, ids) && !schoon(attr(e, 'title') ?? ''));
  punten.push({
    key: 'links',
    titel: 'Tekst bij links en knoppen',
    stand: naamloos.length ? 'aandacht' : 'ok',
    zin: naamloos.length
      ? `${naamloos.length} ${naamloos.length === 1 ? 'link of knop heeft' : 'links en knoppen hebben'} geen tekst, bijvoorbeeld een icoon zonder uitleg.`
      : `Alle ${klikbaar.length} links en knoppen hebben een tekst.`,
    uitleg: 'Een knop met alleen een icoon (zoals een vergrootglas of het logo van LinkedIn) heeft een verborgen tekst nodig, anders weet een blinde bezoeker niet wat hij doet.',
    wcag: ['2.4.4', '4.1.2'],
    ...(naamloos.length ? { aantal: naamloos.length, voorbeelden: vijf(naamloos.map((e) => klikVoorbeeld(e))) } : {}),
  });

  // 7. Inzoomen niet geblokkeerd (1.4.4)
  const viewport = alle.find((e) => e.tagName === 'meta' && (attr(e, 'name') ?? '').toLowerCase() === 'viewport');
  const vp = (attr(viewport ?? ({ attrs: [] } as unknown as Element), 'content') ?? '').toLowerCase().replace(/\s/g, '');
  const maxScale = Number(vp.match(/maximum-scale=([\d.]+)/)?.[1] ?? 'NaN');
  const zoomDicht = /user-scalable=(no|0)/.test(vp) || (!Number.isNaN(maxScale) && maxScale < 2);
  punten.push({
    key: 'zoomen',
    titel: 'Inzoomen op telefoon',
    stand: zoomDicht ? 'aandacht' : 'ok',
    zin: zoomDicht ? 'De pagina blokkeert inzoomen op telefoons.' : 'Bezoekers kunnen op hun telefoon inzoomen.',
    uitleg: 'Slechtziende bezoekers vergroten de tekst met twee vingers. De instelling user-scalable=no of maximum-scale=1 houdt dat tegen.',
    wcag: ['1.4.4'],
  });

  // 8. Ingebouwde onderdelen (iframes) zonder titel (4.1.2)
  const iframes = alle.filter((e) => e.tagName === 'iframe' && !binnenVerborgen(e) && attr(e, 'aria-hidden') !== 'true');
  const iframeZonder = iframes.filter((e) => !schoon(attr(e, 'title') ?? '') && !ariaNaam(e, ids));
  if (iframes.length) {
    punten.push({
      key: 'iframes',
      titel: 'Ingebouwde onderdelen (video, kaart)',
      stand: iframeZonder.length ? 'aandacht' : 'ok',
      zin: iframeZonder.length
        ? `${iframeZonder.length} ingebouwde ${iframeZonder.length === 1 ? 'onderdeel heeft' : 'onderdelen hebben'} geen titel.`
        : `Alle ${iframes.length} ingebouwde onderdelen hebben een titel.`,
      uitleg: 'Een ingebouwde video of kaart heeft een titel nodig, zodat voorleessoftware zegt wat het is.',
      wcag: ['4.1.2'],
      ...(iframeZonder.length ? { aantal: iframeZonder.length, voorbeelden: vijf(iframeZonder.map((e) => hostVan(attr(e, 'src')))) } : {}),
    });
  }

  // 9. Contrast (1.4.3): vraagt de echte kleuren na het laden (stylesheets, afbeeldingen). Niet uit HTML te meten.
  punten.push({
    key: 'contrast',
    titel: 'Contrast van tekst',
    stand: 'niet',
    zin: CONTRAST_NIET.uit,
    uitleg: CONTRAST_UITLEG,
    wcag: ['1.4.3'],
  });

  // 10. Toegankelijkheidsverklaring
  punten.push({
    key: 'verklaring',
    titel: 'Toegankelijkheidsverklaring',
    stand: verklaring.gevonden ? 'ok' : afgekapt ? 'niet' : 'aandacht',
    zin: verklaring.gevonden
      ? `We vonden een link naar een toegankelijkheidsverklaring${verklaring.status ? ` (status ${verklaring.status} in het landelijke register)` : ''}.`
      : afgekapt
        ? 'Niet gecontroleerd: de pagina is groter dan we lezen, dus een link onderaan kunnen we gemist hebben.'
        : 'Op deze pagina vonden we geen link naar een toegankelijkheidsverklaring.',
    uitleg:
      'In een toegankelijkheidsverklaring staat hoe toegankelijk je website is en waar bezoekers een probleem melden. Verplicht voor overheden, en sinds 28 juni 2025 voor veel webwinkels en andere online diensten (Europese toegankelijkheidswet), met een uitzondering voor de kleinste bedrijven. Of het voor jou geldt, kunnen wij niet beoordelen.',
    wcag: [],
  });

  return { ...basis, beoordeeld: true, punten, verklaring };
}

const kort = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 3)}...` : t);

/** Voorbeeld van een formulierveld: naam of voorbeeldtekst, en bij welk kopje of formulier het staat. Nooit ingevulde waarden. */
function veldVoorbeeld(e: Element, alle: Element[]): string {
  const type = (attr(e, 'type') ?? '').toLowerCase();
  const wat = schoon(attr(e, 'name') ?? '') || (attr(e, 'placeholder') ? `"${schoon(attr(e, 'placeholder')!)}"` : '') || type || e.tagName;
  let waar = '';
  for (let p = e.parentNode as Node | null; p && isEl(p); p = (p as Element).parentNode as Node | null) {
    const el = p as Element;
    if (el.tagName === 'form') {
      waar = schoon(attr(el, 'aria-label') ?? '') || schoon(attr(el, 'name') ?? '') || schoon(attr(el, 'id') ?? '');
      break;
    }
  }
  if (!waar) {
    const i = alle.indexOf(e);
    for (let j = i - 1; j >= 0; j--) {
      if (/^h[1-6]$/.test(alle[j]!.tagName)) {
        waar = schoon(tekstVan(alle[j]!));
        if (waar) waar = `bij kopje "${kort(waar, 30)}"`;
        break;
      }
    }
  } else waar = `formulier "${kort(waar, 30)}"`;
  return kort(`${wat}${waar ? ` (${waar})` : ''}`, 80);
}

/** Voorbeeld van een link of knop zonder tekst: het adres, of bij een knop het icoon (class). */
function klikVoorbeeld(e: Element): string {
  if (e.tagName === 'a') return kort(schoon(attr(e, 'href') ?? ''), 60);
  const icoon = [e, ...walk(e)].map((x) => schoon(attr(x, 'class') ?? '')).find(Boolean);
  return icoon ? `knop met icoon ${kort(icoon.split(' ')[0]!, 40)}` : 'knop';
}

function binnenSvg(el: Element): boolean {
  for (let p = el.parentNode as Node | null; p && isEl(p); p = (p as Element).parentNode as Node | null) if ((p as Element).tagName === 'svg') return true;
  return false;
}

function hostVan(src: string | undefined): string {
  if (!src) return '(zonder adres)';
  try {
    return new URL(src, 'https://x.invalid/').hostname.replace(/^x\.invalid$/, '(eigen website)');
  } catch {
    return '(onbekend adres)';
  }
}

const STATUS_TEKST: [RegExp, Toegankelijkheidsverklaring['status']][] = [
  [/voldoet volledig|status a\b|\/a\.(svg|png)/i, 'A'],
  [/voldoet gedeeltelijk|status b\b|\/b\.(svg|png)/i, 'B'],
  [/eerste maatregelen|status c\b|\/c\.(svg|png)/i, 'C'],
  [/voldoet niet|status d\b|\/d\.(svg|png)/i, 'D'],
  [/geen verklaring|status e\b|\/e\.(svg|png)/i, 'E'],
];

function zoekVerklaring(alle: Element[], pagina: string): Toegankelijkheidsverklaring {
  for (const a of alle) {
    if (a.tagName !== 'a') continue;
    const href = attr(a, 'href') ?? '';
    if (!href || href.startsWith('#') || /^(mailto|tel|javascript):/i.test(href)) continue;
    const tekst = schoon(tekstVan(a) + ' ' + (attr(a, 'title') ?? '') + ' ' + (attr(a, 'aria-label') ?? ''));
    const register = /toegankelijkheidsverklaring\.nl\/register/i.test(href);
    if (!register && !VERKLARING_TEKST.test(tekst) && !VERKLARING_HREF.test(href)) continue;
    let url = href;
    try {
      url = new URL(href, pagina).toString();
    } catch {
      /* laat zoals het is */
    }
    const imgs = [...walk(a)].filter((e) => e.tagName === 'img').map((e) => `${attr(e, 'alt') ?? ''} ${attr(e, 'src') ?? ''}`).join(' ');
    const status = register ? STATUS_TEKST.find(([re]) => re.test(`${tekst} ${imgs}`))?.[1] : undefined;
    return { gevonden: true, url, ...(status ? { status } : {}) };
  }
  return { gevonden: false };
}

/** Samenvatting voor de tab en de status: aantal punten met aandacht, gecontroleerd en niet gecontroleerd. */
export function toegankelijkheidTelling(r: Pick<ToegankelijkheidRapport, 'beoordeeld' | 'punten'>): { aandacht: number; ok: number; niet: number } {
  if (!r.beoordeeld) return { aandacht: 0, ok: 0, niet: 0 };
  return {
    aandacht: r.punten.filter((p) => p.stand === 'aandacht').length,
    ok: r.punten.filter((p) => p.stand === 'ok').length,
    niet: r.punten.filter((p) => p.stand === 'niet').length,
  };
}

const CONTRAST_UITLEG =
  'Lichtgrijze tekst op een witte achtergrond is voor veel mensen slecht leesbaar, zeker op een telefoon in de zon. De norm is een verschil van minstens 4,5 staat tot 1, en 3 staat tot 1 voor grote tekst. Tekst op een foto, video of kleurverloop meten we niet: daar wisselt de achtergrond per plek.';

/** Teksten als het contrast niet gemeten is. */
export const CONTRAST_NIET = {
  uit: 'Niet gecontroleerd. Daarvoor moet de pagina in een browser geladen worden; dat staat bij deze scan uit.',
  mislukt: 'Niet gecontroleerd. De pagina laadde niet goed in onze browser, dus de kleuren konden we niet meten.',
  leeg: 'Niet gecontroleerd. We vonden geen tekst waarvan we de achtergrond konden vaststellen (bijvoorbeeld alles op foto\'s).',
} as const;

/**
 * Zet de uitkomst van de contrastmeting in het rapport (vervangt het punt "contrast").
 * Zonder meting (null) blijft het eerlijk "niet gecontroleerd", met de reden.
 */
export function metContrast(r: ToegankelijkheidRapport, meting: ContrastResultaat | null, reden: keyof typeof CONTRAST_NIET = 'mislukt'): ToegankelijkheidRapport {
  if (!r.beoordeeld) return r;
  let punt: A11yPunt;
  const onbekend = meting?.onbekend ? ` ${meting.onbekend} ${meting.onbekend === 1 ? 'tekst staat' : 'teksten staan'} op een foto of kleurverloop; die meten we niet.` : '';
  if (!meting) {
    punt = { key: 'contrast', titel: 'Contrast van tekst', stand: 'niet', zin: CONTRAST_NIET[reden], uitleg: CONTRAST_UITLEG, wcag: ['1.4.3'] };
  } else if (meting.gemeten === 0) {
    punt = { key: 'contrast', titel: 'Contrast van tekst', stand: 'niet', zin: CONTRAST_NIET.leeg, uitleg: CONTRAST_UITLEG, wcag: ['1.4.3'] };
  } else {
    const fout = meting.fouten.reduce((s, f) => s + f.aantal, 0);
    const slechtste = [...meting.fouten].sort((a, b) => a.verhouding - b.verhouding)[0];
    punt = {
      key: 'contrast',
      titel: 'Contrast van tekst',
      stand: fout ? 'aandacht' : 'ok',
      zin: fout
        ? `${fout} van de ${meting.gemeten} teksten ${fout === 1 ? 'is' : 'zijn'} slecht leesbaar door te weinig contrast (laagste ${verhoudingTekst(slechtste!.verhouding)}, nodig ${verhoudingTekst(slechtste!.nodig)}).${onbekend}`
        : `Alle ${meting.gemeten} teksten die we konden meten hebben genoeg contrast.${onbekend}`,
      uitleg: CONTRAST_UITLEG,
      wcag: ['1.4.3'],
      ...(fout ? { aantal: fout, voorbeelden: meting.fouten.slice(0, 5).map((f) => `${f.voorgrond} op ${f.achtergrond} → ${f.voorstel}`) } : {}),
    };
  }
  // Contrast meten we alleen op de voorpagina (de browsermeting is duur); dat staat er eerlijk bij.
  punt.paginas = [{ url: r.pagina, stand: punt.stand, ...(punt.aantal ? { aantal: punt.aantal } : {}), ...(punt.voorbeelden ? { voorbeelden: punt.voorbeelden } : {}) }];
  return { ...r, punten: r.punten.map((p) => (p.key === 'contrast' ? punt : p)), ...(meting ? { contrast: meting } : {}) };
}

// ---------------------------------------------------------------------------------------------
// Meer pagina's dan de voorpagina (2-12-2026)
// ---------------------------------------------------------------------------------------------

/** Standaard aantal extra pagina's naast de voorpagina. QBICLE_TOEGANKELIJKHEID_PAGINAS=0 zet het uit. */
export const A11Y_EXTRA_PAGINAS = 5;
/** Plafond, zodat een scan snel blijft en de website niet merkt dat we er waren. */
export const A11Y_MAX_EXTRA_PAGINAS = 9;

export function a11yExtraPaginas(env: Record<string, string | undefined> = process.env): number {
  const v = env.QBICLE_TOEGANKELIJKHEID_PAGINAS;
  if (v === undefined || v.trim() === '') return A11Y_EXTRA_PAGINAS;
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(A11Y_MAX_EXTRA_PAGINAS, n)) : A11Y_EXTRA_PAGINAS;
}

/** Pagina's waar bezoekers iets moeten doen of vinden, belangrijkste eerst. */
const BELANGRIJK: [RegExp, number][] = [
  [/contact/i, 10],
  [/offerte|aanvra|aanmeld|inschrijv/i, 9],
  [/afspraak|reserv|boek(en|ing)|bestel/i, 8],
  [/inlog|login|log-in|account|mijn-|portaal/i, 8],
  [/winkelwagen|cart|checkout|afrekenen|winkel|shop/i, 7],
  [/dienst|product|aanbod|prijs|prijzen|tarie|oplossing/i, 5],
  [/over-ons|over_ons|overons|about|wie-zijn|team/i, 5],
  [/vacature|werken-bij|nieuws|blog/i, 3],
  [/toegankelijk|privacy|cookie|voorwaarden/i, 2],
];
const NIET_VOLGEN = /\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|pptx?|mp4|mp3|xml|json|txt|ics|vcf)$/i;
const NIET_VOLGEN_PAD = /\/(wp-admin|wp-json|feed|xmlrpc|cdn-cgi|uitloggen|logout|log-out|wp-login\.php\?action=logout)(\/|$)/i;

/**
 * Kiest uit de links op de voorpagina de belangrijkste pagina's van dezelfde website: contact,
 * offerte, inloggen, webwinkel enzovoort, daarna de rest van het menu. Puur: geen netwerk.
 * Alleen gewone pagina's op dezelfde host, zonder zoekopdracht (?...), geen bestanden en niets
 * dat iets doet (uitloggen, in winkelwagen).
 */
export function kiesPaginas(html: string, pagina: string, max = A11Y_EXTRA_PAGINAS): string[] {
  if (max <= 0) return [];
  let basis: URL;
  try {
    basis = new URL(pagina);
  } catch {
    return [];
  }
  const doc = parse(html);
  const alle = [...walk(doc)];
  const kandidaten = new Map<string, { score: number; volgorde: number }>();
  const eigen = (u: URL) => u.pathname.replace(/\/+$/, '') || '/';
  alle.forEach((a, volgorde) => {
    if (a.tagName !== 'a') return;
    const href = attr(a, 'href');
    if (!href || href.startsWith('#') || /^(mailto|tel|javascript|data):/i.test(href)) return;
    let u: URL;
    try {
      u = new URL(href, basis);
    } catch {
      return;
    }
    if (!/^https?:$/.test(u.protocol) || u.hostname.toLowerCase() !== basis.hostname.toLowerCase()) return;
    if (u.search || NIET_VOLGEN.test(u.pathname) || NIET_VOLGEN_PAD.test(u.pathname + u.search)) return;
    if (eigen(u) === eigen(basis)) return;
    u.hash = '';
    const sleutel = `${u.origin}${u.pathname}`;
    const tekst = schoon(tekstVan(a) + ' ' + (attr(a, 'aria-label') ?? ''));
    let score = 1;
    for (const [re, s] of BELANGRIJK) if (re.test(u.pathname) || re.test(tekst)) score = Math.max(score, s);
    // Links in menu of kop/voet wegen iets zwaarder dan links in lopende tekst.
    for (let p = a.parentNode as Node | null; p && isEl(p); p = (p as Element).parentNode as Node | null) {
      if (['nav', 'header'].includes((p as Element).tagName)) {
        score += 0.5;
        break;
      }
    }
    const nu = kandidaten.get(sleutel);
    if (!nu || nu.score < score) kandidaten.set(sleutel, { score, volgorde: nu?.volgorde ?? volgorde });
  });
  return [...kandidaten.entries()]
    .sort((a, b) => b[1].score - a[1].score || a[1].volgorde - b[1].volgorde)
    .slice(0, max)
    .map(([u]) => u);
}

/** Zin per punt als het over meer pagina's gaat. */
function samenZin(key: string, titel: string, fout: A11yPaginaPlek[], paginasTotaal: number): string {
  const op = `op ${fout.length} van de ${paginasTotaal} pagina's`;
  const n = fout.reduce((s, f) => s + (f.aantal ?? 0), 0);
  switch (key) {
    case 'afbeeldingen':
      return `${n} ${n === 1 ? 'afbeelding heeft' : 'afbeeldingen hebben'} geen beschrijving (alt-tekst), ${op}.`;
    case 'formulieren':
      return `${n} ${n === 1 ? 'formulierveld heeft' : 'formuliervelden hebben'} geen naam (label), ${op}.`;
    case 'links':
      return `${n} ${n === 1 ? 'link of knop heeft' : 'links en knoppen hebben'} geen tekst, ${op}.`;
    case 'iframes':
      return `${n} ingebouwde ${n === 1 ? 'onderdeel heeft' : 'onderdelen hebben'} geen titel, ${op}.`;
    case 'koppen':
      return `De kopjes kloppen niet helemaal ${op}.`;
    case 'taal':
      return `De taal van de pagina ontbreekt of staat er verkeerd in, ${op}.`;
    case 'titel':
      return `De paginatitel ontbreekt ${op}.`;
    case 'zoomen':
      return `Inzoomen op telefoons is geblokkeerd ${op}.`;
    default:
      return `${titel}: verbeteren ${op}.`;
  }
}

/**
 * Voegt de rapporten van de voorpagina en de extra pagina's samen tot één rapport. De voorpagina
 * blijft `pagina`; elk punt krijgt in `paginas` per pagina de uitkomst. Een punt is "verbeteren"
 * als het op één pagina verbeterd moet worden, "in orde" alleen als het op alle beoordeelde
 * pagina's in orde is. Niet beoordeelde pagina's tellen niet als in orde: die staan apart in
 * `paginas` van het rapport met de reden.
 */
export function combineerPaginas(voorpagina: ToegankelijkheidRapport, extra: (ToegankelijkheidRapport | GecontroleerdePagina)[]): ToegankelijkheidRapport {
  const isRapport = (x: ToegankelijkheidRapport | GecontroleerdePagina): x is ToegankelijkheidRapport => 'punten' in x;
  const lijst: GecontroleerdePagina[] = [voorpagina, ...extra].map((x) => ({
    url: isRapport(x) ? x.pagina : x.url,
    beoordeeld: x.beoordeeld,
    ...(x.reden ? { reden: x.reden } : {}),
    ...(x.afgekapt ? { afgekapt: true } : {}),
  })) as GecontroleerdePagina[];
  if (!voorpagina.beoordeeld) return { ...voorpagina, paginas: lijst };
  const beoordeeld = [voorpagina, ...extra.filter(isRapport).filter((r) => r.beoordeeld)];
  const verklaring = beoordeeld.map((r) => r.verklaring).find((v) => v.gevonden) ?? voorpagina.verklaring;
  const keys: string[] = [];
  for (const r of beoordeeld) for (const p of r.punten) if (!keys.includes(p.key)) keys.push(p.key);
  const punten = keys.map((key): A11yPunt => {
    const per = beoordeeld.flatMap((r) => {
      const p = r.punten.find((x) => x.key === key);
      return p ? [{ r, p }] : [];
    });
    const basis = per[0]!.p;
    const plekken: A11yPaginaPlek[] = per.map(({ r, p }) => ({
      url: r.pagina,
      stand: p.stand,
      ...(p.aantal ? { aantal: p.aantal } : {}),
      ...(p.voorbeelden?.length ? { voorbeelden: p.voorbeelden } : {}),
    }));
    if (key === 'verklaring') {
      // Sitebreed: één link naar de verklaring op één van de pagina's is genoeg.
      const metLink = per.find(({ r }) => r.verklaring.gevonden);
      if (metLink) return { ...metLink.p, paginas: plekken };
      const zin = basis.stand === 'aandacht' && per.length > 1 ? `Op de ${per.length} pagina's die we lazen, vonden we geen link naar een toegankelijkheidsverklaring.` : basis.zin;
      return { ...basis, zin, paginas: plekken };
    }
    if (per.length === 1) return { ...basis, paginas: plekken };
    const fout = plekken.filter((x) => x.stand === 'aandacht');
    const ok = plekken.filter((x) => x.stand === 'ok');
    const stand: A11yStand = fout.length ? 'aandacht' : ok.length ? 'ok' : 'niet';
    const aantal = fout.reduce((s, f) => s + (f.aantal ?? 0), 0);
    const zin =
      stand === 'aandacht'
        ? key === 'koppen' && fout.length === 1
          ? `${per.find(({ r }) => r.pagina === fout[0]!.url)!.p.zin} Dat is op 1 van de ${beoordeeld.length} pagina's.`
          : samenZin(key, basis.titel, fout, beoordeeld.length)
        : stand === 'ok'
          ? `In orde op ${ok.length === plekken.length ? `alle ${plekken.length}` : `${ok.length} van de ${plekken.length}`} gecontroleerde pagina's.`
          : basis.zin;
    const vb = vijf(fout.flatMap((f) => f.voorbeelden ?? []));
    return {
      key,
      titel: basis.titel,
      stand,
      zin,
      uitleg: basis.uitleg,
      wcag: basis.wcag,
      ...(stand === 'aandacht' && aantal ? { aantal } : {}),
      ...(stand === 'aandacht' && vb.length ? { voorbeelden: vb } : {}),
      paginas: plekken,
    };
  });
  return {
    ...voorpagina,
    afgekapt: beoordeeld.some((r) => r.afgekapt),
    punten,
    verklaring,
    paginas: lijst,
  };
}

/** De gecontroleerde pagina's van een rapport, ook voor oudere rapporten (alleen de voorpagina). */
export function a11yPaginas(r: Pick<ToegankelijkheidRapport, 'pagina' | 'beoordeeld' | 'reden' | 'afgekapt' | 'paginas'>): GecontroleerdePagina[] {
  return r.paginas?.length ? r.paginas : [{ url: r.pagina, beoordeeld: r.beoordeeld, ...(r.reden ? { reden: r.reden } : {}), ...(r.afgekapt ? { afgekapt: true } : {}) }];
}

/** Per punt: de pagina's waarop het gecontroleerd is (oudere rapporten: de voorpagina). */
export function a11yPlekken(r: Pick<ToegankelijkheidRapport, 'pagina'>, p: A11yPunt): A11yPaginaPlek[] {
  return p.paginas?.length
    ? p.paginas
    : [{ url: r.pagina, stand: p.stand, ...(p.aantal ? { aantal: p.aantal } : {}), ...(p.voorbeelden?.length ? { voorbeelden: p.voorbeelden } : {}) }];
}

/**
 * "Zo los je het op": per punt in gewone taal voor de webbouwer, met waar het in de code zit.
 * Bewust kort; de webbouwer weet de rest.
 */
export const A11Y_OPLOSSING: Record<string, string> = {
  taal: 'Zet de taal op het html-element bovenaan de pagina: <html lang="nl">. In WordPress gaat dat vanzelf als onder Instellingen > Algemeen de sitetaal op Nederlands staat.',
  titel: 'Geef elke pagina een eigen, korte titel in <title>, bijvoorbeeld "Contact | Bedrijfsnaam". In WordPress regelt het thema of een SEO-plug-in (zoals Yoast) dit per pagina.',
  afbeeldingen:
    'Geef elke afbeelding die iets vertelt een korte beschrijving in het alt-attribuut: <img src="team.jpg" alt="Ons team op het dak bij een klant">. Is het alleen versiering, zet dan alt="" (leeg). In WordPress vul je dit in de mediabibliotheek in bij "Alternatieve tekst".',
  koppen:
    'Gebruik precies één hoofdkop (h1) per pagina en sla geen niveaus over: na een h2 komt een h3, niet meteen een h4. Kies het kopniveau op de structuur, niet op de lettergrootte; de grootte regel je met CSS.',
  formulieren:
    'Geef elk veld een zichtbaar label dat aan het veld vastzit: <label for="email">E-mailadres</label><input id="email" name="email">. Een voorbeeldtekst in het veld (placeholder) is niet genoeg. In formulier-plug-ins zoals Contact Form 7 of Gravity Forms zet je hiervoor de labels aan.',
  links:
    'Geef links en knoppen met alleen een icoon een verborgen tekst, bijvoorbeeld <a href="..." aria-label="Volg ons op LinkedIn"> of een span met de class "screen-reader-text". Vermijd ook links die alleen "klik hier" zeggen.',
  zoomen:
    'Haal maximum-scale=1 en user-scalable=no weg uit de viewport-regel in de kop van de pagina. Goed is: <meta name="viewport" content="width=device-width, initial-scale=1">.',
  iframes: 'Geef elke ingebouwde video of kaart een titel: <iframe src="..." title="Routekaart naar ons kantoor">.',
  contrast:
    'Maak de tekstkleur donkerder (of lichter op een donkere achtergrond) tot de verhouding minstens 4,5:1 is, en 3:1 voor grote tekst. Hierboven staat per kleur een voorstel dat de norm haalt. Pas het aan in de kleuren van het thema, dan geldt het overal.',
  verklaring:
    'Maak een toegankelijkheidsverklaring met de gratis generator op toegankelijkheidsverklaring.nl en zet een link in de voettekst van elke pagina. Of het voor jou verplicht is, kunnen wij niet beoordelen.',
};

/** Wat de automatische check nooit controleert. Staat in het rapport, zodat niemand denkt dat dit in orde is. */
export const A11Y_NIET_GECONTROLEERD: string[] = [
  'Bediening met alleen het toetsenbord (tab-volgorde, zichtbare focus, menu\'s die openklappen).',
  'Video\'s en geluid (ondertiteling, audiodescriptie) en tekst in afbeeldingen.',
  'Of beschrijvingen, titels en linkteksten ook goed en begrijpelijk zijn: we zien alleen óf ze er zijn.',
  'Foutmeldingen in formulieren, tijdslimieten en wat er gebeurt na klikken of inloggen.',
  'Contrast van hover- en focuskleuren, en contrast op andere pagina\'s dan de voorpagina.',
  'Pagina\'s die we niet bezochten: de rest van de website.',
];

/** Nederlandse namen van de WCAG 2.1-succescriteria die we controleren (zoals in de NL-vertaling van W3C). */
export const WCAG_NAAM: Record<string, string> = {
  '1.1.1': 'Niet-tekstuele content',
  '1.3.1': 'Info en relaties',
  '1.4.3': 'Contrast (minimum)',
  '1.4.4': 'Herschalen van tekst',
  '2.4.2': 'Paginatitel',
  '2.4.4': 'Linkdoel (in context)',
  '2.4.6': 'Koppen en labels',
  '3.1.1': 'Taal van de pagina',
  '3.3.2': 'Labels of instructies',
  '4.1.2': 'Naam, rol, waarde',
};

/** Punten die over de hele website gaan, niet over één pagina (een link naar de verklaring op één pagina is genoeg). */
export const A11Y_SITEBREED = new Set(['verklaring']);
