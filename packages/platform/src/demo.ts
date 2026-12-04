import { type PgBronIn, type PgBronKey, type WpInventaris, HEADER_MAATREGELEN, MAATREGEL_TEKST, beoordeelContrast, beoordeelToegankelijkheid, combineerPaginas, bouwVindbaarheid, detectHosting, parseRobots, metContrast, kennisStand, onderdelenUitAntwoord, wpSnapshot, wpStand, type WebProfiel } from '@qbicle/scanner';
import type { Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { withTransaction } from './db.ts';
import { PlatformError } from './errors.ts';
import { authorize } from './organizations.ts';

/**
 * Voorbeelddata voor het klantdashboard, zolang de scan-worker nog geen
 * resultaten opslaat. Alleen buiten productie en alleen als
 * QBICLE_DEMODATA=aan. Alles hangt aan het domein voorbeeldbedrijf.example
 * (.example is gereserveerd en bestaat nooit echt) en is te herkennen aan
 * source = 'demo'. Opnieuw vullen vervangt de vorige voorbeelddata.
 */

export const DEMO_DOMAIN = 'voorbeeldbedrijf.example';

export function demoDataAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== 'production' && env.QBICLE_DEMODATA === 'aan';
}

interface DemoAsset {
  key: string;
  type: string;
  value: string;
  visibility: 'primair' | 'subdomein' | 'alleen-ct' | null;
  exposure: 'internet' | 'cloud' | 'intern' | 'onbekend';
  managed?: 'ja' | 'nee' | 'onbekend';
  category?: string;
  days: number;
}

interface DemoFinding {
  asset: string;
  check: string;
  key: string;
  certainty: 'vastgesteld' | 'mogelijk' | 'onbekend';
  title: string;
  detail: string;
  days: number;
  resolvedDays?: number;
  cves?: string[];
  sources?: { name: string; url: string }[];
}

const D = DEMO_DOMAIN;

const ASSETS: DemoAsset[] = [
  { key: 'domein', type: 'domein', value: D, visibility: 'primair', exposure: 'internet', days: 84 },
  { key: 'www', type: 'website', value: `https://www.${D}`, visibility: 'primair', exposure: 'internet', days: 84 },
  { key: 'cert', type: 'certificaat', value: `www.${D}`, visibility: 'primair', exposure: 'internet', days: 84 },
  { key: 'mail', type: 'mailserver', value: 'voorbeeldbedrijf-example.mail.protection.outlook.com', visibility: 'primair', exposure: 'internet', days: 84 },
  { key: 'shop-sub', type: 'subdomein', value: `webshop.${D}`, visibility: 'subdomein', exposure: 'internet', days: 84 },
  { key: 'shop', type: 'website', value: `https://webshop.${D}`, visibility: 'subdomein', exposure: 'internet', days: 84 },
  { key: 'nieuws', type: 'website', value: `https://nieuws.${D}`, visibility: 'subdomein', exposure: 'internet', days: 30 },
  { key: 'oud', type: 'subdomein', value: `oud.${D}`, visibility: 'alleen-ct', exposure: 'internet', days: 84 },
  { key: 'vpn', type: 'host', value: `vpn.${D}`, visibility: 'subdomein', exposure: 'internet', category: 'firewall', days: 70 },
  { key: 'm365', type: 'cloudresource', value: `Microsoft 365 (${D})`, visibility: null, exposure: 'cloud', managed: 'ja', days: 56 },
  { key: 'admin', type: 'account', value: `beheer@${D}`, visibility: null, exposure: 'cloud', managed: 'ja', days: 56 },
  { key: 'modem', type: 'netwerkapparaat', value: 'KPN Box 12 (modem)', visibility: null, exposure: 'internet', managed: 'nee', category: 'router', days: 42 },
  { key: 'deco', type: 'netwerkapparaat', value: 'TP-Link Deco X20 (wifi)', visibility: null, exposure: 'intern', managed: 'nee', category: 'accesspoint', days: 42 },
  { key: 'nas', type: 'apparaat', value: 'Synology NAS DS218', visibility: null, exposure: 'intern', managed: 'nee', category: 'nas', days: 42 },
  { key: 'printer', type: 'apparaat', value: 'HP LaserJet Pro M404', visibility: null, exposure: 'intern', managed: 'nee', category: 'printer', days: 42 },
  { key: 'laptop', type: 'apparaat', value: 'Laptop receptie (Windows 11)', visibility: null, exposure: 'intern', managed: 'ja', category: 'laptop', days: 42 },
];

const RFC_SPF = { name: 'RFC 7208 (SPF)', url: 'https://www.rfc-editor.org/rfc/rfc7208' };
const RFC_DMARC = { name: 'RFC 7489 (DMARC)', url: 'https://www.rfc-editor.org/rfc/rfc7489' };
const FORUM_DMARC = { name: 'Forum Standaardisatie: DMARC', url: 'https://www.forumstandaardisatie.nl/open-standaarden/dmarc' };
const INTERNET_NL = { name: 'Internet.nl', url: 'https://internet.nl/' };

