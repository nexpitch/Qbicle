import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isSameOrSubdomain } from '@qbicle/scanner';
import { GoogleClient, GoogleFout, leesSleutel, redenVan as redenVanGoogle, type Fetch, type ServiceAccountSleutel } from './client.ts';

/**
 * Google Search Console, alleen-lezen (Erik 2-12-2026: in 1.0).
 *
 * Waarom: of Google een website echt kent, is alleen zeker uit Google zelf. Van buiten zien we
 * wat de website vraagt (zie de check "Vindbaar voor zoekmachines en AI"); Search Console zegt
 * wat Google ermee deed. We tonen Googles eigen antwoord, met Google als bron. We geven geen
 * advies over rankings en voorspellen niets.
 *
 * Hoe de klant toegang geeft: in Search Console het e-mailadres van het Qbicle-serviceaccount
 * toevoegen als gebruiker met recht "Beperkt" (Instellingen → Gebruikers en rechten). Geen
 * domeinbrede delegatie, geen sleutels bij de klant. Wij vragen alleen de scope
 * webmasters.readonly; ook met meer rechten in Search Console kunnen we dus niets wijzigen.
 *
 * Eigendom: we lezen alleen eigendommen (properties) die horen bij een domein dat de klant in
 * Qbicle bevestigd heeft. De rest negeren we.
 *
 * Wat we lezen, per eigendom:
 * - Voorpagina via URL-inspectie: staat hij in Googles index, wanneer las Google hem, welke
 *   canonical koos Google, blokkeerde robots.txt of noindex hem (Googles eigen woorden).
 * - Sitemaps: fouten en waarschuwingen die Google meldt.
 * - Zoekresultaten van de afgelopen 28 dagen: hoe vaak Google de website toonde en hoe vaak
 *   erop geklikt werd. Dat is Googles meting; we noemen hem altijd zo.
 */

export const SEARCH_CONSOLE_SCOPES = ['https://www.googleapis.com/auth/webmasters.readonly'];

const WM = 'https://www.googleapis.com/webmasters/v3';
const INSPECT = 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';

export interface ScSite {
  siteUrl: string;
  permissionLevel: 'siteOwner' | 'siteFullUser' | 'siteRestrictedUser' | 'siteUnverifiedUser' | string;
}

export interface ScSitemap {
  path: string;
  lastDownloaded?: string;
  isPending?: boolean;
  errors?: string | number;
  warnings?: string | number;
}

export interface ScInspectie {
  verdict?: 'PASS' | 'PARTIAL' | 'FAIL' | 'NEUTRAL' | 'VERDICT_UNSPECIFIED';
  coverageState?: string;
  robotsTxtState?: 'ALLOWED' | 'DISALLOWED' | 'ROBOTS_TXT_STATE_UNSPECIFIED';
  indexingState?: 'INDEXING_ALLOWED' | 'BLOCKED_BY_META_TAG' | 'BLOCKED_BY_HTTP_HEADER' | 'BLOCKED_BY_ROBOTS_TXT' | 'INDEXING_STATE_UNSPECIFIED';
  lastCrawlTime?: string;
  pageFetchState?: string;
  googleCanonical?: string;
  userCanonical?: string;
}

export interface ScEigendomRuw {
  site: ScSite;
  voorpagina: string;
  /** Domeineigendom zonder bekende website: we probeerden www en zonder www. */
  voorpaginaGegokt?: boolean;
  inspectie: ScInspectie | null;
  sitemaps: ScSitemap[] | null;
  /** Totalen van de afgelopen 28 dagen (Googles meting), of null als niet te lezen. */
  zoekresultaten: { vertoningen: number; klikken: number; van: string; tot: string } | null;
  fouten: { onderdeel: string; reden: string }[];
}

export interface ScRuw {
  eigendommen: ScEigendomRuw[];
  /** Eigendommen die niet bij een bevestigd domein horen: genegeerd. */
  overgeslagen: string[];
}

