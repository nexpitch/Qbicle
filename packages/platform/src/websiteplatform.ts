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
  zekerheid: 'zeker' | 'waarschijnlijk' | null;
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

export function websitePlatform(p: Pick<WebProfiel, 'onderdelen' | 'hosting'> | null | undefined): WebsitePlatform {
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