const FINDINGS: DemoFinding[] = [
  {
    asset: 'domein', check: 'dmarc', key: 'dmarc.missing', certainty: 'vastgesteld', days: 84, resolvedDays: 20,
    title: 'DMARC staat niet aan', detail: `Er staat geen DMARC-record op _dmarc.${D}.`, sources: [RFC_DMARC, FORUM_DMARC],
  },
  {
    asset: 'domein', check: 'dmarc', key: 'dmarc.p_none', certainty: 'vastgesteld', days: 20,
    title: 'DMARC staat aan, maar houdt nepmail nog niet tegen',
    detail: `Het DMARC-record op _dmarc.${D} heeft p=none. Ontvangers leveren nepmail uit jouw naam dan nog gewoon af.`,
    sources: [RFC_DMARC, FORUM_DMARC],
  },
  {
    asset: 'domein', check: 'spf', key: 'spf.neutral_all', certainty: 'vastgesteld', days: 84, resolvedDays: 9,
    title: 'De SPF-instelling eindigt met ?all',
    detail: `Het SPF-record van ${D} eindigt met ?all. Daarmee zeg je ontvangers niet wat ze moeten doen met mail van andere servers.`,
    sources: [RFC_SPF, INTERNET_NL],
  },
  {
    asset: 'domein', check: 'dnssec', key: 'dnssec.missing', certainty: 'vastgesteld', days: 84,
    title: 'DNSSEC staat niet aan', detail: `${D} is niet ondertekend met DNSSEC.`, sources: [INTERNET_NL],
  },
  {
    asset: 'domein', check: 'caa', key: 'caa.missing', certainty: 'vastgesteld', days: 84,
    title: 'Niet vastgelegd wie certificaten mag uitgeven', detail: `Er staat geen CAA-record op ${D}.`,
    sources: [{ name: 'RFC 8659 (CAA)', url: 'https://www.rfc-editor.org/rfc/rfc8659' }],
  },
  {
    asset: 'cert', check: 'tls', key: 'cert.expires_14d', certainty: 'vastgesteld', days: 4,
    title: 'Het certificaat verloopt binnen 14 dagen',
    detail: `Het certificaat van www.${D} verloopt over 10 dagen. Het lijkt niet automatisch te worden verlengd.`,
  },
  {
    asset: 'www', check: 'headers', key: 'web.hsts_missing', certainty: 'vastgesteld', days: 84, resolvedDays: 35,
    title: 'De website dwingt geen beveiligde verbinding af (HSTS)', detail: `https://www.${D} stuurt geen Strict-Transport-Security mee.`,
    sources: [{ name: 'MDN: Strict-Transport-Security', url: 'https://developer.mozilla.org/docs/Web/HTTP/Headers/Strict-Transport-Security' }],
  },
  {
    asset: 'www', check: 'headers', key: 'web.csp_missing', certainty: 'vastgesteld', days: 84,
    title: 'Geen Content-Security-Policy op de website', detail: `https://www.${D} stuurt geen Content-Security-Policy mee.`,
    sources: [{ name: 'MDN: Content-Security-Policy', url: 'https://developer.mozilla.org/docs/Web/HTTP/CSP' }],
  },
  {
    asset: 'www', check: 'securitytxt', key: 'web.securitytxt_missing', certainty: 'vastgesteld', days: 84,
    title: 'Geen security.txt', detail: `Op https://www.${D}/.well-known/security.txt staat niets. Onderzoekers weten zo niet waar ze een lek kunnen melden.`,
    sources: [{ name: 'RFC 9116 (security.txt)', url: 'https://www.rfc-editor.org/rfc/rfc9116' }],
  },
  {
    asset: 'shop', check: 'https', key: 'web.no_https_redirect', certainty: 'vastgesteld', days: 84, resolvedDays: 13,
    title: 'De webshop opent ook zonder beveiligde verbinding', detail: `http://webshop.${D} stuurt niet door naar https.`,
  },
  {
    asset: 'www', check: 'web.software', key: 'web.software_update_achter', certainty: 'mogelijk', days: 21,
    title: 'WordPress 6.8.2 mist beschikbare updates',
    detail: `De website meldt WordPress 6.8.2 (waarschijnlijk) (versienummer achter de WordPress-bestanden). Reeks 6.8 wordt nog ondersteund, maar de nieuwste versie daarin is 6.8.13. Die updates bevatten vaak beveiligingsfixes.`,
    sources: [{ name: 'endoflife.date', url: 'https://endoflife.date/wordpress' }],
  },
  {
    asset: 'shop', check: 'software', key: 'web.server_einde_ondersteuning', certainty: 'vastgesteld', days: 84,
    title: 'De webshop draait op PHP 7.4, dat geen updates meer krijgt',
    detail: `De server van webshop.${D} meldt X-Powered-By: PHP/7.4.33. PHP 7.4 krijgt sinds 28 november 2022 geen beveiligingsupdates meer.`,
    sources: [
      { name: 'php.net: ondersteunde versies', url: 'https://www.php.net/supported-versions.php' },
      { name: 'endoflife.date: PHP', url: 'https://endoflife.date/php' },
    ],
  },
  {
    asset: 'vpn', check: 'software', key: 'netwerkapparaat.kwetsbaarheid', certainty: 'mogelijk', days: 70, cves: ['CVE-2024-21762'],
    title: 'De VPN-toegang is mogelijk kwetsbaar (FortiGate SSL-VPN)',
    detail: `vpn.${D} toont het inlogscherm van een FortiGate SSL-VPN. De precieze versie zien we niet; oudere versies hebben een lek dat actief wordt misbruikt.`,
    sources: [{ name: 'Fortinet PSIRT FG-IR-24-015', url: 'https://www.fortiguard.com/psirt/FG-IR-24-015' }],
  },
  {
    asset: 'admin', check: 'm365', key: 'account.admin_zonder_mfa', certainty: 'vastgesteld', days: 56, resolvedDays: 6,
    title: 'Een beheerdersaccount heeft geen tweestapsverificatie',
    detail: `Het account beheer@${D} is globale beheerder in Microsoft 365 en logde in zonder tweede stap.`,
    sources: [{ name: 'Microsoft: MFA voor beheerders', url: 'https://learn.microsoft.com/entra/identity/authentication/concept-mfa-howitworks' }],
  },
  {
    asset: 'modem', check: 'router', key: 'netwerkapparaat.upnp_aan', certainty: 'vastgesteld', days: 42,
    title: 'UPnP staat aan op de modem', detail: 'Apparaten in het netwerk kunnen zelf poorten naar internet openzetten via de KPN Box.',
  },
  {
    asset: 'modem', check: 'router', key: 'apparaat.beheerpoort_open_naar_internet', certainty: 'vastgesteld', days: 42, resolvedDays: 27,
    title: 'De beheerpagina van de NAS was vanaf internet bereikbaar',
    detail: 'De KPN Box stuurde poort 5001 door naar de Synology NAS. Die regel is inmiddels verwijderd.',
  },
  {
    asset: 'deco', check: 'router', key: 'netwerkapparaat.update_beschikbaar', certainty: 'vastgesteld', days: 42,
    title: 'Er is een firmware-update voor de wifi', detail: 'De Deco X20 draait niet de nieuwste firmware van TP-Link.',
  },
  {
    asset: 'nas', check: 'inventaris', key: 'apparaat.einde_ondersteuning', certainty: 'mogelijk', days: 42,
    title: 'De NAS krijgt mogelijk geen updates meer',
    detail: 'De NAS meldt DSM 6.2. Synology levert voor DSM 6.2 geen beveiligingsupdates meer.',
    sources: [{ name: 'Synology: productondersteuning', url: 'https://www.synology.com/products/status' }],
  },
  {
    asset: 'printer', check: 'inventaris', key: 'apparaat.onbeheerd', certainty: 'onbekend', days: 42,
    title: 'We weten niet wie de printer bijhoudt', detail: 'De printer staat niet in een beheersysteem. Of er updates op komen, kunnen we niet zien.',
  },
];