/** Hoort dit eigendom bij een van de bevestigde domeinen? "sc-domain:x.nl" of een URL. */
export function eigendomHost(siteUrl: string): string | null {
  if (siteUrl.startsWith('sc-domain:')) return siteUrl.slice('sc-domain:'.length).toLowerCase();
  try {
    return new URL(siteUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function hoortBij(siteUrl: string, domeinen: string[]): boolean {
  const h = eigendomHost(siteUrl);
  return !!h && domeinen.some((d) => isSameOrSubdomain(h, d.toLowerCase()));
}

/** Voorpagina om te inspecteren. Bij een domeineigendom de bekende website van dat domein, anders https://www.<domein>/. */
export function voorpaginaVan(siteUrl: string, websites: string[]): string {
  if (!siteUrl.startsWith('sc-domain:')) return siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`;
  const d = eigendomHost(siteUrl)!;
  const w = websites.find((x) => {
    const h = eigendomHost(x);
    return h === `www.${d}` || h === d;
  });
  return w ? (w.endsWith('/') ? w : `${w}/`) : `https://www.${d}/`;
}

/** Reden per onderdeel voor de klant: vaste zinnen, nooit de tekst van Google (kan jargon of ons projectnummer bevatten). */
function redenVan(e: unknown): string {
  if (e instanceof GoogleFout && (e.soort === 'geen_recht' || e.soort === 'dienst_uit' || e.soort === 'niet_gevonden')) return redenVanGoogle(e);
  return 'Google gaf hierover nu geen antwoord. We proberen het bij de volgende ronde opnieuw.';
}

const isoDag = (d: Date) => d.toISOString().slice(0, 10);

export async function leesSearchConsole(client: GoogleClient, opts: { domeinen: string[]; websites?: string[]; nu?: Date }): Promise<ScRuw> {
  const nu = opts.nu ?? new Date();
  const lijst = await client.get<{ siteEntry?: ScSite[] }>(`${WM}/sites`);
  const sites = lijst.siteEntry ?? [];
  const eigen = sites.filter((s) => s.permissionLevel !== 'siteUnverifiedUser' && hoortBij(s.siteUrl, opts.domeinen));
  const overgeslagen = sites.filter((s) => !eigen.includes(s)).map((s) => s.siteUrl);

  const eigendommen: ScEigendomRuw[] = [];
  for (const site of eigen.slice(0, 10)) {
    const enc = encodeURIComponent(site.siteUrl);
    let voorpagina = voorpaginaVan(site.siteUrl, opts.websites ?? []);
    const gegokt = site.siteUrl.startsWith('sc-domain:') && !(opts.websites ?? []).some((w) => {
      const h = eigendomHost(w);
      const d = eigendomHost(site.siteUrl);
      return h === d || h === `www.${d}`;
    });
    const fouten: ScEigendomRuw['fouten'] = [];
    let inspectie: ScInspectie | null = null;
    const inspecteer = async (url: string) =>
      (await client.post<{ inspectionResult?: { indexStatusResult?: ScInspectie } }>(INSPECT, { inspectionUrl: url, siteUrl: site.siteUrl, languageCode: 'nl' })).inspectionResult?.indexStatusResult ?? null;
    try {
      inspectie = await inspecteer(voorpagina);
      // Gegokt en Google kent www niet: probeer het adres zonder www (één extra inspectie).
      if (gegokt && inspectie && inspectie.verdict !== 'PASS' && !inspectie.lastCrawlTime) {
        const kaal = `https://${eigendomHost(site.siteUrl)}/`;
        const tweede = await inspecteer(kaal);
        if (tweede && (tweede.verdict === 'PASS' || tweede.lastCrawlTime)) {
          inspectie = tweede;
          voorpagina = kaal;
        }
      }
      if (!inspectie) fouten.push({ onderdeel: 'Voorpagina in Google', reden: 'Google gaf geen uitkomst terug.' });
    } catch (e) {
      fouten.push({ onderdeel: 'Voorpagina in Google', reden: redenVan(e) });
    }
    let sitemaps: ScSitemap[] | null = null;
    try {
      sitemaps = (await client.get<{ sitemap?: ScSitemap[] }>(`${WM}/sites/${enc}/sitemaps`)).sitemap ?? [];
    } catch (e) {
      fouten.push({ onderdeel: 'Sitemaps', reden: redenVan(e) });
    }
    let zoekresultaten: ScEigendomRuw['zoekresultaten'] = null;
    // Search Console loopt een paar dagen achter: 28 dagen tot en met 3 dagen geleden.
    const tot = isoDag(new Date(nu.getTime() - 3 * 86_400_000));
    const van = isoDag(new Date(nu.getTime() - 30 * 86_400_000));
    try {
      const r = await client.post<{ rows?: { clicks?: number; impressions?: number }[] }>(`${WM}/sites/${enc}/searchAnalytics/query`, { startDate: van, endDate: tot });
      const rij = r.rows?.[0];
      zoekresultaten = { vertoningen: Math.round(rij?.impressions ?? 0), klikken: Math.round(rij?.clicks ?? 0), van, tot };
    } catch (e) {
      fouten.push({ onderdeel: 'Zoekresultaten', reden: redenVan(e) });
    }
    eigendommen.push({ site, voorpagina, ...(gegokt ? { voorpaginaGegokt: true } : {}), inspectie, sitemaps, zoekresultaten, fouten });
  }
  return { eigendommen, overgeslagen };
}

// ---------------------------------------------------------------------------
// Beoordelen: één zin per punt, Google als bron
// ---------------------------------------------------------------------------

export type ScStand = 'ok' | 'aandacht' | 'info' | 'niet';

export interface ScPunt {
  key: 'index' | 'canonical' | 'sitemaps' | 'zoekresultaten' | 'rechten';
  titel: string;
  stand: ScStand;
  zin: string;
  uitleg: string;
  bewijs?: string[];
}

export interface ScEigendom {
  eigendom: string;
  voorpagina: string;
  punten: ScPunt[];
}

export interface SearchConsoleUitkomst {
  versie: 1;
  eigendommen: ScEigendom[];
  overgeslagen: string[];
  /** Geen enkel eigendom van een bevestigd domein gevonden: uitleg voor de klant. */
  leeg?: string;
}

const datum = (iso: string | undefined) =>
  iso ? new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' }) : null;
const getal = (n: number) => n.toLocaleString('nl-NL');
const host = (u: string) => eigendomHost(u) ?? u;

const BLOKKADE: Record<string, string> = {
  BLOCKED_BY_META_TAG: 'een noindex in de pagina',
  BLOCKED_BY_HTTP_HEADER: 'een noindex in de headers (X-Robots-Tag)',
  BLOCKED_BY_ROBOTS_TXT: 'robots.txt',
};

export function beoordeelSearchConsole(ruw: ScRuw): SearchConsoleUitkomst {
  const eigendommen: ScEigendom[] = ruw.eigendommen.map((e) => {
    const punten: ScPunt[] = [];
    const site = host(e.voorpagina);
    const fout = (onderdeel: string) => e.fouten.find((f) => f.onderdeel === onderdeel)?.reden;

    // Voorpagina in Googles index.
    const i = e.inspectie;
    if (!i) {
      punten.push({ key: 'index', titel: 'Voorpagina in Google', stand: 'niet', zin: 'Niet gecontroleerd: Google gaf over de voorpagina geen antwoord.', uitleg: fout('Voorpagina in Google') ?? 'Niet gecontroleerd betekent niet dat het in orde is.' });
    } else if (e.voorpaginaGegokt && i.verdict !== 'PASS' && !i.lastCrawlTime) {
      punten.push({ key: 'index', titel: 'Voorpagina in Google', stand: 'niet', zin: `Niet gecontroleerd: we weten niet zeker op welk adres de voorpagina van ${host(e.site.siteUrl)} staat, en Google kent het adres dat we probeerden niet.`, uitleg: 'Niet gecontroleerd betekent niet dat het in orde is. Staat de website op een ander adres, voeg die dan toe als asset in Qbicle.' });
    } else if (i.verdict === 'PASS') {
      const gelezen = datum(i.lastCrawlTime);
      punten.push({ key: 'index', titel: 'Voorpagina in Google', stand: 'ok', zin: `Volgens Google staat de voorpagina van ${site} in de index${gelezen ? ` (laatst gelezen op ${gelezen})` : ''}.`, uitleg: 'De voorpagina kan in zoekresultaten van Google verschijnen. Waar hij komt te staan, zegt dit niet.', bewijs: i.coverageState ? [`Google: "${i.coverageState}"`] : undefined });
    } else {
      const door = i.indexingState ? BLOKKADE[i.indexingState] : undefined;
      punten.push({
        key: 'index',
        titel: 'Voorpagina in Google',
        stand: 'aandacht',
        zin: door ? `Volgens Google staat de voorpagina van ${site} niet in de index, door ${door}.` : `Volgens Google staat de voorpagina van ${site} niet in de index.`,
        uitleg: 'Dan verschijnt de voorpagina niet in zoekresultaten van Google. Je webbouwer of marketingpartij kan in Search Console zien waarom en het oplossen.',
        bewijs: [i.coverageState ? `Google: "${i.coverageState}"` : '', i.pageFetchState && i.pageFetchState !== 'SUCCESSFUL' ? `Google kon de pagina niet goed ophalen (${i.pageFetchState})` : ''].filter(Boolean),
      });
    }

    // Canonical: kiest Google een ander adres dan de website zelf opgeeft?
    if (i?.googleCanonical && i.userCanonical && i.googleCanonical !== i.userCanonical) {
      punten.push({
        key: 'canonical',
        titel: 'Adres dat Google kiest',
        stand: 'aandacht',
        zin: `Google kiest ${i.googleCanonical} als echte versie van de voorpagina, niet ${i.userCanonical} zoals de website opgeeft.`,
        uitleg: 'Google toont dan het andere adres in zoekresultaten. Vaak komt dat door dubbele pagina\'s (met en zonder www, of http en https). Je webbouwer kan dit rechtzetten.',
      });
    }

    // Sitemaps.
    if (!e.sitemaps) {
      punten.push({ key: 'sitemaps', titel: 'Sitemaps in Google', stand: 'niet', zin: 'Niet gecontroleerd: de sitemaps in Search Console waren niet te lezen.', uitleg: fout('Sitemaps') ?? 'Niet gecontroleerd betekent niet dat het in orde is.' });
    } else if (!e.sitemaps.length) {
      punten.push({ key: 'sitemaps', titel: 'Sitemaps in Google', stand: 'info', zin: 'Er is geen sitemap aangemeld in Search Console. Dat is geen fout.', uitleg: 'Google vindt pagina\'s ook zonder aangemelde sitemap. Een marketingpartij kan er een aanmelden.' });
    } else {
      const metFout = e.sitemaps.filter((s) => Number(s.errors ?? 0) > 0);
      const totaal = metFout.reduce((n, s) => n + Number(s.errors ?? 0), 0);
      punten.push(
        metFout.length
          ? {
              key: 'sitemaps',
              titel: 'Sitemaps in Google',
              stand: 'aandacht',
              zin: `Google meldt ${totaal} ${totaal === 1 ? 'fout' : 'fouten'} in ${metFout.length === 1 ? 'de sitemap' : `${metFout.length} sitemaps`} van ${site}.`,
              uitleg: 'Google kan dan niet alle pagina\'s uit de sitemap gebruiken. De details staan in Search Console bij Sitemaps.',
              bewijs: metFout.map((s) => `${s.path}: ${s.errors} ${Number(s.errors) === 1 ? 'fout' : 'fouten'}`),
            }
          : { key: 'sitemaps', titel: 'Sitemaps in Google', stand: 'ok', zin: `Google meldt geen fouten in ${e.sitemaps.length === 1 ? 'de sitemap' : `de ${e.sitemaps.length} sitemaps`}.`, uitleg: 'Waarschuwingen zonder fouten tonen we niet; die staan in Search Console.' },
      );
    }

    // Zoekresultaten (Googles meting, ter info).
    const z = e.zoekresultaten;
    punten.push(
      z
        ? {
            key: 'zoekresultaten',
            titel: 'Zoekresultaten (volgens Google)',
            stand: 'info',
            zin: `Volgens Google verscheen ${site} de afgelopen 28 dagen ${getal(z.vertoningen)} keer in zoekresultaten en werd er ${getal(z.klikken)} keer op geklikt.`,
            uitleg: `Dit zijn de cijfers van Google Search Console (${z.van} tot en met ${z.tot}). Wat je daarmee doet, bespreek je met je marketingpartij.`,
          }
        : { key: 'zoekresultaten', titel: 'Zoekresultaten (volgens Google)', stand: 'niet', zin: 'Niet gecontroleerd: de cijfers uit Search Console waren niet te lezen.', uitleg: fout('Zoekresultaten') ?? 'Niet gecontroleerd betekent niet dat het in orde is.' },
    );

    // Te veel rechten in Search Console (wij lezen alleen, maar Beperkt is genoeg).
    if (e.site.permissionLevel === 'siteOwner' || e.site.permissionLevel === 'siteFullUser') {
      punten.push({
        key: 'rechten',
        titel: 'Rechten van Qbicle',
        stand: 'aandacht',
        zin: `Qbicle heeft in Search Console het recht "${e.site.permissionLevel === 'siteOwner' ? 'Eigenaar' : 'Volledig'}"; "Beperkt" is genoeg.`,
        uitleg: 'We gebruiken alleen leesrechten, maar minder rechten is altijd beter. Zet het Qbicle-account in Search Console op "Beperkt" (Instellingen → Gebruikers en rechten).',
      });
    }
    return { eigendom: e.site.siteUrl, voorpagina: e.voorpagina, punten };
  });

  return {
    versie: 1,
    eigendommen,
    overgeslagen: ruw.overgeslagen,
    ...(eigendommen.length
      ? {}
      : { leeg: 'We zien nog geen Search Console-eigendom van je bevestigde domeinen. Is het Qbicle-account al toegevoegd als gebruiker?' }),
  };
}

// ---------------------------------------------------------------------------
// Testmodus: nagebootste Search Console (geen netwerk, geen echte data)
// ---------------------------------------------------------------------------

export function searchConsoleTestFetch(variant: 'normaal' | 'problemen' = 'normaal'): Fetch {
  const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith('https://oauth2.googleapis.com/token')) return json({ access_token: 'test', scope: SEARCH_CONSOLE_SCOPES.join(' ') });
    if (url === `${WM}/sites`) {
      return json({
        siteEntry: [
          { siteUrl: 'sc-domain:voorbeeld.nl', permissionLevel: variant === 'problemen' ? 'siteFullUser' : 'siteRestrictedUser' },
          { siteUrl: 'https://andermans-site.nl/', permissionLevel: 'siteRestrictedUser' },
        ],
      });
    }
    if (url === INSPECT) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { inspectionUrl?: string };
      return json({
        inspectionResult: {
          inspectionResultLink: 'https://search.google.com/search-console/inspect',
          indexStatusResult:
            variant === 'problemen'
              ? { verdict: 'NEUTRAL', coverageState: 'Uitgesloten door tag noindex', robotsTxtState: 'ALLOWED', indexingState: 'BLOCKED_BY_META_TAG', lastCrawlTime: '2026-11-25T08:12:00Z', pageFetchState: 'SUCCESSFUL', userCanonical: body.inspectionUrl, googleCanonical: 'https://voorbeeld.nl/' }
              : { verdict: 'PASS', coverageState: 'Ingediend en geïndexeerd', robotsTxtState: 'ALLOWED', indexingState: 'INDEXING_ALLOWED', lastCrawlTime: '2026-11-28T06:40:00Z', pageFetchState: 'SUCCESSFUL', userCanonical: body.inspectionUrl, googleCanonical: body.inspectionUrl },
        },
      });
    }
    if (url.endsWith('/sitemaps')) {
      return json({ sitemap: [{ path: 'https://www.voorbeeld.nl/sitemap_index.xml', lastDownloaded: '2026-11-27T10:00:00Z', isPending: false, errors: variant === 'problemen' ? '3' : '0', warnings: '1' }] });
    }
    if (url.endsWith('/searchAnalytics/query')) return json({ rows: [{ clicks: 212, impressions: 6480, ctr: 0.033, position: 14.2 }] });
    return json({ error: { message: 'niet gevonden in testmodus' } }, 404);
  }) as Fetch;
}

