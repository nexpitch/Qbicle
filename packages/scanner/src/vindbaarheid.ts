import { parse } from 'parse5';
import type { DefaultTreeAdapterMap } from 'parse5';
import { isSameOrSubdomain } from './domain.ts';
import { BEKENDE_BOTS, type BekendeBot, type BotSoort } from './kennis/ai-bots.ts';

/**
 * Vindbaar voor zoekmachines en AI (2-12-2026, Erik: alleen wat we 100% zeker weten).
 *
 * We stellen alleen vast of de website zoekmachines en AI-diensten zelf vraagt weg te blijven.
 * Dat lezen we letterlijk uit robots.txt, de voorpagina (meta robots, canonical) en de headers
 * (X-Robots-Tag), en we kijken of de opgegeven sitemap bestaat. Allemaal bestanden die elke
 * bezoeker ook krijgt.
 *
 * Wat we NOOIT beweren: hoe hoog je in Google staat, of je in AI-antwoorden voorkomt, hoeveel
 * bezoekers je hebt, of een firewall bots tegenhoudt. We doen ons ook nooit voor als een bot
 * (bijvoorbeeld met de User-Agent van GPTBot): firewalls herkennen echte bots aan hun IP-adres,
 * dus zo'n proef zegt niets zeker.
 *
 * Telt niet mee in de urgentiescore: dit is geen beveiligingsrisico.
 */

export type VbStand = 'ok' | 'aandacht' | 'info' | 'niet';

export interface VbPunt {
  key: 'robots' | 'zoekmachines' | 'noindex' | 'canonical' | 'sitemap' | 'ai-zoeken' | 'ai-training' | 'wp-instelling' | 'botbezoeken';
  titel: string;
  stand: VbStand;
  /** Eén zin: wat we zagen. */
  zin: string;
  /** Wat het betekent en voor wie (webbouwer of marketingpartij). */
  uitleg: string;
  /** Letterlijk wat we lazen, voor de webbouwer (bijv. de regel uit robots.txt). */
  bewijs?: string[];
}

export interface BotStand {
  naam: string;
  dienst: string;
  merk: string;
  soort: BotSoort;
  /** true = robots.txt vraagt deze bot de hele website niet te lezen; null = niet gecontroleerd. */
  geweerd: boolean | null;
}

export interface VindbaarheidRapport {
  versie: 1;
  website: string;
  pagina: string;
  punten: VbPunt[];
  bots: BotStand[];
}

// ---------------------------------------------------------------------------
// robots.txt (RFC 9309, zoals Google en Bing het lezen)
// ---------------------------------------------------------------------------

export interface RobotsGroep {
  agents: string[];
  regels: { allow: boolean; pad: string }[];
}

export interface Robots {
  groepen: RobotsGroep[];
  sitemaps: string[];
}