const VULNS = [{ cve: 'CVE-2024-21762', cvss: 9.8, kev: true }];

/** Nieuwste versie van Yoast SEO uit de WordPress.org-gegevens, zodat die in de voorbeelddata "Actueel" is. */
const YOAST_NIEUWSTE = wpSnapshot()?.plugins['wordpress-seo']?.versie ?? '26.4';

/**
 * Wat de Qbicle-plug-in voor WordPress zou doorgeven voor de voorbeeldwebsite (de plug-in is nog in ontwikkeling).
 * "Voorbeeld Galerij" en het lek daarin zijn verzonnen, zodat het scherm laat zien hoe een bekend lek eruitziet.
 */
/** Voorbeeld: aantallen per jaar terug (index 0 = dit jaar), gelijk verdeeld over de maanden tot nu. */
function demoMaanden(perJaarTerug: number[]): Record<string, number> {
  const nu = new Date();
  const uit: Record<string, number> = {};
  perJaarTerug.forEach((n, i) => {
    const jaar = nu.getUTCFullYear() - i;
    const maanden = i === 0 ? nu.getUTCMonth() + 1 : 12;
    for (let m = 1; m <= maanden; m++) {
      const v = Math.floor(n / maanden) + (m <= n % maanden ? 1 : 0);
      if (v) uit[`${jaar}-${String(m).padStart(2, '0')}`] = v;
    }
  });
  return uit;
}

const somPerJaar = (perMaand: Record<string, number>) => {
  const uit: Record<string, number> = {};
  for (const [m, n] of Object.entries(perMaand)) uit[m.slice(0, 4)] = (uit[m.slice(0, 4)] ?? 0) + n;
  return uit;
};
const eersteDag = (perMaand: Record<string, number>) => `${Object.keys(perMaand).sort()[0]}-03`;

function demoBron(bron: PgBronKey, perJaarTerug: number[], extra: Partial<PgBronIn> = {}): PgBronIn {
  const perMaand = demoMaanden(perJaarTerug);
  return { bron, perJaar: somPerJaar(perMaand), perMaand, oudste: eersteDag(perMaand), ...extra };
}

function demoFormulieren(bron: PgBronKey, forms: { id: string; naam: string; pagina?: string; perJaarTerug: number[] }[]): PgBronIn {
  const formulieren = forms.map((f) => {
    const perMaand = demoMaanden(f.perJaarTerug);
    return { id: f.id, naam: f.naam, ...(f.pagina ? { pagina: f.pagina } : {}), perMaand, oudste: eersteDag(perMaand) };
  });
  const alles: Record<string, number> = {};
  for (const f of formulieren) for (const [m, n] of Object.entries(f.perMaand)) alles[m] = (alles[m] ?? 0) + n;
  return { bron, perJaar: somPerJaar(alles), perMaand: alles, oudste: eersteDag(alles), formulieren };
}

