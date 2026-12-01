/**
 * Website en mail bereikbaar (marktdienst 4, Erik 1-12-2026): naast "is de site bereikbaar"
 * (elke 5 minuten, bereikbaarheid.ts in de worker) kijken we of jullie op een zwarte lijst staan.
 *
 * - Zwarte lijst voor mailservers: staat een eigen mailserver van de klant (MX of een vast
 *   adres in SPF) op de Spamhaus-lijst (ZEN), dan komt mail mogelijk niet aan.
 * - Zwarte lijst voor domeinen: staat het domein zelf op de Spamhaus-lijst van domeinen (DBL),
 *   dan worden mail met links naar jullie site en de site zelf vaak geblokkeerd.
 * - Google-waarschuwing: waarschuwt Google bezoekers voor de website (malware, phishing)?
 *   Via de betaalde Google Web Risk-API, want de gratis Safe Browsing-API is alleen voor
 *   niet-commercieel gebruik.
 * - Mail komt niet aan: het domein heeft mailservers (MX), maar geen ervan is te vinden.
 *
 * Licenties (zie docs/website-en-mail-bereikbaar.md):
 * - Spamhaus alleen met een eigen sleutel (Data Query Service, QBICLE_SPAMHAUS_DQS_KEY). De
 *   gratis openbare servers zijn alleen voor niet-commercieel gebruik en weigeren vragen via
 *   publieke DNS. Zonder sleutel: "niet gecontroleerd", nooit "in orde".
 * - Google Web Risk alleen met een eigen sleutel (QBICLE_WEBRISK_KEY), Lookup API.
 * - Alles samen achter de vlag QBICLE_REPUTATIE=aan (standaard uit), tot Erik kiest bij
 *   go/no-go en de jurist de licenties heeft gezien.
 *
 * Passief: we stellen alleen DNS-vragen en één vraag aan Google per website. We maken geen
 * verbinding met de mailserver van de klant en proberen niets uit.
 */

export interface ReputatieInstelling {
  aan: boolean;
  spamhausSleutel: string | null;
  webRiskSleutel: string | null;
  /** Elke zoveel minuten de zwarte lijsten per domein. */
  lijstMinuten: number;
  /** Elke zoveel minuten Google Web Risk per website (kost geld boven 100.000 vragen per maand). */
  webRiskMinuten: number;
}

const getal = (v: string | undefined, standaard: number, min: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min ? Math.round(n) : standaard;
};

export function reputatieInstelling(env: NodeJS.ProcessEnv = process.env): ReputatieInstelling {
  const sleutel = (v: string | undefined) => (v && /^[A-Za-z0-9_-]{8,128}$/.test(v.trim()) ? v.trim() : null);
  return {
    aan: env.QBICLE_REPUTATIE === 'aan',
    spamhausSleutel: sleutel(env.QBICLE_SPAMHAUS_DQS_KEY),
    webRiskSleutel: sleutel(env.QBICLE_WEBRISK_KEY),
    lijstMinuten: getal(env.QBICLE_REPUTATIE_LIJST_MINUTEN, 60, 15),
    webRiskMinuten: getal(env.QBICLE_REPUTATIE_WEBRISK_MINUTEN, 240, 30),
  };
}

// --- Spamhaus ------------------------------------------------------------------------

/** Vraagnaam voor een IPv4-adres in ZEN via de Data Query Service: 4.3.2.1.<sleutel>.zen.dq.spamhaus.net. */
export function spamhausIpVraag(ip: string, sleutel: string): string | null {
  if (!isPubliekIpv4(ip)) return null;
  return `${ip.split('.').reverse().join('.')}.${sleutel}.zen.dq.spamhaus.net`;
}

export function spamhausDomeinVraag(domein: string, sleutel: string): string {
  return `${domein.toLowerCase().replace(/\.$/, '')}.${sleutel}.dbl.dq.spamhaus.net`;
}

export type LijstStand = 'schoon' | 'gelijst' | 'niet_gecontroleerd';

export interface LijstUitkomst {
  stand: LijstStand;
  /** Welke lijsten, in gewone taal. */
  lijsten: string[];
  /** Ernstig (crit) of aandacht (warn). Alleen bij gelijst. */
  ernst?: 'crit' | 'warn';
  /** Waarom niet gecontroleerd, intern. */
  fout?: string;
}

