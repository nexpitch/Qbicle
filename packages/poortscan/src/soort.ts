import { gedeeldeDienst } from './gedeeld.ts';

/**
 * Van wie is een IP-adres? Een klant kan alleen toestemming geven voor adressen
 * die echt van hem zijn of die hij zelf beheert. Achter een CDN, op gedeelde
 * hosting of op een providermodem zitten (ook) anderen; die scannen we niet.
 *
 * We kijken naar twee openbare bronnen:
 *   - RDAP/whois van RIPE (of ARIN, enz.): wie het bereik heeft gekregen, en de contactadressen;
 *   - de PTR-naam (reverse DNS) van het adres.
 * Het resultaat is een soort plus een regel: altijd uitsluiten, alleen met extra
 * bevestiging van de klant, of toegestaan met bewijs.
 */

export interface RdapGegevens {
  /** netname van het bereik, bijv. KPN-ZAKELIJK of TRANSIP-NET. */
  netnaam: string | null;
  /** Organisatie die het bereik houdt. */
  organisatie: string | null;
  /** Kleinste bereik waarin het adres valt, bijv. 203.0.113.0/24. */
  bereik: string | null;
  /** Mailadressen van abuse-, admin- en tech-contacten. */
  contactMails: string[];
}

export interface IpGegevens {
  rdap: RdapGegevens | null;
  ptr: string[];
  /** Het adres zelf. Dan herkennen we gedeelde diensten ook als RDAP niet antwoordt. */
  ip?: string;
}

export const SOORTEN = ['eigen', 'cloud', 'hosting', 'cdn', 'provider', 'onbekend'] as const;
export type Soort = (typeof SOORTEN)[number];

export type Regel =
  /** Nooit scannen, ook niet met bewijs of toestemming. */
  | 'uitsluiten'
  /** Alleen als de klant expliciet bevestigt dat het een eigen server/instance met eigen IP is. */
  | 'bevestiging'
  /** Scannen mag zodra het bewijs van beheer klopt. */
  | 'bewijs';

export interface Indeling {
  soort: Soort;
  partij: string | null;
  regel: Regel;
  /** Uitleg in gewone taal, voor de klant. */
  uitleg: string;
}

interface Bekend {
  partij: string;
  soort: Exclude<Soort, 'eigen' | 'onbekend'>;
  /** Patronen op netnaam, organisatie of PTR (hoofdletterongevoelig). */
  op: RegExp;
}

/**
 * Bekende partijen. Niet uitputtend: een onbekende partij valt onder 'onbekend' en
 * vraagt bewijs. Volgorde telt: CDN eerst, want CDN's draaien deels in clouds.
 */
export const BEKEND: Bekend[] = [
  { partij: 'Cloudflare', soort: 'cdn', op: /cloudflare/i },
  { partij: 'Akamai', soort: 'cdn', op: /akamai/i },
  { partij: 'Fastly', soort: 'cdn', op: /fastly/i },
  { partij: 'Imperva/Incapsula', soort: 'cdn', op: /incapsula|imperva/i },
  { partij: 'Sucuri', soort: 'cdn', op: /sucuri/i },
  { partij: 'Bunny CDN', soort: 'cdn', op: /bunny|cdn77|datacamp/i },
  { partij: 'Amazon CloudFront', soort: 'cdn', op: /cloudfront/i },
  // Websitebouwers en platforms: één adres voor heel veel klanten, net als een CDN.
  { partij: 'Wix', soort: 'cdn', op: /\bwix\b|wix\.com|wixsite/i },
  { partij: 'Squarespace', soort: 'cdn', op: /squarespace/i },
  { partij: 'Shopify', soort: 'cdn', op: /shopify|myshopify/i },
  { partij: 'Webflow', soort: 'cdn', op: /webflow/i },
  { partij: 'Vercel', soort: 'cdn', op: /vercel/i },
  { partij: 'Netlify', soort: 'cdn', op: /netlify/i },
  { partij: 'GitHub Pages', soort: 'cdn', op: /github/i },
  { partij: 'Jimdo', soort: 'cdn', op: /jimdo/i },
  { partij: 'Amazon Web Services', soort: 'cloud', op: /amazon|\baws\b|amazonaws/i },
  { partij: 'Microsoft Azure', soort: 'cloud', op: /microsoft|azure|cloudapp\.net/i },
  { partij: 'Google Cloud', soort: 'cloud', op: /google|googleusercontent|\bgcp\b/i },
  { partij: 'KPN', soort: 'provider', op: /\bkpn\b|kpn-|kpnplanet|kpn\.net|xs4all|telfort/i },
  { partij: 'Ziggo/VodafoneZiggo', soort: 'provider', op: /ziggo|upc|chello|vodafone/i },
  { partij: 'Odido', soort: 'provider', op: /odido|t-mobile|tmobile|tele2/i },
  { partij: 'DELTA Fiber', soort: 'provider', op: /delta|caiway|glasvezel|solcon|freedom-internet/i },
  { partij: 'TransIP', soort: 'hosting', op: /transip/i },
  { partij: 'Hostnet', soort: 'hosting', op: /hostnet/i },
  { partij: 'Vimexx', soort: 'hosting', op: /vimexx/i },
  { partij: 'Antagonist', soort: 'hosting', op: /antagonist/i },
  { partij: 'Mijndomein', soort: 'hosting', op: /mijndomein/i },
  { partij: 'Strato', soort: 'hosting', op: /strato/i },
  { partij: 'one.com', soort: 'hosting', op: /one\.com|one-com/i },
  { partij: 'Hostinger', soort: 'hosting', op: /hostinger/i },
  { partij: 'Versio', soort: 'hosting', op: /versio/i },
  { partij: 'Combell', soort: 'hosting', op: /combell/i },
  { partij: 'Yourhosting/Argeweb', soort: 'hosting', op: /yourhosting|argeweb|realhosting/i },
  { partij: 'Byte/Hypernode', soort: 'hosting', op: /\bbyte\b|hypernode/i },
  { partij: 'Hetzner', soort: 'hosting', op: /hetzner/i },
  { partij: 'OVHcloud', soort: 'hosting', op: /\bovh/i },
  { partij: 'Leaseweb', soort: 'hosting', op: /leaseweb/i },
  { partij: 'DigitalOcean', soort: 'hosting', op: /digitalocean/i },
  { partij: 'WP Engine / Kinsta', soort: 'hosting', op: /wpengine|kinsta/i },
];