export function demoWpInventaris(site: string, now = new Date()): WpInventaris {
  const dagenTerug = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
  return {
    persoonsgegevens: {
      bronnen: [
        demoFormulieren('elementor', [
          { id: '3f9a2c1', naam: 'Contactformulier', pagina: 'Contact', perJaarTerug: [120, 140, 95] },
          { id: '7b21e04', naam: 'Sollicitatie', pagina: 'Werken bij', perJaarTerug: [40, 26, 0] },
          { id: 'c04d9aa', naam: 'Offerte aanvragen', pagina: 'Offerte', perJaarTerug: [50, 20, 0] },
        ]),
        demoFormulieren('flamingo', [{ id: '12', naam: 'Contact (oud)', perJaarTerug: [0, 0, 0, 97, 88, 71, 40, 22] }]),
        demoFormulieren('eigen', [{ id: 'offertes_oud', naam: 'wp_offertes_oud', pagina: 'gevonden in de database · kolommen: e-mail, naam, telefoon', perJaarTerug: [0, 0, 0, 60, 45] }]),
        demoBron('wpmailsmtp', [900, 300]),
        demoBron('mailpoet', [140, 210, 180, 90], { perMaand: demoMaanden([4, 22, 31, 18]) }),
        demoBron('woocommerce', [412, 530, 488, 301, 260, 199, 140, 96, 41], { opschonen: null }),
        demoBron('gebruikers', [88, 120, 104, 77, 60, 31]),
        demoBron('reacties', [3, 12, 25, 48, 30, 16, 9]),
      ],
    },
    versie: 1,
    site,
    voorbeeld: true,
    wordpress: '6.8.2',
    php: '8.1.31',
    database: { soort: 'MariaDB', versie: '10.6.20' },
    server: { webserver: 'nginx', webserverVersie: '1.18.0', os: 'ubuntu', osVersie: '22.04', openssl: '3.0.2' },
    autoUpdatesKern: false,
    plugins: [
      { slug: 'woocommerce', naam: 'WooCommerce', versie: '9.8.5', actief: true },
      { slug: 'contact-form-7', naam: 'Contact Form 7', versie: '6.0.6', actief: true },
      { slug: 'elementor', naam: 'Elementor', versie: '3.28.0', actief: true },
      { slug: 'elementor-pro', naam: 'Elementor Pro', versie: '3.30.0', actief: true, update: '3.33.0' },
      { slug: 'wordpress-seo', naam: 'Yoast SEO', versie: YOAST_NIEUWSTE, actief: true, autoUpdate: true },
      { slug: 'voorbeeld-galerij', naam: 'Voorbeeld Galerij', versie: '1.2.0', actief: false },
      { slug: 'updraftplus', naam: 'UpdraftPlus', versie: '1.25.8', actief: true },
      { slug: 'complianz-gdpr', naam: 'Complianz', versie: '7.4.2', actief: true },
      { slug: 'wp-file-manager', naam: 'WP File Manager', versie: '8.0.2', actief: false },
    ],
    signalen: {
      versie: 1,
      instellingen: { registratieOpen: false, standaardRol: 'subscriber', debugZichtbaar: false, bestandseditor: true, beheerders: 4, gebruikerAdmin: false },
      tweestap: { plugins: [], beheerders: 4, beheerdersMet: 0 },
      avg: { open: 1, ouderDan30Dagen: 1, oudste: dagenTerug(41) },
      vindbaarheid: { zoekmachinesToegestaan: true, botBezoeken: { Googlebot: dagenTerug(1), Bingbot: dagenTerug(3) }, paginacache: false },
      privacy: { ingesteld: true, gepubliceerd: true, bijgewerkt: '2025-09-14T10:00:00.000Z' },
      backup: {
        bronnen: [{ plugin: 'updraftplus', laatste: dagenTerug(1), gelukt: true, extern: true }],
        bestanden: [{ plek: 'updraft', aantal: 6, openbaar: false }],
      },
    },
    themas: [
      { slug: 'astra', naam: 'Astra', versie: '4.11.1', actief: true },
      { slug: 'twentytwentyfour', naam: 'Twenty Twenty-Four', versie: '1.3', actief: false },
    ],
    lekken: [
      {
        soort: 'plugin',
        slug: 'voorbeeld-galerij',
        id: 'VOORBEELD-2026-001',
        titel: 'Iedereen kan zonder in te loggen bestanden uploaden',
        opgelostIn: '1.2.4',
        bron: { name: 'Voorbeeld: lekbron volgt (Wordfence, WPScan of Patchstack)', url: 'https://www.wordfence.com/threat-intel/' },
      },
    ],
  };
}