export function parseRobots(tekst: string): Robots {
  const groepen: RobotsGroep[] = [];
  const sitemaps: string[] = [];
  let huidige: RobotsGroep | null = null;
  let laatsteWasAgent = false;
  for (const ruw of tekst.replace(/^﻿/, '').split(/\r\n|\r|\n/)) {
    const regel = ruw.replace(/#.*$/, '').trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(regel);
    if (!m) continue;
    const sleutel = m[1]!.toLowerCase();
    const waarde = m[2]!.trim();
    if (sleutel === 'user-agent') {
      if (!huidige || !laatsteWasAgent) {
        huidige = { agents: [], regels: [] };
        groepen.push(huidige);
      }
      huidige.agents.push(waarde.split('/')[0]!.trim().toLowerCase());
      laatsteWasAgent = true;
    } else if (sleutel === 'allow' || sleutel === 'disallow') {
      laatsteWasAgent = false;
      if (!huidige) continue;
      // Een lege Disallow betekent: alles mag. Die regel telt niet mee.
      if (waarde === '') continue;
      huidige.regels.push({ allow: sleutel === 'allow', pad: waarde });
    } else if (sleutel === 'sitemap') {
      if (waarde) sitemaps.push(waarde);
    } else {
      laatsteWasAgent = false;
    }
  }
  return { groepen, sitemaps };
}

/** De groepen die voor deze bot gelden: die met zijn naam, en anders die voor iedereen (*). */
export function groepenVoor(robots: Robots, bot: string): RobotsGroep[] {
  const naam = bot.toLowerCase();
  const eigen = robots.groepen.filter((g) => g.agents.includes(naam));
  return eigen.length ? eigen : robots.groepen.filter((g) => g.agents.includes('*'));
}

function patroonPast(patroon: string, pad: string): boolean {
  const eind = patroon.endsWith('$');
  const kern = eind ? patroon.slice(0, -1) : patroon;
  const re = kern
    .split('*')
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${re}${eind ? '$' : ''}`).test(pad);
}

/** Mag deze bot dit pad lezen? Langste passende regel wint; bij gelijke lengte wint Allow. */
export function magLezen(robots: Robots, bot: string, pad: string): { mag: boolean; regel?: string } {
  let beste: { allow: boolean; pad: string } | null = null;
  for (const g of groepenVoor(robots, bot)) {
    for (const r of g.regels) {
      if (!patroonPast(r.pad, pad)) continue;
      if (!beste || r.pad.length > beste.pad.length || (r.pad.length === beste.pad.length && r.allow && !beste.allow)) beste = r;
    }
  }
  if (!beste || beste.allow) return { mag: true };
  return { mag: false, regel: `Disallow: ${beste.pad}` };
}

/** Een willekeurig gewoon pad naast de voorpagina, om "de hele website" te kunnen zeggen. */
const GEWOON_PAD = '/contact';

/** Weert robots.txt deze bot van de hele website (voorpagina én een gewone pagina)? */
export function weertHeleSite(robots: Robots, bot: string): { geweerd: boolean; regel?: string; agent?: string } {
  const voor = magLezen(robots, bot, '/');
  const pagina = magLezen(robots, bot, GEWOON_PAD);
  if (voor.mag || pagina.mag) return { geweerd: false };
  const naam = bot.toLowerCase();
  const agent = robots.groepen.some((g) => g.agents.includes(naam)) ? bot : '*';
  return { geweerd: true, regel: voor.regel, agent };
}

// ---------------------------------------------------------------------------
// Voorpagina: meta robots, X-Robots-Tag en canonical
// ---------------------------------------------------------------------------

type Node = DefaultTreeAdapterMap['node'];
type Element = DefaultTreeAdapterMap['element'];
const isEl = (n: Node): n is Element => 'tagName' in n;
const attr = (el: Element, name: string) => el.attrs.find((a) => a.name === name)?.value;

function* walk(n: Node): Generator<Element> {
  const kids = 'childNodes' in n ? n.childNodes : [];
  for (const k of kids) {
    if (isEl(k)) yield k;
    yield* walk(k);
  }
}

export interface PaginaSignalen {
  /** Voor wie noindex geldt: 'iedereen' of een botnaam (googlebot, bingbot), met waar het stond. */
  noindex: { voor: string; waar: 'pagina' | 'header'; tekst: string }[];
  canonical?: string;
}

const NOINDEX = /(^|[\s,])(noindex|none)($|[\s,])/i;
const ZOEKBOTS = new Set(['robots', 'googlebot', 'bingbot']);

export function leesPagina(html: string, headers: Record<string, string>, paginaUrl: string): PaginaSignalen {
  const noindex: PaginaSignalen['noindex'] = [];
  let canonical: string | undefined;
  const doc = parse(html);
  for (const el of walk(doc as unknown as Node)) {
    if (el.tagName === 'meta') {
      const naam = (attr(el, 'name') ?? '').trim().toLowerCase();
      const inhoud = attr(el, 'content') ?? '';
      if (ZOEKBOTS.has(naam) && NOINDEX.test(inhoud)) {
        noindex.push({ voor: naam === 'robots' ? 'iedereen' : naam, waar: 'pagina', tekst: `<meta name="${naam}" content="${inhoud.trim()}">` });
      }
    } else if (el.tagName === 'link' && !canonical) {
      const rel = (attr(el, 'rel') ?? '').toLowerCase().split(/\s+/);
      const href = attr(el, 'href');
      if (rel.includes('canonical') && href) {
        try {
          canonical = new URL(href, paginaUrl).toString();
        } catch {
          /* onleesbaar: negeren */
        }
      }
    }
  }
  // X-Robots-Tag: "noindex", "googlebot: noindex" of meerdere waarden met komma's.
  const xrt = headers['x-robots-tag'];
  if (xrt) {
    // Splits op komma's, maar houd "bot: richtlijnen" bij elkaar.
    const delen = xrt.split(/,(?=\s*[A-Za-z-]+\s*:)/);
    for (const deel of delen) {
      const m = /^\s*([A-Za-z-]+)\s*:\s*(.*)$/.exec(deel);
      const bot = m && !/^unavailable_after$/i.test(m[1]!) ? m[1]!.toLowerCase() : null;
      const richtlijn = bot ? m![2]! : deel;
      if (!NOINDEX.test(richtlijn)) continue;
      if (bot && !ZOEKBOTS.has(bot)) continue;
      noindex.push({ voor: bot && bot !== 'robots' ? bot : 'iedereen', waar: 'header', tekst: `X-Robots-Tag: ${deel.trim()}` });
    }
  }
  if (!canonical && headers.link) {
    const m = /<([^>]+)>\s*;[^,]*rel="?canonical"?/i.exec(headers.link);
    if (m) {
      try {
        canonical = new URL(m[1]!, paginaUrl).toString();
      } catch {
        /* negeren */
      }
    }
  }
  return { noindex, canonical };
}

// ---------------------------------------------------------------------------
// Rapport
// ---------------------------------------------------------------------------

export type RobotsUitkomst =
  | { soort: 'gelezen'; robots: Robots }
  /** 4xx: volgens Google en Bing betekent dat: geen beperkingen. */
  | { soort: 'geen'; status: number }
  /** 5xx of 429: Google stopt dan tijdelijk met lezen. */
  | { soort: 'serverfout'; status: number }
  | { soort: 'onbekend'; reden: string };

export interface SitemapUitkomst {
  url: string;
  /** Uit robots.txt, of zelf geprobeerd op /sitemap.xml. */
  opgegeven: boolean;
  stand: 'ok' | 'fout' | 'niet';
  status?: number;
  reden?: string;
}

export interface VindbaarheidInvoer {
  website: string;
  host: string;
  orgDomain: string;
  pagina: string;
  robots: RobotsUitkomst;
  signalen: PaginaSignalen | null;
  sitemaps: SitemapUitkomst[];
}

const noem = (namen: string[]) => (namen.length <= 1 ? namen.join('') : `${namen.slice(0, -1).join(', ')} en ${namen[namen.length - 1]}`);

export function bouwVindbaarheid(inv: VindbaarheidInvoer): VindbaarheidRapport {
  const punten: VbPunt[] = [];
  const robotsTxt = `${inv.host}/robots.txt`;
  const r = inv.robots;
  const robots = r.soort === 'gelezen' ? r.robots : r.soort === 'geen' ? { groepen: [], sitemaps: [] } : null;

  // 1. Is robots.txt leesbaar?
  if (r.soort === 'serverfout') {
    punten.push({
      key: 'robots',
      titel: 'robots.txt',
      stand: 'aandacht',
      zin: `Het bestand robots.txt van ${inv.host} gaf een serverfout (${r.status}); Google stopt dan tijdelijk met het lezen van je website.`,
      uitleg: 'Zoekmachines lezen robots.txt als eerste. Geeft het een serverfout, dan wacht Google volgens zijn eigen uitleg met lezen tot het weer werkt. Je webbouwer of hostingpartij kan dit oplossen.',
      bewijs: [`GET https://${robotsTxt} → ${r.status}`],
    });
  } else if (r.soort === 'onbekend') {
    punten.push({ key: 'robots', titel: 'robots.txt', stand: 'niet', zin: `Niet gecontroleerd: robots.txt van ${inv.host} was niet op te halen.`, uitleg: r.reden });
  } else if (r.soort === 'geen') {
    punten.push({ key: 'robots', titel: 'robots.txt', stand: 'ok', zin: `${inv.host} heeft geen robots.txt; dan mogen zoekmachines alles lezen.`, uitleg: 'Een robots.txt is niet verplicht. Zonder dit bestand lezen zoekmachines en AI-diensten de hele website.' });
  } else {
    punten.push({ key: 'robots', titel: 'robots.txt', stand: 'ok', zin: `robots.txt van ${inv.host} is goed op te halen.`, uitleg: 'Zoekmachines lezen dit bestand als eerste om te zien wat ze mogen lezen.' });
  }

  // 2. Bots per naam.
  const bots: BotStand[] = BEKENDE_BOTS.map((b: BekendeBot) => ({
    naam: b.naam,
    dienst: b.dienst,
    merk: b.merk,
    soort: b.soort,
    geweerd: robots ? weertHeleSite(robots, b.naam).geweerd : null,
  }));
  const bewijsVoor = (b: BotStand) => {
    if (!robots) return [];
    const w = weertHeleSite(robots, b.naam);
    return w.geweerd ? [`User-agent: ${w.agent} → ${w.regel}`] : [];
  };
  const geweerd = (soorten: BotSoort[]) => bots.filter((b) => soorten.includes(b.soort) && b.geweerd);
  const uniek = (xs: string[]) => [...new Set(xs)];

  if (!robots) {
    punten.push({ key: 'zoekmachines', titel: 'Zoekmachines', stand: 'niet', zin: 'Niet gecontroleerd: zonder robots.txt weten we niet of zoekmachines welkom zijn.', uitleg: 'Niet gecontroleerd betekent niet dat het in orde is.' });
  } else {
    const zm = geweerd(['zoekmachine']);
    punten.push(
      zm.length
        ? {
            key: 'zoekmachines',
            titel: 'Zoekmachines',
            stand: 'aandacht',
            zin: `Het bestand robots.txt van ${inv.host} vraagt ${noem(zm.map((b) => b.merk))} om de website niet te lezen.`,
            uitleg: 'Zoekmachines die zich hieraan houden, lezen je website niet. Soms staat dit er nog van toen de website gebouwd werd. Vraag je webbouwer of dit bewust is.',
            bewijs: uniek(zm.flatMap(bewijsVoor)),
          }
        : { key: 'zoekmachines', titel: 'Zoekmachines', stand: 'ok', zin: 'robots.txt laat Google en Bing de website lezen.', uitleg: 'Losse mappen afschermen (zoals een beheeromgeving) is normaal en zien we niet als probleem.' },
    );
  }

  // 3. noindex op de voorpagina.
  if (!inv.signalen) {
    punten.push({ key: 'noindex', titel: 'Zichtbaar in zoekresultaten', stand: 'niet', zin: 'Niet gecontroleerd: de voorpagina was niet te lezen.', uitleg: 'Niet gecontroleerd betekent niet dat het in orde is.' });
  } else {
    const n = inv.signalen.noindex;
    const voorAllen = n.filter((x) => x.voor === 'iedereen');
    const voorWie = voorAllen.length ? 'zoekmachines' : noem(uniek(n.map((x) => (x.voor === 'googlebot' ? 'Google' : 'Bing'))));
    punten.push(
      n.length
        ? {
            key: 'noindex',
            titel: 'Zichtbaar in zoekresultaten',
            stand: 'aandacht',
            zin: `De voorpagina van ${inv.host} vraagt ${voorWie} om haar niet in zoekresultaten te tonen.`,
            uitleg: 'Dit heet "noindex". Zoekmachines tonen de pagina dan niet. Het wordt vaak aangezet tijdens het bouwen en daarna vergeten. Vraag je webbouwer of dit bewust is.',
            bewijs: n.map((x) => x.tekst),
          }
        : { key: 'noindex', titel: 'Zichtbaar in zoekresultaten', stand: 'ok', zin: 'De voorpagina vraagt zoekmachines niet om haar te verbergen.', uitleg: 'We keken naar de pagina zelf (meta robots) en naar de headers (X-Robots-Tag).' },
    );
  }

  // 4. Canonical naar een ander domein.
  if (inv.signalen) {
    const c = inv.signalen.canonical;
    let andereHost: string | null = null;
    if (c) {
      try {
        const h = new URL(c).hostname;
        if (!isSameOrSubdomain(h, inv.orgDomain)) andereHost = h;
      } catch {
        /* negeren */
      }
    }
    punten.push(
      andereHost
        ? {
            key: 'canonical',
            titel: 'Echte adres van de pagina',
            stand: 'aandacht',
            zin: `De voorpagina van ${inv.host} zegt tegen zoekmachines dat de echte versie op ${andereHost} staat.`,
            uitleg: 'Dit heet een "canonical". Zoekmachines tonen dan vaak het andere adres in plaats van jouw website. Dit gebeurt soms na een verhuizing of vanaf een testsite. Vraag je webbouwer of dit bewust is.',
            bewijs: [`<link rel="canonical" href="${c}">`],
          }
        : { key: 'canonical', titel: 'Echte adres van de pagina', stand: 'ok', zin: c ? 'De voorpagina wijst naar een adres op je eigen domein als echte versie.' : 'De voorpagina wijst niet naar een ander domein.', uitleg: 'Een canonical naar je eigen domein is normaal.' },
    );
  }

  // 5. Sitemap.
  const opgegeven = inv.sitemaps.filter((s) => s.opgegeven);
  const fout = opgegeven.filter((s) => s.stand === 'fout');
  if (fout.length) {
    const s = fout[0]!;
    punten.push({
      key: 'sitemap',
      titel: 'Sitemap',
      stand: 'aandacht',
      zin: s.status ? `De sitemap die ${inv.host} opgeeft, geeft fout ${s.status}.` : `De sitemap die ${inv.host} opgeeft, is geen leesbare sitemap.`,
      uitleg: 'Een sitemap is een lijst van je pagina\'s voor zoekmachines. robots.txt verwijst ernaar, maar het bestand werkt niet. Je webbouwer kan het adres aanpassen of het bestand herstellen.',
      bewijs: fout.map((f) => `${f.url}${f.status ? ` → ${f.status}` : ''}`),
    });
  } else if (inv.sitemaps.some((s) => s.stand === 'ok')) {
    punten.push({ key: 'sitemap', titel: 'Sitemap', stand: 'ok', zin: 'De sitemap is goed op te halen.', uitleg: 'Een sitemap helpt zoekmachines om alle pagina\'s te vinden.' });
  } else if (inv.sitemaps.some((s) => s.stand === 'niet')) {
    punten.push({ key: 'sitemap', titel: 'Sitemap', stand: 'niet', zin: 'Niet gecontroleerd: de sitemap was niet op te halen.', uitleg: inv.sitemaps.find((s) => s.reden)?.reden ?? 'Niet gecontroleerd betekent niet dat het in orde is.' });
  } else {
    punten.push({ key: 'sitemap', titel: 'Sitemap', stand: 'info', zin: 'We vonden geen sitemap. Dat is geen fout.', uitleg: 'Voor een kleine website vinden zoekmachines de pagina\'s ook zonder sitemap. Een marketingpartij kan er een maken als je dat wilt.' });
  }

  // 6. AI-diensten (ter info: vaak een bewuste keuze).
  if (!robots) {
    punten.push({ key: 'ai-zoeken', titel: 'AI-zoekdiensten', stand: 'niet', zin: 'Niet gecontroleerd: zonder robots.txt weten we niet of AI-diensten welkom zijn.', uitleg: 'Niet gecontroleerd betekent niet dat het in orde is.' });
  } else {
    const zoeken = geweerd(['ai-zoeken', 'ai-gebruiker']);
    const diensten = uniek(zoeken.map((b) => b.merk));
    punten.push(
      zoeken.length
        ? {
            key: 'ai-zoeken',
            titel: 'AI-zoekdiensten',
            stand: 'info',
            zin: `robots.txt van ${inv.host} vraagt ${noem(diensten)} om de website niet te lezen voor hun antwoorden. Is dat bewust? Dan hoef je niets te doen.`,
            uitleg: 'Deze diensten zoeken op internet om vragen van gebruikers te beantwoorden, met een link naar de bron. Volgens hun eigen uitleg lezen ze een website die ze zo wordt gevraagd weg te blijven niet. Wil je dat wel, dan past je webbouwer robots.txt aan.',
            bewijs: uniek(zoeken.flatMap(bewijsVoor)),
          }
        : { key: 'ai-zoeken', titel: 'AI-zoekdiensten', stand: 'ok', zin: 'robots.txt laat AI-zoekdiensten zoals ChatGPT, Claude en Perplexity de website lezen.', uitleg: 'Of en hoe ze je website in antwoorden noemen, kunnen we niet zien.' },
    );
    const training = geweerd(['ai-training']);
    punten.push(
      training.length
        ? {
            key: 'ai-training',
            titel: 'AI-training',
            stand: 'info',
            zin: `robots.txt van ${inv.host} vraagt ${noem(uniek(training.map((b) => b.merk)))} om de website niet te gebruiken voor AI-training.`,
            uitleg: 'Veel bedrijven kiezen hier bewust voor. Volgens de aanbieders heeft dit geen invloed op gewone zoekresultaten.',
            bewijs: uniek(training.flatMap(bewijsVoor)),
          }
        : { key: 'ai-training', titel: 'AI-training', stand: 'info', zin: 'robots.txt vraagt AI-diensten niet om de website buiten hun training te houden.', uitleg: 'Dat is een keuze, geen fout. Wil je niet dat je teksten gebruikt worden om AI te trainen, dan kan je webbouwer dat in robots.txt zetten.' },
    );
  }

  return { versie: 1, website: inv.website, pagina: inv.pagina, punten, bots };
}

