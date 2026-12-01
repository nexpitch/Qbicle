/**
 * Hoe vaak Qbicle meekijkt (Erik, 1-12-2026: "A nu + C verkeer in 1.1").
 *
 * - snel (standaard): websites elke 5 minuten bereikbaar, mail, domein en certificaten
 *   elk uur, dreigingsnieuws elk uur, de rest van de bewaking elke dag en de volledige
 *   scan elke week. Nieuwe open poorten via openbare internetscans (vlag QBICLE_SHODAN_MONITOR).
 * - dagelijks: het ritme van vóór 1-12: één korte ronde per dag (QBICLE_BEWAKING_RITME=dagelijks).
 * - wekelijks: alleen de volledige scan (QBICLE_BEWAKING_DAGELIJKS=0, zoals voorheen).
 *
 * Alles van buitenaf en passief: DNS, één TLS-verbinding, de homepage. Verkeer naar een
 * adres of wat er binnen een kantoor gebeurt, zien we zo niet; dat komt in 1.1 via
 * Cloudflare, routers en de Connector. Zo staat het ook op de bewakingspagina.
 */

export type BewakingRitme = 'snel' | 'dagelijks' | 'wekelijks';

export function bewakingRitme(env: NodeJS.ProcessEnv = process.env): BewakingRitme {
  if (env.QBICLE_BEWAKING_DAGELIJKS === '0') return 'wekelijks';
  return env.QBICLE_BEWAKING_RITME === 'dagelijks' ? 'dagelijks' : 'snel';
}

/** De uurronde: alleen DNS en één TLS-verbinding per domein, licht genoeg om elk uur te doen. */
export const UUR_CHECKS = ['mail.mx', 'mail.spf', 'mail.dmarc', 'mail.dkim', 'dns.dnssec', 'dns.caa', 'tls.certificate'] as const;

/** Niet vaker dan eens per zoveel minuten een uurronde per domein (ook niet vlak na een andere ronde of scan). */
export const UUR_RONDE_MINUTEN = 55;

/** Websites: elke zoveel minuten kijken of ze bereikbaar zijn. */
export const BEREIKBAAR_MINUTEN = 5;

/** Pas na zoveel mislukte pogingen op rij melden we "niet bereikbaar" (geen vals alarm bij één hapering). */
export const BEREIKBAAR_FOUTEN_VOOR_MELDING = 2;

/** Dreigingsnieuws ophalen: elk uur bij snel, anders zoals voorheen elke ~20 uur. */
export function nieuwsIntervalUur(ritme: BewakingRitme = bewakingRitme()): number {
  return ritme === 'snel' ? 1 : 20;
}

/**
 * Na hoeveel uur zonder geslaagde controle een domein "niet gecontroleerd" is.
 * Bij snel: 6 uur (er hadden dan al 5 uurrondes moeten zijn).
 */
export function achterUurVoor(ritme: BewakingRitme): number {
  if (ritme === 'snel') return 6;
  if (ritme === 'dagelijks') return 48;
  return 8 * 24;
}

/** Ritme in gewone taal, per onderdeel van de bewakingspagina. */
export function ritmeTekst(ritme: BewakingRitme, onderdeel: 'mail' | 'certificaat' | 'website' | 'bereikbaar' | 'ontdekking' | 'nieuws' | 'poorten'): string {
  if (ritme === 'wekelijks') return onderdeel === 'nieuws' ? 'Elke dag' : 'Elke week, met de volledige scan';
  const snel = ritme === 'snel';
  switch (onderdeel) {
    case 'mail':
    case 'certificaat':
      return snel ? 'Elk uur' : 'Elke dag';
    case 'website':
      return 'Elke dag, plus de volledige scan elke week';
    case 'bereikbaar':
      return snel ? `Elke ${BEREIKBAAR_MINUTEN} minuten` : 'Nog niet: zet het snelle ritme aan';
    case 'ontdekking':
      return snel ? 'Elk uur, uit openbare certificaatlogboeken' : 'Elke dag, uit openbare certificaatlogboeken';
    case 'nieuws':
      return snel ? 'Elk uur, uit de CISA-lijst van actief misbruikte lekken' : 'Elke dag, uit de CISA-lijst van actief misbruikte lekken';
    case 'poorten':
      return 'Zodra openbare internetscans iets nieuws zien, meestal binnen een paar dagen';
  }
}