/** Wat de voorbeeldwebsites laten zien, zodat het profiel "Software en server" met de echte herkenning wordt gevuld. */
const DEMO_SITES: { asset: string; ptr: string; headers: Record<string, string>; setCookies?: string[]; body: string; tls: string; ok: Record<string, boolean | null> }[] = [
  {
    asset: 'www',
    ptr: 'web0042.transip.net',
    headers: { server: 'nginx', link: '<https://www.voorbeeldbedrijf.example/wp-json/>; rel="https://api.w.org/"' },
    body: [
      '<link rel="stylesheet" href="/wp-includes/css/dist/block-library/style.min.css?ver=6.8.2">',
      '<script src="/wp-includes/js/wp-emoji-release.min.js?ver=6.8.2"></script>',
      '<script src="/wp-includes/js/jquery/jquery.min.js?ver=3.7.1"></script>',
      '<link rel="stylesheet" href="/wp-content/plugins/woocommerce/assets/css/woocommerce.css?ver=9.8.5">',
      '<script src="/wp-content/plugins/contact-form-7/includes/js/index.js?ver=6.0.6"></script>',
      '<link rel="stylesheet" href="/wp-content/plugins/elementor/assets/css/frontend.min.css?ver=6.8.2">',
      '<link rel="stylesheet" href="/wp-content/themes/astra/style.css?ver=4.11.1">',
      // Betaalde plug-in (niet op WordPress.org): "niet te beoordelen".
      '<link rel="stylesheet" href="/wp-content/plugins/elementor-pro/assets/css/frontend.min.css?ver=3.30.0">',
      // Bijgewerkte plug-in: krijgt bij het vullen de nieuwste versie uit de WordPress.org-gegevens.
      `<script src="/wp-content/plugins/wordpress-seo/js/dist/index.js?ver=${YOAST_NIEUWSTE}"></script>`,
    ].join('\n'),
    tls: 'TLSv1.3',
    ok: { https: true, hsts: true, csp: false, framing: true, xcto: true, referrer: true, versies: true, cookies: true, securitytxt: false },
  },
  {
    asset: 'shop',
    ptr: 'static.88.198.12.34.clients.your-server.de',
    headers: { server: 'Apache/2.4.58', 'x-powered-by': 'PHP/7.4.33' },
    setCookies: ['PHPSESSID=demo; Secure; HttpOnly'],
    body: '<script src="https://code.jquery.com/jquery-1.12.4.min.js"></script>',
    tls: 'TLSv1.2',
    ok: { https: true, hsts: false, csp: false, framing: false, xcto: false, referrer: false, versies: false, cookies: true, securitytxt: false },
  },
  {
    // Websiteplatform: Wix werkt alles zelf bij (label "Wix", geen updates voor de klant).
    asset: 'nieuws',
    ptr: 'unalocated.63.wixsite.com',
    headers: { server: 'Pepyaka', 'x-wix-request-id': 'demo' },
    body: '<img src="https://static.wixstatic.com/media/voorbeeld.jpg">',
    tls: 'TLSv1.3',
    ok: { https: true, hsts: true, csp: false, framing: true, xcto: true, referrer: true, versies: true, cookies: true, securitytxt: false },
  },
];

/**
 * Voorbeeldpagina's voor de toegankelijkheidscheck: www heeft een paar punten, shop veel,
 * nieuws (Wix) wordt pas in de browser opgebouwd en is dus eerlijk "niet gecontroleerd".
 */