/** PTR-namen die op een thuis- of zakelijke internetaansluiting wijzen. */
const PTR_AANSLUITING = /(dynamic|dyn|dsl|cable|fiber|ftth|dhcp|pool|cust|client|business|static)[.-]/i;

const UITLEG: Record<Soort, (partij: string | null) => string> = {
  eigen: () => 'Dit bereik staat bij RIPE op naam van jouw organisatie. Na bewijs van beheer mag je het laten scannen.',
  cloud: (p) =>
    `Dit adres hoort bij ${p ?? 'een cloudpartij'}. ${p ?? 'De cloudpartij'} staat scans van je eigen servers toe, maar niet van de cloud zelf. ` +
    'We scannen het alleen als je bevestigt dat het een vast adres van je eigen server is (bijvoorbeeld een Elastic IP of een vaste publieke IP van je VM).',
  hosting: (p) =>
    `Dit adres hoort bij hostingpartij ${p ?? 'onbekend'}. Op gewone webhosting delen veel klanten één adres, en dan scan je ook anderen. ` +
    'Alleen bij een eigen server of VPS met een eigen adres, en als de hoster scans toestaat, kunnen we het meenemen.',
  cdn: (p) =>
    `Dit adres is van ${p ?? 'een gedeelde dienst (CDN of websitebouwer)'}. Daar komen duizenden websites binnen, dus dit scannen we nooit. ` +
    'Scan in plaats daarvan het adres van je eigen server achter de CDN, als je dat hebt.',
  provider: (p) =>
    `Dit lijkt het adres van een internetaansluiting bij ${p ?? 'een provider'}. Het modem is vaak eigendom van de provider. ` +
    'In deze versie scannen we providermodems niet; lees de poorten uit via je router (Koppelingen) of wacht op de volgende versie.',
  onbekend: () => 'We konden niet vaststellen van wie dit adres is. Het kan alleen mee als je met een sterk bewijs laat zien dat jij het beheert.',
};

const REGEL: Record<Soort, Regel> = {
  eigen: 'bewijs',
  cloud: 'bevestiging',
  hosting: 'bevestiging',
  cdn: 'uitsluiten',
  // Voorlopig (zie docs/poortscan.md, beslispunt Erik + vraag jurist): providermodems uitsluiten.
  provider: 'uitsluiten',
  onbekend: 'bewijs',
};

/**
 * Deelt een adres in. `orgNamen` zijn namen waaronder de klant bekend is (bedrijfsnaam,
 * domeinen); valt de RIPE-organisatie daaronder, dan is het een eigen bereik.
 */
export function deelIn(g: IpGegevens, orgNamen: string[] = []): Indeling {
  const vast = g.ip ? gedeeldeDienst(g.ip) : null;
  if (vast) return { soort: 'cdn', partij: vast, regel: REGEL.cdn, uitleg: UITLEG.cdn(vast) };
  const velden = [g.rdap?.netnaam, g.rdap?.organisatie, ...g.ptr].filter((x): x is string => Boolean(x));
  const tekst = velden.join(' ');
  const bekend = BEKEND.find((b) => b.op.test(tekst));
  let soort: Soort;
  let partij: string | null = null;
  if (bekend) {
    soort = bekend.soort;
    partij = bekend.partij;
  } else if (g.rdap?.organisatie && orgNamen.some((n) => n.length >= 3 && normaal(g.rdap!.organisatie!).includes(normaal(n)))) {
    soort = 'eigen';
  } else if (g.ptr.some((p) => PTR_AANSLUITING.test(p))) {
    soort = 'provider';
  } else {
    soort = 'onbekend';
  }
  return { soort, partij, regel: REGEL[soort], uitleg: UITLEG[soort](partij) };
}

function normaal(s: string): string {
  return s.toLowerCase().replace(/\b(b\.?v\.?|n\.?v\.?|bv|holding)\b/g, '').replace(/[^a-z0-9]/g, '');
}