const ZEN: Record<string, { naam: string; ernst: 'crit' | 'warn' }> = {
  '127.0.0.2': { naam: 'Spamhaus SBL (bekende spambron)', ernst: 'crit' },
  '127.0.0.3': { naam: 'Spamhaus CSS (verstuurde onlangs spam)', ernst: 'crit' },
  '127.0.0.4': { naam: 'Spamhaus XBL (besmet of misbruikt apparaat)', ernst: 'crit' },
  '127.0.0.5': { naam: 'Spamhaus XBL (besmet of misbruikt apparaat)', ernst: 'crit' },
  '127.0.0.6': { naam: 'Spamhaus XBL (besmet of misbruikt apparaat)', ernst: 'crit' },
  '127.0.0.7': { naam: 'Spamhaus XBL (besmet of misbruikt apparaat)', ernst: 'crit' },
  '127.0.0.9': { naam: 'Spamhaus DROP (gekaapt adresblok)', ernst: 'crit' },
  // PBL: adres van een thuis- of zakelijke aansluiting die zelf geen mail hoort te versturen.
  '127.0.0.10': { naam: 'Spamhaus PBL (adres hoort zelf geen mail te versturen)', ernst: 'warn' },
  '127.0.0.11': { naam: 'Spamhaus PBL (adres hoort zelf geen mail te versturen)', ernst: 'warn' },
};

/** Leest de antwoorden (A-records) op een ZEN-vraag. Geen antwoord (NXDOMAIN) = schoon. */
export function leesSpamhausIp(antwoord: string[] | 'nxdomain' | 'fout'): LijstUitkomst {
  if (antwoord === 'nxdomain') return { stand: 'schoon', lijsten: [] };
  if (antwoord === 'fout' || !antwoord.length) return { stand: 'niet_gecontroleerd', lijsten: [], fout: 'dns' };
  // 127.255.255.x: Spamhaus weigert de vraag (sleutel fout, te veel vragen, publieke DNS). Nooit "schoon".
  if (antwoord.some((a) => a.startsWith('127.255.255.') || !a.startsWith('127.0.0.'))) {
    return { stand: 'niet_gecontroleerd', lijsten: [], fout: `geweigerd ${antwoord.join(',')}` };
  }
  const gevonden = antwoord.map((a) => ZEN[a]).filter((x): x is (typeof ZEN)[string] => Boolean(x));
  if (!gevonden.length) return { stand: 'niet_gecontroleerd', lijsten: [], fout: `onbekend ${antwoord.join(',')}` };
  return {
    stand: 'gelijst',
    lijsten: [...new Set(gevonden.map((g) => g.naam))],
    ernst: gevonden.some((g) => g.ernst === 'crit') ? 'crit' : 'warn',
  };
}

const DBL: Record<string, string> = {
  '127.0.1.2': 'spamdomein',
  '127.0.1.4': 'phishingdomein',
  '127.0.1.5': 'domein met malware',
  '127.0.1.6': 'domein dat besmette apparaten aanstuurt',
  '127.0.1.102': 'misbruikt domein (spam)',
  '127.0.1.103': 'misbruikt domein (doorverwijzing)',
  '127.0.1.104': 'misbruikt domein (phishing)',
  '127.0.1.105': 'misbruikt domein (malware)',
  '127.0.1.106': 'misbruikt domein (aansturing besmette apparaten)',
};

export function leesSpamhausDomein(antwoord: string[] | 'nxdomain' | 'fout'): LijstUitkomst {
  if (antwoord === 'nxdomain') return { stand: 'schoon', lijsten: [] };
  if (antwoord === 'fout' || !antwoord.length) return { stand: 'niet_gecontroleerd', lijsten: [], fout: 'dns' };
  const soorten = antwoord.map((a) => DBL[a]).filter((x): x is string => Boolean(x));
  if (!soorten.length || soorten.length !== antwoord.length) return { stand: 'niet_gecontroleerd', lijsten: [], fout: `geweigerd ${antwoord.join(',')}` };
  return { stand: 'gelijst', lijsten: [...new Set(soorten.map((s) => `Spamhaus DBL (${s})`))], ernst: 'crit' };
}

