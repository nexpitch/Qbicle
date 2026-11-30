import type { WebProfiel } from '@qbicle/scanner';

/**
 * Op welk platform draait een website (WordPress, Wix, Shopify ...)? Eén label voor de
 * websitelijst en de kop van de websitepagina.
 *
 * Alleen uit wat de scan al zag (het webprofiel): niets gokken. Zien we niets, dan
 * "Platform onbekend"; is de website nog niet bekeken, dan zeggen we dat.
 */

export type PlatformBeheer =
  /** Het platform (Wix, Shopify ...) werkt de software zelf bij; de klant kan dat niet. */
  | 'platform'
  /** De klant of zijn webbouwer werkt de software bij (WordPress, Joomla ...). */
  | 'zelf';

export interface WebsitePlatform {
  status: 'herkend' | 'onbekend' | 'niet-bekeken';
  /** Bijvoorbeeld "WordPress" of "Wix"; leeg als niet herkend. */
  naam: string;
  /** "opgegeven": de klant heeft het zelf bevestigd of verbeterd; dat gaat voor op de herkenning. */
  zekerheid: 'zeker' | 'waarschijnlijk' | 'opgegeven' | null;
  beheer: PlatformBeheer | null;
  /** Korte toevoeging, bijvoorbeeld "webwinkel met WooCommerce" of "bij WP Engine". */
  extra: string | null;
  /** Waar we het aan zien, in gewone taal. */
  bron: string | null;
  /** Eén zin wat dit betekent voor updates. */
  updates: string;
}

const ONBEKEND: WebsitePlatform = {
  status: 'onbekend',
  naam: '',
  zekerheid: null,
  beheer: null,
  extra: null,
  bron: null,
  updates: 'We zien niet op welk platform de website draait. Dat is goed (minder informatie voor aanvallers), maar vraag je webbouwer wie de updates doet.',
};

const NIET_BEKEKEN: WebsitePlatform = {
  ...ONBEKEND,
  status: 'niet-bekeken',
  updates: 'We hebben deze website nog niet bekeken. Na de eerste scan zie je hier op welk platform hij draait.',
};

/** Eigen CMS/webwinkel op een server: de klant of webbouwer werkt bij. Volgorde = voorkeur. */
const EIGEN = ['cms', 'webwinkel'] as const;

/**
 * Wat de klant zelf over het platform zei ("Deze site draait op Wix. Klopt dat?").
 * Opgeslagen per website als asset_attribute 'web.platform_klant' (zekerheid 'opgegeven').
 */
export interface PlatformKeuze {
  /** Sleutel uit PLATFORM_KEUZES, of 'klopt' als de klant de herkenning bevestigde. */
  keuze: string;
  naam: string;
  /** Hostingtype voor de eigenaar per bevinding (zie ownerFor in de scanner). */
  soort: 'platform' | 'hosting' | 'cloud';
}

/** Keuzelijst bij "Klopt niet". Platforms uit het hostingtype-advies (27-11) plus hosting en eigen server. */
export const PLATFORM_KEUZES: { key: string; label: string; naam: string; soort: PlatformKeuze['soort'] }[] = [
  { key: 'wix', label: 'Wix', naam: 'Wix', soort: 'platform' },
  { key: 'squarespace', label: 'Squarespace', naam: 'Squarespace', soort: 'platform' },
  { key: 'shopify', label: 'Shopify', naam: 'Shopify', soort: 'platform' },
  { key: 'lightspeed', label: 'Lightspeed', naam: 'Lightspeed eCom', soort: 'platform' },
  { key: 'jimdo', label: 'Jimdo', naam: 'Jimdo', soort: 'platform' },
  { key: 'wordpress-com', label: 'WordPress.com (niet zelf gehost)', naam: 'WordPress.com', soort: 'platform' },
  { key: 'webflow', label: 'Webflow', naam: 'Webflow', soort: 'platform' },
  { key: 'hosting', label: 'Bij een hostingpartij, bijvoorbeeld WordPress bij Strato of TransIP', naam: 'een hostingpartij', soort: 'hosting' },
  { key: 'eigen-server', label: 'Op een eigen server of VPS', naam: 'een eigen server', soort: 'cloud' },
];

/** Leest de opgeslagen keuze; alles wat niet klopt telt als "geen keuze". */
export function platformKeuzeUit(v: unknown): PlatformKeuze | null {
  const o = v as Partial<PlatformKeuze> | null;
  if (!o || typeof o.keuze !== 'string' || typeof o.naam !== 'string' || !['platform', 'hosting', 'cloud'].includes(String(o.soort))) return null;
  return { keuze: o.keuze, naam: o.naam.slice(0, 100), soort: o.soort as PlatformKeuze['soort'] };
}

/** Hostingtype voor de eigenaar per bevinding: de keuze van de klant gaat voor op de herkenning. */
export function effectiveHosting(
  p: Pick<WebProfiel, 'hosting'> | null | undefined,
  keuze: PlatformKeuze | null | undefined,
): { naam: string; soort: string } | null {
  if (keuze) return { naam: keuze.naam, soort: keuze.soort };
  return p?.hosting ? { naam: p.hosting.naam, soort: p.hosting.soort } : null;
}

export function websitePlatform(
  p: Pick<WebProfiel, 'onderdelen' | 'hosting'> | null | undefined,
  keuze?: PlatformKeuze | null,
): WebsitePlatform {
  if (keuze) return opgegeven(herkenningVan(p), keuze);
  return herkenningVan(p);
}

