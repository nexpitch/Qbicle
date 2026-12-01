/**
 * Inlogpagina's herkennen op een pagina die we al ophalen (homepage van een
 * website of subdomein). Alleen kijken: we vullen nooit iets in, versturen geen
 * formulier en proberen geen wachtwoorden of standaardaccounts.
 *
 * Soorten:
 * - beheer:      beheerscherm van een systeem (hosting, database, NAS, router, firewall,
 *                virtualisatie, bouwstraat). Hoort niet open op internet.
 * - op-afstand:  inlog voor medewerkers van buitenaf (VPN, Citrix, Extern bureaublad).
 *                Normaal, maar een favoriet doelwit: altijd bijwerken en tweestapsverificatie.
 * - mail:        webmail.
 * - sso:         stuurt door naar een centrale aanmelding (Microsoft, Google, Okta).
 * - cms:         inlog van een websitebeheersysteem.
 * - algemeen:    een pagina met een wachtwoordveld, zonder bekend product.
 */

export type InlogSoort = 'beheer' | 'op-afstand' | 'mail' | 'sso' | 'cms' | 'algemeen';

export interface InlogPagina {
  /** Naam van het product, of null als we alleen een wachtwoordveld zagen. */
  product: string | null;
  soort: InlogSoort;
  url: string;
  /** Ging de pagina over https? */
  https: boolean;
}

interface Kenmerk {
  product: string;
  soort: Exclude<InlogSoort, 'algemeen' | 'sso'>;
  /** Moet in de paginatitel, de tekst of de headers staan (hoofdletters maken niet uit). */
  tekst?: RegExp;
  /** Of in het adres waar we uitkwamen. */
  pad?: RegExp;
  /** Header die het product verraadt. */
  header?: [string, RegExp];
}

/**
 * Bewust specifieke kenmerken (paginatitels, vaste paden, eigen headers), zodat
 * een gewone website met het woord "router" nooit als beheerscherm telt.
 */
