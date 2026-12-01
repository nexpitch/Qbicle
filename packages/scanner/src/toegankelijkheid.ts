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
  /** Contrastmeting in de browser, als die gedaan is (zie metContrast). */
  contrast?: ContrastResultaat;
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
  const h1 = koppen.filter((k) => k.niveau === 1).length;
  const sprongen: string[] = [];
  for (let i = 1; i < koppen.length; i++) {
    const vorige = koppen[i - 1]!.niveau;
    const nu = koppen[i]!.niveau;
    if (nu > vorige + 1) sprongen.push(`h${vorige} → h${nu}`);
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
      ? { aantal: zonderLabel.length, voorbeelden: vijf(zonderLabel.map((e) => schoon(attr(e, 'name') ?? attr(e, 'placeholder') ?? attr(e, 'type') ?? e.tagName).slice(0, 40))) }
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
    ...(naamloos.length ? { aantal: naamloos.length, voorbeelden: vijf(naamloos.map((e) => (e.tagName === 'button' ? 'knop' : schoon(attr(e, 'href') ?? '').slice(0, 50)))) } : {}),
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
  return { ...r, punten: r.punten.map((p) => (p.key === 'contrast' ? punt : p)), ...(meting ? { contrast: meting } : {}) };
}