const DEMO_A11Y_HTML: Record<string, string> = {
  www: `<!doctype html><html lang="nl"><head><title>Voorbeeldbedrijf | Installatietechniek</title>
<meta name="viewport" content="width=device-width, initial-scale=1"></head><body>
<header><a href="/"><img src="/wp-content/uploads/logo.png" alt="Voorbeeldbedrijf"></a>
<nav><a href="/diensten">Diensten</a> <a href="/over-ons">Over ons</a> <a href="/contact">Contact</a></nav>
<a href="https://www.linkedin.com/company/voorbeeldbedrijf"><i class="fab fa-linkedin"></i></a></header>
<main><h1>Duurzame installaties voor je bedrijf</h1><p>Wij ontwerpen, plaatsen en onderhouden warmtepompen en zonnepanelen voor bedrijven in de regio.</p>
<img src="/wp-content/uploads/2026/05/team-op-dak.jpg"><img src="/wp-content/uploads/2026/04/warmtepomp.jpg">
<h2>Onze diensten</h2><p>Advies, installatie en onderhoud.</p><h2>Contact</h2>
<form><label for="naam">Naam</label><input id="naam" name="naam"><input type="email" name="email" placeholder="Je e-mailadres"><button type="submit">Verstuur</button></form>
</main><footer><a href="/privacy">Privacyverklaring</a></footer></body></html>`,
  shop: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"></head><body>
<div class="logo"><img src="/img/logo.png"></div><button><span class="icon-cart"></span></button>
<h3>Aanbiedingen</h3><p>Bekijk onze nieuwste producten met hoge kortingen deze week in de webwinkel.</p>
<img src="/img/product-1.jpg"><img src="/img/product-2.jpg"><img src="/img/product-3.jpg">
<form><input type="search" name="q" placeholder="Zoeken"></form>
<iframe src="https://www.google.com/maps/embed?pb=x"></iframe></body></html>`,
  nieuws: '<!doctype html><html lang="nl"><head><title>Nieuws</title></head><body><div id="SITE_CONTAINER"></div><script src="https://static.parastorage.com/x.js"></script></body></html>',
};

/**
 * Vindbaarheid voor zoekmachines en AI in de voorbeelddata: www is in orde maar weert AI-training,
 * de webshop heeft nog de blokkade van tijdens het bouwen (robots.txt en noindex) en een kapotte
 * sitemap, nieuws is helemaal in orde.
 */
export function demoVindbaarheid(asset: string, value: string) {
  const host = new URL(value).hostname;
  const basis = { website: value, host, orgDomain: D, pagina: `${value}/` };
  if (asset === 'www') {
    return bouwVindbaarheid({
      ...basis,
      robots: { soort: 'gelezen', robots: parseRobots(`User-agent: *\nDisallow: /wp-admin/\n\nUser-agent: GPTBot\nUser-agent: CCBot\nUser-agent: Google-Extended\nDisallow: /\n\nSitemap: ${value}/sitemap_index.xml\n`) },
      signalen: { noindex: [], canonical: `${value}/` },
      sitemaps: [{ url: `${value}/sitemap_index.xml`, opgegeven: true, stand: 'ok', status: 200 }],
    });
  }
  if (asset === 'shop') {
    return bouwVindbaarheid({
      ...basis,
      robots: { soort: 'gelezen', robots: parseRobots(`User-agent: *\nDisallow: /\n\nSitemap: ${value}/sitemap.xml\n`) },
      signalen: { noindex: [{ voor: 'iedereen', waar: 'pagina', tekst: '<meta name="robots" content="noindex, nofollow">' }], canonical: 'https://test.webbouwer-voorbeeld.example/' },
      sitemaps: [{ url: `${value}/sitemap.xml`, opgegeven: true, stand: 'fout', status: 404 }],
    });
  }
  if (asset === 'nieuws') {
    return bouwVindbaarheid({ ...basis, robots: { soort: 'geen', status: 404 }, signalen: { noindex: [] }, sitemaps: [] });
  }
  return null;
}

/** Extra pagina's voor de demo van www: contact met een offerteformulier, diensten, over ons; privacy gaf een fout. */
const DEMO_A11Y_SUB: Record<string, Record<string, string>> = {
  www: {
    '/contact': `<!doctype html><html lang="nl"><head><title>Contact | Voorbeeldbedrijf</title></head><body>
<header><a href="/"><img src="/wp-content/uploads/logo.png" alt="Voorbeeldbedrijf"></a></header>
<main><h1>Contact</h1><p>Bel ons op werkdagen of vraag hieronder een vrijblijvende offerte aan. We reageren binnen één werkdag.</p>
<h2>Offerte aanvragen</h2><form aria-label="Offerteformulier"><input name="bedrijfsnaam" placeholder="Bedrijfsnaam"><input type="tel" name="telefoon" placeholder="Telefoonnummer">
<textarea name="omschrijving" placeholder="Wat wil je laten doen?"></textarea><button type="submit">Vraag offerte aan</button></form>
<h4>Route</h4><iframe src="https://www.google.com/maps/embed?pb=y"></iframe><img src="/wp-content/uploads/2026/03/kantoor.jpg"></main></body></html>`,
    '/diensten': `<!doctype html><html lang="nl"><head><title>Diensten | Voorbeeldbedrijf</title></head><body>
<main><h1>Onze diensten</h1><p>Van advies tot onderhoud: wij regelen warmtepompen, zonnepanelen en laadpalen voor je bedrijf.</p>
<h2>Warmtepompen</h2><img src="/wp-content/uploads/2026/02/warmtepomp-buiten.jpg"><h2>Zonnepanelen</h2><img src="/wp-content/uploads/2026/02/zonnepanelen.jpg" alt="Zonnepanelen op een bedrijfsdak">
<h2>Laadpalen</h2><img src="/wp-content/uploads/2026/02/laadpaal.jpg"><img src="/wp-content/uploads/2026/02/laadpaal-2.jpg"></main></body></html>`,
    '/over-ons': `<!doctype html><html lang="nl"><head><title>Over ons | Voorbeeldbedrijf</title></head><body>
<main><h1>Over ons</h1><p>Sinds 1998 werken onze vakmensen aan duurzame installaties in de regio. We zijn erkend installateur.</p>
<h2>Ons team</h2><img src="/wp-content/uploads/2026/01/team.jpg" alt="Het team voor de bedrijfsbus"></main></body></html>`,
  },
};

export function demoToegankelijkheid(asset: string, value: string) {
  const html = DEMO_A11Y_HTML[asset];
  if (!html) return null;
  const voor = beoordeelToegankelijkheid(html, { website: value, pagina: `${value}/` });
  const sub = DEMO_A11Y_SUB[asset];
  const r = sub
    ? combineerPaginas(voor, [
        ...Object.entries(sub).map(([pad, h]) => beoordeelToegankelijkheid(h, { website: value, pagina: `${value}${pad}` })),
        { url: `${value}/privacy`, beoordeeld: false, reden: 'De website gaf foutcode 500 in plaats van de pagina.' },
      ])
    : voor;
  // Contrast zoals de browser het zou meten: www licht grijs in de voettekst, shop witte knoppen op lichtgroen.
  const zw = (h: string) => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16), a: 1 });
  const w = (tekst: string, element: string, fg: string, bg: string | null, px = 16, vet = false) => ({ tekst, element, voorgrond: zw(fg), achtergrond: bg ? zw(bg) : null, px, vet, ...(bg ? {} : { reden: 'afbeelding' as const }) });
  const metingen: Record<string, Parameters<typeof beoordeelContrast>[0]> = {
    www: [
      w('Duurzame installaties voor je bedrijf', 'h1', '#1d3b4f', '#ffffff', 40, true),
      w('Wij ontwerpen, plaatsen en onderhouden', 'p', '#333333', '#ffffff'),
      w('Privacyverklaring', 'a.footer-link', '#9a9a9a', '#ffffff', 14),
      w('© 2026 Voorbeeldbedrijf', 'p.copyright', '#9a9a9a', '#ffffff', 14),
      w('Diensten', 'a.menu', '#1d3b4f', '#ffffff'),
      w('Onze vakmensen aan het werk', 'p.hero-tekst', '#ffffff', null, 28),
    ],
    shop: [
      w('Aanbiedingen', 'h3', '#222222', '#ffffff', 19, true),
      w('In winkelwagen', 'button.btn-koop', '#ffffff', '#7ac143', 15, true),
      w('In winkelwagen', 'button.btn-koop', '#ffffff', '#7ac143', 15, true),
      w('Bekijk onze nieuwste producten', 'p', '#777777', '#f5f5f5'),
    ],
  };
  return metingen[asset] ? metContrast(r, beoordeelContrast(metingen[asset]!)) : r;
}

const MAATREGEL_LABELS: Record<string, { label: string; uitleg: string }> = {
  ...MAATREGEL_TEKST,
  ...Object.fromEntries(HEADER_MAATREGELEN.map((m) => [m.key, { label: m.label, uitleg: m.uitleg }])),
};

function platformVan(onderdelen: WebProfiel['onderdelen']): { naam: string; categorie: 'platform' | 'cdn' } | null {
  const o = onderdelen.find((x) => x.categorie === 'platform');
  return o ? { naam: o.naam, categorie: 'platform' } : null;
}

export function demoWebProfiel(site: (typeof DEMO_SITES)[number], value: string, now: Date): WebProfiel {
  const onderdelen = onderdelenUitAntwoord({ url: `${value}/`, status: 200, headers: site.headers, setCookies: site.setCookies ?? [], body: site.body }, now);
  return {
    versie: 1,
    website: value,
    kennisStand: kennisStand(),
    wpStand: wpStand(),
    onderdelen,
    maatregelen: [
      ...Object.entries(site.ok).map(([key, ok]) => ({ key, ...MAATREGEL_LABELS[key]!, ok })),
      { key: 'tls', label: `${MAATREGEL_TEKST.tls!.label} (${site.tls.replace('TLSv', 'TLS ')})`, uitleg: MAATREGEL_TEKST.tls!.uitleg, ok: true },
    ],
    tls: site.tls,
    achterCdn: false,
    hosting: detectHosting({ cnames: [], ptrs: [site.ptr], platform: platformVan(onderdelen) }),
  };
}

/**
 * Plug-ins en thema's die achterlopen, zoals de scanner ze meldt (één bevinding per website).
 * Uit het profiel afgeleid, zodat het klopt met de WordPress.org-gegevens van dit moment.
 */
export function pluginBevinding(asset: string, website: string, profiel: WebProfiel): DemoFinding | null {
  const achter = profiel.onderdelen.filter((o) => (o.categorie === 'plugin' || o.categorie === 'thema') && o.status === 'achter');
  if (!achter.length) return null;
  const host = new URL(website).hostname;
  const een = achter[0]!;
  return {
    asset,
    check: 'web.software',
    key: 'web.plugin_update_achter',
    certainty: 'mogelijk',
    days: 14,
    title:
      achter.length === 1
        ? `${een.categorie === 'thema' ? 'Thema' : 'Plug-in'} ${een.naam} heeft een nieuwere versie`
        : `${achter.length} plug-ins of thema's hebben een nieuwere versie`,
    detail: `Op ${host} zien we WordPress-onderdelen met een oudere versie dan op WordPress.org: ${achter
      .map((o) => `${o.naam} ${o.versie} (nieuwste ${o.nieuwste})`)
      .join('; ')}. Updates dichten vaak lekken. De versie lezen we af uit de adressen van de bestanden (?ver=); dat is meestal, maar niet altijd, de echte versie.`,
    sources: achter.slice(0, 5).flatMap((o) => o.bronnen.filter((b) => b.name === 'WordPress.org')),
  };
}