export function vindbaarheidTelling(r: VindbaarheidRapport) {
  const tel = (s: VbStand) => r.punten.filter((p) => p.stand === s).length;
  return { aandacht: tel('aandacht'), ok: tel('ok'), info: tel('info'), niet: tel('niet') };
}

// ---------------------------------------------------------------------------
// Via de Qbicle-plug-in voor WordPress (0.4+)
// ---------------------------------------------------------------------------

export interface WpVindbaarheid {
  zoekmachinesToegestaan: boolean;
  botBezoeken: Partial<Record<'Googlebot' | 'Bingbot' | 'Applebot', string>>;
  paginacache: boolean;
}

const BOT_MERK: Record<string, string> = { Googlebot: 'Google', Bingbot: 'Bing', Applebot: 'Apple' };

/**
 * Punten uit de WordPress-plug-in. De instelling "Zoekmachines ontmoedigen" lezen we rechtstreeks.
 * Botbezoeken zijn alleen echte bezoeken (gecontroleerd via DNS door de plug-in). Geen bezoek gezien
 * is nooit "Google komt niet": een paginacache of proxy kan bezoeken langs WordPress laten gaan.
 */
export function wpVindbaarheidPunten(wp: WpVindbaarheid, host: string, nu: Date): VbPunt[] {
  const punten: VbPunt[] = [];
  punten.push(
    wp.zoekmachinesToegestaan
      ? { key: 'wp-instelling', titel: 'WordPress-instelling', stand: 'ok', zin: 'WordPress vraagt zoekmachines niet om de website over te slaan.', uitleg: 'De instelling "Zoekmachines ontmoedigen deze site te indexeren" (Instellingen → Lezen) staat uit. Gelezen via de Qbicle-plug-in.' }
      : {
          key: 'wp-instelling',
          titel: 'WordPress-instelling',
          stand: 'aandacht',
          zin: `In WordPress staat "Zoekmachines ontmoedigen deze site te indexeren" aan voor ${host}.`,
          uitleg: 'WordPress vraagt zoekmachines dan om de website niet te tonen. Dit wordt vaak aangezet tijdens het bouwen en daarna vergeten. Je webbouwer zet het uit onder Instellingen → Lezen.',
          bewijs: ['WordPress-optie blog_public = 0 (via de Qbicle-plug-in)'],
        },
  );
  const gezien = Object.entries(wp.botBezoeken).filter(([, d]) => d) as [string, string][];
  const datum = (iso: string) => new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' });
  if (gezien.length) {
    const g = wp.botBezoeken.Googlebot;
    const recent = g && nu.getTime() - Date.parse(g) < 30 * 86_400_000;
    punten.push({
      key: 'botbezoeken',
      titel: 'Bezoeken van zoekmachines',
      stand: recent ? 'ok' : 'info',
      zin: g ? `Google las ${host} voor het laatst op ${datum(g)}.` : `${noem(gezien.map(([b]) => BOT_MERK[b] ?? b))} ${gezien.length === 1 ? 'las' : 'lazen'} ${host} recent; van Google zagen we nog geen bezoek.`,
      uitleg: 'Gezien door de Qbicle-plug-in en gecontroleerd op afzender (via DNS), dus geen nagedane bots. Een bezoek zegt niets over je plek in de zoekresultaten.',
      bewijs: gezien.map(([b, d]) => `${b}: ${datum(d)}`),
    });
  } else {
    punten.push({
      key: 'botbezoeken',
      titel: 'Bezoeken van zoekmachines',
      stand: 'niet',
      zin: 'Niet gecontroleerd: de plug-in zag nog geen bezoek van Google, Bing of Apple.',
      uitleg: wp.paginacache
        ? 'Er staat een paginacache aan. Dan komen veel bezoeken niet langs WordPress en ziet de plug-in ze niet. Dat betekent niet dat zoekmachines wegblijven.'
        : 'De plug-in noteert alleen echte bezoeken. Net gekoppeld, of loopt de website via een proxy zoals Cloudflare, dan zien we ze soms niet. Dat betekent niet dat zoekmachines wegblijven.',
    });
  }
  return punten;
}