/** Wat de klant opgaf, met wat we zelf zagen waar dat past (bijv. WordPress bij een hostingpartij). */
function opgegeven(auto: WebsitePlatform, k: PlatformKeuze): WebsitePlatform {
  if (k.soort === 'platform') {
    return {
      status: 'herkend',
      naam: k.naam,
      zekerheid: 'opgegeven',
      beheer: 'platform',
      extra: null,
      bron: 'door jou opgegeven',
      updates: `${k.naam} werkt de software en de beveiligingsupdates zelf bij; daar heb je geen invloed op en hoef je niets aan te doen. Wat wel bij jou ligt: wie er mag inloggen (zet tweestapsverificatie aan) en de apps of koppelingen die je toevoegt.`,
    };
  }
  const waar = k.soort === 'cloud' ? 'op een eigen server' : 'bij een hostingpartij';
  if (auto.status === 'herkend' && auto.beheer === 'zelf') {
    return { ...auto, zekerheid: 'opgegeven', extra: [auto.extra, waar].filter(Boolean).join(', '), bron: 'door jou opgegeven' };
  }
  return {
    status: 'herkend',
    naam: k.soort === 'cloud' ? 'Eigen server' : 'Hostingpartij',
    zekerheid: 'opgegeven',
    beheer: 'zelf',
    extra: null,
    bron: 'door jou opgegeven',
    updates:
      k.soort === 'cloud'
        ? 'Op een eigen server regelt je IT-partner of webbouwer de updates van het besturingssysteem, de webserver en de website zelf. Vraag na wie dat doet.'
        : 'De hostingpartij beheert de server. De website zelf (CMS, plug-ins, thema) werk jij of je webbouwer bij.',
  };
}

export function herkenningVan(p: Pick<WebProfiel, 'onderdelen' | 'hosting'> | null | undefined): WebsitePlatform {
  if (!p) return NIET_BEKEKEN;
  const onderdelen = Array.isArray(p.onderdelen) ? p.onderdelen : [];

  // 1. Websiteplatform (Wix, Squarespace, Shopify, Webflow, Lightspeed, Jimdo): de partij werkt alles bij.
  const plat = onderdelen.find((o) => o.categorie === 'platform');
  const host = p.hosting ?? null;
  if (plat || host?.soort === 'platform') {
    const naam = plat?.naam ?? host!.naam;
    const zeker = plat?.productZekerheid === 'zeker' || host?.zekerheid === 'zeker';
    return {
      status: 'herkend',
      naam,
      zekerheid: zeker ? 'zeker' : 'waarschijnlijk',
      beheer: 'platform',
      extra: null,
      bron: plat?.bron ?? host?.bron ?? null,
      updates: `${naam} werkt de software en de beveiligingsupdates zelf bij; daar heb je geen invloed op en hoef je niets aan te doen. Wat wel bij jou ligt: wie er mag inloggen (zet tweestapsverificatie aan) en de apps of koppelingen die je toevoegt.`,
    };
  }

  // 2. Een CMS of webwinkel die de klant of webbouwer zelf bijwerkt.
  for (const cat of EIGEN) {
    const kandidaten = onderdelen.filter((o) => o.categorie === cat);
    const o = kandidaten.find((x) => x.productZekerheid === 'zeker') ?? kandidaten[0];
    if (!o) continue;
    const woo = o.key === 'wordpress' && onderdelen.some((x) => x.key === 'plugin:woocommerce' || /woocommerce/i.test(x.naam));
    const beheerdeWp = o.key === 'wordpress' && host?.soort === 'beheerde-wordpress' ? host.naam : null;
    const extra = [woo ? 'webwinkel met WooCommerce' : null, beheerdeWp ? `bij ${beheerdeWp}` : null].filter(Boolean).join(', ') || null;
    return {
      status: 'herkend',
      naam: o.naam,
      zekerheid: o.productZekerheid,
      beheer: 'zelf',
      extra,
      bron: o.bron,
      updates: beheerdeWp
        ? `${beheerdeWp} werkt WordPress zelf vaak automatisch bij. De plug-ins en het thema werk jij of je webbouwer bij.`
        : `${o.naam} moet je zelf (of je webbouwer) bijwerken, inclusief plug-ins, extensies en thema. Doe dat zodra er een update is.`,
    };
  }

  // 3. Hosting speciaal voor WordPress, maar WordPress zelf niet gezien.
  if (host?.soort === 'beheerde-wordpress') {
    return {
      status: 'herkend',
      naam: 'WordPress',
      zekerheid: 'waarschijnlijk',
      beheer: 'zelf',
      extra: `bij ${host.naam}`,
      bron: `de website staat bij ${host.naam}, een hostingpartij die alleen WordPress host`,
      updates: `${host.naam} werkt WordPress zelf vaak automatisch bij. De plug-ins en het thema werk jij of je webbouwer bij.`,
    };
  }

  return ONBEKEND;
}

/** Kort label voor in een lijst of kop: "WordPress", "Waarschijnlijk Wix", "Platform onbekend". */
export function platformLabel(w: WebsitePlatform): string {
  if (w.status === 'niet-bekeken') return 'Nog niet bekeken';
  if (w.status === 'onbekend') return 'Platform onbekend';
  return w.zekerheid === 'waarschijnlijk' ? `Waarschijnlijk ${w.naam}` : w.naam;
}