// --- Welke adressen ------------------------------------------------------------------

export function isPubliekIpv4(ip: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if ([m[1], m[2], m[3], m[4]].some((x) => Number(x) > 255)) return false;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  return true;
}

/**
 * Mailservers van grote partijen slaan we over: daar kan de klant niets aan doen, die partijen
 * bewaken hun eigen adressen, en het scheelt vragen (en geld) bij Spamhaus.
 */
const GROTE_MAILPARTIJEN = [
  'google.com', 'googlemail.com', 'outlook.com', 'office365.us', 'messagingengine.com', 'zoho.com', 'zoho.eu',
  'mimecast.com', 'pphosted.com', 'ppe-hosted.com', 'icloud.com', 'yahoodns.net', 'mailgun.org', 'sendgrid.net',
  'amazonaws.com', 'mailjet.com', 'brevo.com', 'sendinblue.com', 'mailchannels.net', 'barracudanetworks.com',
  'forcepoint.com', 'trendmicro.eu', 'trendmicro.com', 'sophos.com', 'hornetsecurity.com', 'spamexperts.com',
  'antispamcloud.com', 'mx.cloudflare.net', 'protonmail.ch', 'one.com', 'transip.email', 'mijndomein.nl',
];

export function isGroteMailpartij(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  return GROTE_MAILPARTIJEN.some((p) => h === p || h.endsWith(`.${p}`));
}

/** Vaste IPv4-adressen uit een SPF-record (ip4:1.2.3.4 of ip4:1.2.3.4/32). Reeksen slaan we over. */
export function ipsUitSpf(txt: string[]): string[] {
  const spf = txt.find((t) => /^v=spf1\b/i.test(t.trim()));
  if (!spf) return [];
  const uit: string[] = [];
  for (const deel of spf.split(/\s+/)) {
    const m = /^[+~?]?ip4:(\d{1,3}(?:\.\d{1,3}){3})(?:\/(\d+))?$/i.exec(deel);
    if (m && (!m[2] || m[2] === '32') && isPubliekIpv4(m[1]!)) uit.push(m[1]!);
  }
  return [...new Set(uit)];
}

/** Hooguit zoveel adressen per domein, zodat één klant met een grote SPF de rekening niet opjaagt. */
export const MAX_ADRESSEN_PER_DOMEIN = 10;

// --- Google Web Risk -----------------------------------------------------------------

export const WEBRISK_TYPES = ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE'] as const;

export function webRiskUrl(uri: string, sleutel: string): string {
  const q = new URLSearchParams();
  for (const t of WEBRISK_TYPES) q.append('threatTypes', t);
  q.set('uri', uri);
  q.set('key', sleutel);
  return `https://webrisk.googleapis.com/v1/uris:search?${q.toString()}`;
}

const WEBRISK_NAAM: Record<string, string> = {
  MALWARE: 'malware',
  SOCIAL_ENGINEERING: 'misleiding of phishing',
  UNWANTED_SOFTWARE: 'ongewenste software',
};

/** Antwoord van uris:search. `{}` = geen waarschuwing. */
export function leesWebRisk(status: number, body: unknown): LijstUitkomst {
  if (status !== 200 || !body || typeof body !== 'object') return { stand: 'niet_gecontroleerd', lijsten: [], fout: `http ${status}` };
  const threat = (body as { threat?: { threatTypes?: unknown } }).threat;
  if (!threat) return { stand: 'schoon', lijsten: [] };
  const types = Array.isArray(threat.threatTypes) ? threat.threatTypes.filter((t): t is string => typeof t === 'string') : [];
  if (!types.length) return { stand: 'niet_gecontroleerd', lijsten: [], fout: 'onleesbaar antwoord' };
  return { stand: 'gelijst', lijsten: types.map((t) => `Google (${WEBRISK_NAAM[t] ?? t.toLowerCase()})`), ernst: 'crit' };
}

// --- Teksten -------------------------------------------------------------------------