export function searchConsoleTestClient(variant: 'normaal' | 'problemen' = 'normaal', sleutel?: ServiceAccountSleutel): GoogleClient {
  return new GoogleClient({ sleutel: sleutel ?? testSleutel(), scopes: SEARCH_CONSOLE_SCOPES, fetch: searchConsoleTestFetch(variant) });
}

let _sleutel: ServiceAccountSleutel | null = null;
function testSleutel(): ServiceAccountSleutel {
  if (_sleutel) return _sleutel;
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  _sleutel = { client_email: 'qbicle-test@voorbeeld.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
  return _sleutel;
}


/** Zelfde voorbeelddata als de testmodus, direct als ruwe uitkomst (voor de teststand, zonder netwerk). */
export function searchConsoleTestRuw(variant: 'normaal' | 'problemen' = 'problemen'): ScRuw {
  const p = variant === 'problemen';
  return {
    eigendommen: [
      {
        site: { siteUrl: 'sc-domain:voorbeeld.nl', permissionLevel: p ? 'siteFullUser' : 'siteRestrictedUser' },
        voorpagina: 'https://www.voorbeeld.nl/',
        inspectie: p
          ? { verdict: 'NEUTRAL', coverageState: 'Uitgesloten door tag noindex', indexingState: 'BLOCKED_BY_META_TAG', lastCrawlTime: '2026-11-25T08:12:00Z', userCanonical: 'https://www.voorbeeld.nl/', googleCanonical: 'https://voorbeeld.nl/' }
          : { verdict: 'PASS', coverageState: 'Ingediend en geïndexeerd', indexingState: 'INDEXING_ALLOWED', lastCrawlTime: '2026-11-28T06:40:00Z', userCanonical: 'https://www.voorbeeld.nl/', googleCanonical: 'https://www.voorbeeld.nl/' },
        sitemaps: [{ path: 'https://www.voorbeeld.nl/sitemap_index.xml', errors: p ? '3' : '0', warnings: '1' }],
        zoekresultaten: { vertoningen: 6480, klikken: 212, van: '2026-10-31', tot: '2026-11-27' },
        fouten: [],
      },
    ],
    overgeslagen: ['https://andermans-site.nl/'],
  };
}

/** Voor de kaart in de teststand: alleen wat nagekeken moet worden, als bevinding. */
export function searchConsoleTestBevindingen(): { urgentie: 'crit' | 'warn' | 'ok'; titel: string; actie: string }[] {
  const u = beoordeelSearchConsole(searchConsoleTestRuw('problemen'));
  return u.eigendommen.flatMap((e) =>
    e.punten.filter((p) => p.stand === 'aandacht').map((p) => ({ urgentie: 'warn' as const, titel: p.zin, actie: p.key === 'rechten' ? 'Zet het Qbicle-account in Search Console op "Beperkt".' : 'Vraag je webbouwer of marketingpartij om dit na te kijken.' })),
  );
}

// ---------------------------------------------------------------------------
// Echte koppeling in de klantomgeving (vlag QBICLE_ECHTE_KOPPELINGEN=google-search-console)
// ---------------------------------------------------------------------------

/**
 * Sleutel van het Qbicle-serviceaccount voor Search Console: QBICLE_SEARCH_CONSOLE_SLEUTEL is altijd een pad
 * in de container (bijv. /geheim/searchconsole-sleutel.json). De JSON zelf in de omgeving weigeren we: die komt
 * dan in `docker inspect`, procesoverzichten en crashdumps. Null als niet ingesteld, geen pad of onleesbaar;
 * de reden geven we nooit door (er kan een deel van de sleutel in staan).
 */
export function searchConsoleSleutel(env: Record<string, string | undefined> = process.env, lees: (pad: string) => string = (pad) => readFileSync(pad, 'utf8')): ServiceAccountSleutel | null {
  const raw = (env.QBICLE_SEARCH_CONSOLE_SLEUTEL ?? '').trim();
  if (!raw) return null;
  try {
    if (!raw.startsWith('/')) return null;
    return leesSleutel(lees(raw));
  } catch {
    return null;
  }
}

/** Het e-mailadres dat de klant in Search Console toevoegt (niet geheim). */
export function searchConsoleServiceAccount(env: Record<string, string | undefined> = process.env, lees?: (pad: string) => string): string | null {
  const e = searchConsoleSleutel(env, lees)?.client_email ?? null;
  return e && /^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/i.test(e) ? e : null;
}

export interface SearchConsoleControle {
  /** Zonder `overgeslagen`: dat zijn eigendommen van anderen die het gedeelde serviceaccount ziet. Nooit tonen. */
  uitkomst: SearchConsoleUitkomst;
  teVeel: string[];
  bevindingen: { urgentie: 'warn'; titel: string; actie: string }[];
}

/** Melding in gewone taal bij een fout van Google. Geen technische details van Google naar de klant. */
export function searchConsoleFoutMelding(e: unknown): string {
  if (!(e instanceof GoogleFout)) return 'Google gaf een onverwacht antwoord. Probeer het over een paar minuten opnieuw.';
  if (e.soort === 'dienst_uit' || e.soort === 'token') return 'Qbicle kon niet inloggen bij Google Search Console. Dit ligt aan ons, niet aan jullie. Probeer het later opnieuw.';
  if (e.soort === 'geen_recht') return 'Google gaf Qbicle geen toegang. Controleer of het Qbicle-account is toegevoegd als gebruiker in Search Console.';
  return 'Google Search Console gaf geen antwoord. Probeer het over een paar minuten opnieuw.';
}

/**
 * Eén keer echt lezen voor een organisatie. Alleen eigendommen van de bevestigde domeinen van díe
 * organisatie (eigendomscontrole: het serviceaccount is gedeeld door alle klanten). Gooit GoogleFout.
 */
export async function controleerSearchConsole(client: GoogleClient, opts: { domeinen: string[]; websites?: string[]; nu?: Date }): Promise<SearchConsoleControle> {
  if (!opts.domeinen.length) {
    return { uitkomst: { versie: 1, eigendommen: [], overgeslagen: [], leeg: 'Je hebt in Qbicle nog geen bevestigd domein. Bevestig eerst je domein; daarna lezen we Search Console van dat domein.' }, teVeel: [], bevindingen: [] };
  }
  const u = beoordeelSearchConsole(await leesSearchConsole(client, opts));
  const uitkomst: SearchConsoleUitkomst = { ...u, overgeslagen: [] };
  const teVeel = u.eigendommen.some((e) => e.punten.some((p) => p.key === 'rechten')) ? ['Meer dan "Beperkt" in Search Console'] : [];
  return { uitkomst, teVeel, bevindingen: searchConsoleBevindingen(uitkomst) };
}

/** Wat nagekeken moet worden, als bevinding (zonder het rechtenpunt: dat staat bij de rechten). */
export function searchConsoleBevindingen(u: SearchConsoleUitkomst): { urgentie: 'warn'; titel: string; actie: string }[] {
  return u.eigendommen.flatMap((e) =>
    e.punten
      .filter((p) => p.stand === 'aandacht' && p.key !== 'rechten')
      .map((p) => ({ urgentie: 'warn' as const, titel: p.zin, actie: 'Vraag je webbouwer of marketingpartij om dit na te kijken.' })),
  );
}