export const KENMERKEN: Kenmerk[] = [
  // Beheerschermen
  { product: 'phpMyAdmin', soort: 'beheer', tekst: /<title>[^<]*phpMyAdmin|name="pma_username"/i },
  { product: 'cPanel', soort: 'beheer', tekst: /<title>[^<]*cPanel Login|\/cPanel_magic_revision_/i },
  { product: 'WHM', soort: 'beheer', tekst: /<title>[^<]*WHM Login/i },
  { product: 'Plesk', soort: 'beheer', tekst: /<title>[^<]*Plesk|plesk-ui-library|class="login-page[^"]*plesk/i },
  { product: 'DirectAdmin', soort: 'beheer', tekst: /<title>[^<]*DirectAdmin/i },
  { product: 'Webmin', soort: 'beheer', tekst: /<title>[^<]*Login to Webmin/i },
  { product: 'ISPConfig', soort: 'beheer', tekst: /<title>[^<]*ISPConfig/i },
  { product: 'Jenkins', soort: 'beheer', header: ['x-jenkins', /./] },
  { product: 'Jenkins', soort: 'beheer', tekst: /<title>[^<]*Sign in \[Jenkins\]/i },
  { product: 'Grafana', soort: 'beheer', tekst: /<title>Grafana<\/title>/i },
  { product: 'Kibana', soort: 'beheer', tekst: /<title>[^<]*Kibana<\/title>|kbn-injected-metadata/i },
  { product: 'Portainer', soort: 'beheer', tekst: /<title>Portainer<\/title>/i },
  { product: 'Proxmox', soort: 'beheer', tekst: /<title>[^<]*Proxmox Virtual Environment/i },
  { product: 'VMware ESXi', soort: 'beheer', tekst: /<title>[^<]*VMware ESXi|id="esx-?ui"/i },
  { product: 'VMware vCenter', soort: 'beheer', tekst: /<title>[^<]*vSphere Client|ID_VC_Welcome/i },
  { product: 'Synology DSM', soort: 'beheer', tekst: /<title>[^<]*(Synology|DiskStation)|SYNO\.SDS/i },
  { product: 'QNAP', soort: 'beheer', tekst: /<title>[^<]*QTS|QNAP Turbo NAS/i },
  { product: 'UniFi', soort: 'beheer', tekst: /<title>[^<]*UniFi (Network|OS)/i },
  { product: 'MikroTik RouterOS', soort: 'beheer', tekst: /<title>RouterOS router configuration page|mikrotik routeros/i },
  { product: 'pfSense', soort: 'beheer', tekst: /<title>[^<]*pfSense - Login|id="pfsense-logo-svg"/i },
  { product: 'OPNsense', soort: 'beheer', tekst: /<title>[^<]*OPNsense|class="page-login opnsense/i },
  { product: 'FRITZ!Box', soort: 'beheer', tekst: /<title>[^<]*FRITZ!Box/i },
  { product: 'DrayTek', soort: 'beheer', tekst: /<title>[^<]*Vigor (Login|\d)/i },
  { product: 'Zyxel', soort: 'beheer', tekst: /<title>[^<]*(ZyWALL|Zyxel USG|ZyXEL)/i },
  { product: 'Tomcat Manager', soort: 'beheer', header: ['www-authenticate', /Tomcat Manager Application/i] },

  // Toegang op afstand (VPN, Citrix, extern bureaublad)
  { product: 'FortiGate SSL-VPN', soort: 'op-afstand', pad: /\/remote\/login/i },
  { product: 'FortiGate SSL-VPN', soort: 'op-afstand', tekst: /ftnt-fortinet-grid|\/remote\/fgt_lang/i },
  { product: 'Citrix Gateway', soort: 'op-afstand', tekst: /<title>[^<]*(Citrix Gateway|NetScaler Gateway)|\/vpn\/resources\//i },
  { product: 'Citrix Gateway', soort: 'op-afstand', pad: /\/logon\/LogonPoint\//i },
  { product: 'Ivanti Connect Secure', soort: 'op-afstand', pad: /\/dana-na\//i },
  { product: 'GlobalProtect', soort: 'op-afstand', tekst: /<title>[^<]*GlobalProtect Portal/i },
  { product: 'GlobalProtect', soort: 'op-afstand', pad: /\/global-protect\/login/i },
  { product: 'SonicWall', soort: 'op-afstand', tekst: /<title>[^<]*(SonicWall|Virtual Office)/i },
  { product: 'Cisco AnyConnect', soort: 'op-afstand', pad: /\/\+CSCOE\+\//i },
  { product: 'Extern bureaublad (RD Web)', soort: 'op-afstand', pad: /\/RDWeb\//i },
  { product: 'Extern bureaublad (RD Web)', soort: 'op-afstand', tekst: /<title>[^<]*RD Web(?: Access)?|Remote Desktop Web/i },
  { product: 'OpenVPN Access Server', soort: 'op-afstand', tekst: /<title>[^<]*OpenVPN Access Server|OpenVPN Connect/i },
  { product: 'Check Point VPN', soort: 'op-afstand', tekst: /<title>[^<]*Check Point (SSL Network Extender|Mobile)/i },

  // Webmail
  { product: 'Outlook Web App', soort: 'mail', pad: /\/owa\/auth\//i },
  { product: 'Outlook Web App', soort: 'mail', tekst: /<title>[^<]*Outlook( Web App)?<\/title>/i },
  { product: 'Roundcube', soort: 'mail', tekst: /<title>[^<]*Roundcube Webmail|name="_user" id="rcmloginuser"/i },
  { product: 'Zimbra', soort: 'mail', tekst: /<title>[^<]*Zimbra Web Client/i },
  { product: 'SOGo', soort: 'mail', tekst: /<title>[^<]*SOGo/i },
  { product: 'Horde', soort: 'mail', tekst: /<title>[^<]*Horde :: Log in/i },

  // Websitebeheer
  { product: 'WordPress', soort: 'cms', pad: /\/wp-login\.php/i },
  { product: 'WordPress', soort: 'cms', tekst: /id="loginform"[^>]*action="[^"]*wp-login\.php/i },
  { product: 'Joomla', soort: 'cms', pad: /\/administrator\/?$/i },
  { product: 'Magento', soort: 'cms', tekst: /<title>[^<]*Magento Admin/i },
];

/** Centrale aanmeldingen waar een subdomein naartoe kan doorsturen. */
const SSO: [RegExp, string][] = [
  [/(^|\.)login\.microsoftonline\.com$|(^|\.)login\.microsoft\.com$/i, 'Microsoft-aanmelding'],
  [/(^|\.)accounts\.google\.com$/i, 'Google-aanmelding'],
  [/(^|\.)okta(-emea)?\.com$/i, 'Okta'],
  [/(^|\.)auth0\.com$/i, 'Auth0'],
  [/(^|\.)onelogin\.com$/i, 'OneLogin'],
];

const WACHTWOORDVELD = /<input\b[^>]*\btype\s*=\s*["']?password\b/i;

/**
 * Herkent een inlogpagina in een antwoord dat we al hebben. Geeft null als het geen
 * inlogpagina is. `doorNaar` = adres buiten het domein waar de pagina naartoe stuurt.
 */
export function herkenInlog(input: { url: string; status: number; headers: Record<string, string>; body: string; doorNaar?: string | null }): InlogPagina | null {
  const https = input.url.startsWith('https://');
  if (input.doorNaar) {
    try {
      const host = new URL(input.doorNaar).hostname;
      const sso = SSO.find(([re]) => re.test(host));
      if (sso) return { product: sso[1], soort: 'sso', url: input.url, https };
    } catch {
      // geen geldig adres: negeren
    }
  }
  const body = (input.body ?? '').slice(0, 300_000);
  const headers = Object.fromEntries(Object.entries(input.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
  let pad = '';
  try {
    pad = new URL(input.url).pathname;
  } catch {
    // laat leeg
  }
  for (const k of KENMERKEN) {
    const raak =
      (k.tekst && k.tekst.test(body)) ||
      (k.pad && k.pad.test(pad)) ||
      (k.header && headers[k.header[0]] !== undefined && k.header[1].test(headers[k.header[0]]!));
    if (raak) return { product: k.product, soort: k.soort, url: input.url, https };
  }
  if (input.status < 400 && WACHTWOORDVELD.test(body)) return { product: null, soort: 'algemeen', url: input.url, https };
  return null;
}

/** Korte omschrijving voor in de lijst: "Beheerscherm (phpMyAdmin)". */
export function inlogOmschrijving(p: Pick<InlogPagina, 'product' | 'soort'>): string {
  const soort: Record<InlogSoort, string> = {
    beheer: 'Beheerscherm',
    'op-afstand': 'Inlog van buitenaf',
    mail: 'Webmail',
    sso: 'Centrale aanmelding',
    cms: 'Inlog websitebeheer',
    algemeen: 'Inlogpagina',
  };
  return p.product ? `${soort[p.soort]} (${p.product})` : soort[p.soort];
}