/** Haalt alleen de voorbeelddata weg (voorbeeldbedrijf.example en alles wat erbij hoort); eigen domeinen blijven staan. */
export async function removeDemoData(p: Platform, actor: Actor & { userId: string }, organizationId: string): Promise<{ verwijderd: number }> {
  if (!demoDataAllowed()) throw new PlatformError('geen_toegang', 'Voorbeelddata staat hier uit.');
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  return withTransaction(p.pool, async (q) => {
    const r = await q.query(`DELETE FROM asset WHERE organization_id = $1 AND source = 'demo'`, [organizationId]);
    await q.query(`DELETE FROM domain WHERE organization_id = $1 AND name = $2`, [organizationId, DEMO_DOMAIN]);
    return { verwijderd: r.rowCount ?? 0 };
  });
}

export async function seedDemoData(p: Platform, actor: Actor & { userId: string }, organizationId: string, now = new Date()): Promise<{ assets: number; findings: number }> {
  if (!demoDataAllowed()) throw new PlatformError('geen_toegang', 'Voorbeelddata staat hier uit.');
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  const ago = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

  return withTransaction(p.pool, async (q) => {
    await q.query(`DELETE FROM asset WHERE organization_id = $1 AND source = 'demo'`, [organizationId]);
    await q.query(`DELETE FROM domain WHERE organization_id = $1 AND name = $2`, [organizationId, DEMO_DOMAIN]);

    const dom = await q.query<{ id: string }>(
      `INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_token, created_at)
       VALUES ($1, $2, $3, 'dns-txt', 'demo', $4) RETURNING id`,
      [organizationId, DEMO_DOMAIN, ago(84), ago(85)],
    );
    const domainId = dom.rows[0]!.id;

    const ids = new Map<string, string>();
    for (const a of ASSETS) {
      const r = await q.query<{ id: string }>(
        `INSERT INTO asset (organization_id, domain_id, type, value, source, visibility, exposure, managed, category, first_seen, last_seen)
         VALUES ($1, $2, $3, $4, 'demo', $5, $6, $7, $8, $9, $10) RETURNING id`,
        [organizationId, domainId, a.type, a.value, a.visibility, a.exposure, a.managed ?? 'onbekend', a.category ?? 'onbekend', ago(a.days), ago(1)],
      );
      ids.set(a.key, r.rows[0]!.id);
    }
    const nas = ids.get('nas')!;
    await q.query(`INSERT INTO component (asset_id, kind, vendor, product, version, eol_date) VALUES ($1, 'os', 'Synology', 'DSM', '6.2.4', $2)`, [nas, '2024-10-01']);
    await q.query(`INSERT INTO component (asset_id, kind, vendor, product, version) VALUES ($1, 'firmware', 'TP-Link', 'Deco X20 firmware', '1.1.6')`, [ids.get('deco')!]);
    await q.query(`INSERT INTO component (asset_id, kind, vendor, product, version, eol_date) VALUES ($1, 'software', 'PHP Group', 'PHP', '7.4.33', '2022-11-28')`, [ids.get('shop')!]);

    const extra: DemoFinding[] = [];
    for (const site of DEMO_SITES) {
      const a = ASSETS.find((x) => x.key === site.asset)!;
      const profiel = demoWebProfiel(site, a.value, now);
      await q.query(
        `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty) VALUES ($1, 'web.profiel', $2, $3, 'vastgesteld')`,
        [ids.get(site.asset)!, JSON.stringify(profiel), ago(1)],
      );
      const a11y = demoToegankelijkheid(site.asset, a.value);
      if (a11y) {
        await q.query(
          `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty) VALUES ($1, 'web.toegankelijkheid', $2, $3, 'vastgesteld')`,
          [ids.get(site.asset)!, JSON.stringify(a11y), ago(1)],
        );
      }
      const vb = demoVindbaarheid(site.asset, a.value);
      if (vb) {
        await q.query(
          `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty) VALUES ($1, 'web.vindbaarheid', $2, $3, 'vastgesteld')`,
          [ids.get(site.asset)!, JSON.stringify(vb), ago(1)],
        );
      }
      if (site.asset === 'www') {
        await q.query(
          `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty) VALUES ($1, 'wp.inventaris', $2, $3, 'vastgesteld')`,
          [ids.get(site.asset)!, JSON.stringify(demoWpInventaris(a.value)), ago(0)],
        );
      }
      const f = pluginBevinding(site.asset, a.value, profiel);
      if (f) extra.push(f);
    }

    for (const v of VULNS) {
      await q.query(`INSERT INTO vuln (cve_id, cvss, in_kev) VALUES ($1, $2, $3) ON CONFLICT (cve_id) DO NOTHING`, [v.cve, v.cvss, v.kev]);
    }
    for (const f of [...FINDINGS, ...extra]) {
      const assetId = ids.get(f.asset)!;
      const r = await q.query<{ id: string }>(
        `INSERT INTO finding (asset_id, check_key, finding_key, fingerprint, certainty, title, detail, sources, first_seen, last_seen, resolved_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
        [
          assetId, f.check, f.key, `demo:${organizationId}:${f.key}:${f.asset}`, f.certainty, f.title, f.detail,
          JSON.stringify(f.sources ?? []), ago(f.days), f.resolvedDays === undefined ? ago(1) : ago(f.resolvedDays),
          f.resolvedDays === undefined ? null : ago(f.resolvedDays),
        ],
      );
      for (const cve of f.cves ?? []) await q.query('INSERT INTO finding_vuln (finding_id, cve_id) VALUES ($1, $2)', [r.rows[0]!.id, cve]);
    }

    // Wekelijkse bewakingsscans; de laatste met uitkomsten per check voor de dekking.
    let last = '';
    // Elke week een controle, midden in de week van het verloop, behalve rond 60 dagen geleden: dan laat
    // het verloop zien hoe een week zonder controle eruitziet. De laatste is van gisteren.
    for (const days of [88, 81, 74, 67, 53, 46, 39, 32, 25, 18, 11, 1]) {
      const s = await q.query<{ id: string }>(
        `INSERT INTO scan (domain_id, trigger, status, max_level, scanner_version, created_at, started_at, finished_at)
         VALUES ($1, 'bewaking', 'klaar', 1, 'demo', $2, $2, $3) RETURNING id`,
        [domainId, ago(days), new Date(ago(days).getTime() + 4 * 60 * 1000)],
      );
      last = s.rows[0]!.id;
    }
    const checks: [string, string, string][] = [
      ['domein', 'spf', 'finding'], ['domein', 'dmarc', 'finding'], ['domein', 'dnssec', 'finding'], ['domein', 'caa', 'finding'],
      ['www', 'headers', 'finding'], ['www', 'https', 'ok'], ['www', 'securitytxt', 'finding'], ['cert', 'tls', 'finding'],
      ['shop', 'https', 'ok'], ['shop', 'software', 'finding'], ['shop', 'headers', 'ok'], ['mail', 'starttls', 'ok'],
      ['vpn', 'software', 'finding'], ['oud', 'dns', 'unknown'], ['vpn', 'tls', 'ok'],
    ];
    for (const [asset, check, outcome] of checks) {
      // Zoals de scanner het opschrijft, zodat het overzicht de einddatum van het certificaat kent.
      const geldigTot = new Date(ago(-71)).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' });
      const message = check === 'tls' && outcome === 'ok' ? `Geldig tot ${geldigTot}, uitgegeven door Let's Encrypt.` : null;
      await q.query(`INSERT INTO check_run (scan_id, asset_id, check_key, level, outcome, message) VALUES ($1, $2, $3, 0, $4, $5)`, [
        last,
        ids.get(asset)!,
        check,
        outcome,
        message,
      ]);
    }
    await q.query(
      `INSERT INTO audit_log (organization_id, actor, action, subject, detail, at) VALUES
         ($1, 'demo', 'domein.toegevoegd', $2, $3, $4),
         ($1, 'demo', 'domein.geverifieerd', $2, $3, $5)`,
      [organizationId, domainId, JSON.stringify({ domein: DEMO_DOMAIN }), ago(85), ago(84)],
    );
    return { assets: ASSETS.length, findings: FINDINGS.length + extra.length };
  });
}