/** Korte zin bovenaan de bewakingspagina. */
export function ritmeSamenvatting(ritme: BewakingRitme): string {
  if (ritme === 'snel') return `Websites elke ${BEREIKBAAR_MINUTEN} minuten, mail, domein en certificaten elk uur, de rest elke dag en een volledige scan elke week.`;
  if (ritme === 'dagelijks') return 'Elke dag een korte controle, elke week een volledige scan.';
  return 'Elke week een volledige scan.';
}

// --- Open poorten --------------------------------------------------------------------

/**
 * Poorten die vanaf internet bijna nooit open horen te staan: overname op afstand,
 * bestanden, databases, beheer. Nieuw open = "Direct nakijken".
 */
const RISICO_POORTEN: Record<number, string> = {
  21: 'bestandsoverdracht (FTP)',
  23: 'beheer op afstand zonder versleuteling (Telnet)',
  135: 'Windows-beheer (RPC)',
  139: 'Windows-bestandsdeling',
  445: 'Windows-bestandsdeling (SMB)',
  1433: 'een database (SQL Server)',
  1521: 'een database (Oracle)',
  2375: 'Docker-beheer',
  3306: 'een database (MySQL)',
  3389: 'extern bureaublad (RDP)',
  5432: 'een database (PostgreSQL)',
  5900: 'scherm op afstand (VNC)',
  5985: 'Windows-beheer op afstand',
  6379: 'een database (Redis)',
  9200: 'een zoekdatabase (Elasticsearch)',
  11211: 'een cache (Memcached)',
  27017: 'een database (MongoDB)',
};

export interface NieuwePoort {
  poort: number;
  transport?: string;
  product?: string | null;
}

export interface PoortSignaal {
  feit: string;
  ernst: 'crit' | 'warn';
  titel: string;
  uitleg: string;
  watNu: string;
}

/** Eén signaal per nieuw geziene poort op een adres van de klant. */
export function poortSignaal(adres: string, p: NieuwePoort): PoortSignaal {
  const wat = RISICO_POORTEN[p.poort];
  const dienst = wat ?? (p.product ? `${p.product}` : `een dienst op poort ${p.poort}`);
  const bron =
    'Gezien in openbare internetscans. We hebben het zelf niet geprobeerd. Het kan zijn dat de poort er al iets eerder openstond.';
  if (wat) {
    return {
      feit: `poort.${p.poort}`,
      ernst: 'crit',
      titel: `Nieuwe open deur op ${adres}: ${wat}`,
      uitleg: `Op ${adres} is ${wat} (poort ${p.poort}) vanaf internet bereikbaar. Dat was eerder niet zo. Criminelen zoeken hier de hele dag naar; het is een bekende ingang voor inbraak en ransomware. ${bron}`,
      watNu: `Herken je dit niet? Vraag je IT-partner om poort ${p.poort} op de router of firewall dicht te zetten, en laat nakijken welk apparaat erachter zit. Is het bewust, zet het dan alleen open via een VPN.`,
    };
  }
  return {
    feit: `poort.${p.poort}`,
    ernst: 'warn',
    titel: `Nieuwe open poort op ${adres}: ${dienst}`,
    uitleg: `Op ${adres} is poort ${p.poort} vanaf internet bereikbaar${p.product ? ` (${p.product})` : ''}. Dat was eerder niet zo. ${bron}`,
    watNu: 'Klopt dit, bijvoorbeeld een nieuwe website of VPN? Klik dan op "Dit klopt". Herken je het niet, vraag je IT-partner dan om de poort dicht te zetten.',
  };
}