export type ReputatieFeit = 'mail.zwartelijst' | 'domein.zwartelijst' | 'web.googlewaarschuwing' | 'mail.onvindbaar';

export interface ReputatieTekst {
  feit: ReputatieFeit;
  ernst: 'crit' | 'warn';
  titel: string;
  uitleg: string;
  watNu: string;
}

export function zwarteLijstMailTekst(domein: string, gelijst: { ip: string; uitkomst: LijstUitkomst }[]): ReputatieTekst {
  const crit = gelijst.some((g) => g.uitkomst.ernst === 'crit');
  const regels = gelijst.map((g) => `${g.ip} staat op ${g.uitkomst.lijsten.join(' en ')}`).join('. ');
  return {
    feit: 'mail.zwartelijst',
    ernst: crit ? 'crit' : 'warn',
    titel: crit ? `Jullie mailserver staat op een spamlijst, mail van ${domein} komt mogelijk niet aan` : `Een mailserver van ${domein} staat op een lijst van adressen die geen mail horen te versturen`,
    uitleg: `${regels}. Andere mailservers kijken op zo'n lijst voordat ze mail aannemen. Staat jullie adres erop, dan belandt jullie mail in de spam of wordt hij geweigerd.${
      crit ? ' Meestal komt dat door een besmette computer of een overgenomen mailaccount die spam verstuurt.' : ''
    }`,
    watNu: crit
      ? 'Vraag je IT-partner om uit te zoeken welk account of apparaat spam verstuurt en dat te stoppen. Daarna kan hij het adres bij Spamhaus laten verwijderen. Wij zien vanzelf wanneer het van de lijst af is.'
      : 'Vraag je IT-partner of deze server zelf mail verstuurt. Zo ja, laat de mail dan via de mailserver van je provider lopen. Zo nee, dan kun je dit als bewust markeren.',
  };
}

export function zwarteLijstDomeinTekst(domein: string, u: LijstUitkomst): ReputatieTekst {
  return {
    feit: 'domein.zwartelijst',
    ernst: 'crit',
    titel: `${domein} staat op een lijst van verdachte domeinen`,
    uitleg: `${domein} staat op ${u.lijsten.join(' en ')}. Mailservers en beveiligingssoftware weigeren dan vaak mail waarin jullie domein staat, en blokkeren soms jullie website. Vaak is de website gehackt of wordt het domein misbruikt.`,
    watNu: 'Laat je webbouwer de website nakijken op vreemde pagina\'s of bestanden en wachtwoorden wijzigen. Daarna kan hij bij Spamhaus vragen om het domein van de lijst te halen. Wij zien vanzelf wanneer het eraf is.',
  };
}

export function googleWaarschuwingTekst(host: string, u: LijstUitkomst): ReputatieTekst {
  return {
    feit: 'web.googlewaarschuwing',
    ernst: 'crit',
    titel: `Google waarschuwt bezoekers voor ${host}`,
    uitleg: `Google heeft ${host} gemarkeerd als ${u.lijsten.map((l) => l.replace(/^Google \((.*)\)$/, '$1')).join(' en ')}. Chrome, Firefox en Safari tonen bezoekers dan een rode waarschuwing in plaats van jullie website. Meestal is de website gehackt.`,
    watNu: 'Bel je webbouwer of hostingpartij: laat de website nakijken en opschonen en wijzig de wachtwoorden. Daarna vraagt hij via Google Search Console om een nieuwe beoordeling. Wij zien vanzelf wanneer de waarschuwing weg is.',
  };
}

export function mailOnvindbaarTekst(domein: string, mx: string[]): ReputatieTekst {
  return {
    feit: 'mail.onvindbaar',
    ernst: 'crit',
    titel: `Mail aan ${domein} komt niet aan: de mailserver is niet te vinden`,
    uitleg: `Volgens de DNS-instellingen gaat mail voor ${domein} naar ${mx.join(', ')}, maar dat adres bestaat niet (meer). Mail die klanten jullie sturen, komt dan terug of raakt kwijt.`,
    watNu: 'Bel je IT-partner of de partij waar je domein staat. Laat de mailservers (MX) in de DNS-instellingen nakijken. Wij zien vanzelf wanneer het weer werkt.',
  };
}
