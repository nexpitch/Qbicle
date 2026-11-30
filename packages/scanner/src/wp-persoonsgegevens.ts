/**
 * Persoonsgegevens die een WordPress-site zelf bewaart: formulierinzendingen, bestellingen, accounts en reacties.
 * De Qbicle-plug-in telt alleen (aantal per jaar, oudste datum, aantal ouder dan een paar vaste termijnen) en leest
 * of verstuurt nooit de inhoud. Doel: bij een incident niet meer oude persoonsgegevens kwijtraken dan nodig.
 *
 * Geen juridisch advies: hoe lang je iets mag of moet bewaren hangt af van het doel (AVG art. 5 lid 1 e). Alleen de
 * fiscale bewaarplicht van 7 jaar voor bestellingen is een vaste regel; die houden we aan.
 */

export const PG_TERMIJNEN = [6, 12, 24, 84] as const;
export type PgTermijn = (typeof PG_TERMIJNEN)[number];

export type PgBronKey =
  | 'flamingo'
  | 'wpforms'
  | 'gravityforms'
  | 'elementor'
  | 'ninjaforms'
  | 'formidable'
  | 'fluentforms'
  | 'woocommerce'
  | 'gebruikers'
  | 'reacties'
  | 'wpmailsmtp'
  | 'postsmtp'
  | 'wpmaillogging';

export type PgSoort = 'formulier' | 'maillog' | 'bestelling' | 'account' | 'reactie';

interface BronInfo {
  naam: string;
  soort: PgSoort;
  /** Wat erin staat, in gewone taal. */
  wat: string;
  /** Hoe de webbouwer een bewaartermijn instelt. {maanden} wordt ingevuld. */
  instellen: string;
}

export const PG_BRONNEN: Record<PgBronKey, BronInfo> = {
  flamingo: {
    naam: 'Contact Form 7 (opgeslagen in Flamingo)',
    soort: 'formulier',
    wat: 'Ingevulde contactformulieren: meestal naam, e-mailadres en bericht.',
    instellen: 'Flamingo heeft geen automatische bewaartermijn: verwijder berichten ouder dan {maanden} maanden met een geplande opschoontaak, of zet Flamingo uit als de e-mail genoeg is.',
  },
  wpforms: {
    naam: 'WPForms',
    soort: 'formulier',
    wat: 'Ingevulde formulieren (inzendingen).',
    instellen: 'Verwijder inzendingen ouder dan {maanden} maanden (WPForms > Inzendingen) en stel een geplande opschoontaak in, of zet het opslaan van inzendingen uit per formulier.',
  },
  gravityforms: {
    naam: 'Gravity Forms',
    soort: 'formulier',
    wat: 'Ingevulde formulieren (inzendingen).',
    instellen: 'Per formulier: Instellingen > Personal Data > Retention Policy: inzendingen verwijderen na {maanden} maanden.',
  },
  elementor: {
    naam: 'Elementor-formulieren',
    soort: 'formulier',
    wat: 'Ingevulde Elementor-formulieren (Submissions).',
    instellen: 'Elementor heeft geen automatische bewaartermijn: verwijder inzendingen ouder dan {maanden} maanden (Elementor > Submissions) met een geplande opschoontaak, of zet "Collect Submissions" uit.',
  },
  ninjaforms: {
    naam: 'Ninja Forms',
    soort: 'formulier',
    wat: 'Ingevulde formulieren (inzendingen).',
    instellen: 'Verwijder inzendingen ouder dan {maanden} maanden en stel een geplande opschoontaak in, of zet het opslaan van inzendingen uit per formulier.',
  },
  formidable: {
    naam: 'Formidable Forms',
    soort: 'formulier',
    wat: 'Ingevulde formulieren (entries).',
    instellen: 'Verwijder entries ouder dan {maanden} maanden en stel een geplande opschoontaak in, of zet het opslaan van entries uit per formulier.',
  },
  fluentforms: {
    naam: 'Fluent Forms',
    soort: 'formulier',
    wat: 'Ingevulde formulieren (inzendingen).',
    instellen: 'Verwijder inzendingen ouder dan {maanden} maanden en stel een geplande opschoontaak in.',
  },
  woocommerce: {
    naam: 'WooCommerce-bestellingen',
    soort: 'bestelling',
    wat: 'Bestellingen met naam, adres, e-mailadres en telefoonnummer van klanten.',
    instellen:
      'WooCommerce > Instellingen > Accounts en privacy > Persoonsgegevens bewaren: voltooide bestellingen anonimiseren na 7 jaar (de fiscale bewaarplicht), mislukte, geannuleerde en openstaande bestellingen na een paar maanden naar de prullenbak, en inactieve klantaccounts verwijderen na {maanden} maanden.',
  },
  wpmailsmtp: {
    naam: 'Maillog van WP Mail SMTP',
    soort: 'maillog',
    wat: 'Kopieën van alle verzonden e-mails, dus ook de inhoud van ingevulde formulieren en bestelbevestigingen.',
    instellen: 'WP Mail SMTP > Instellingen > E-maillog: logs automatisch verwijderen na {maanden} maanden (of het log uitzetten als je het niet gebruikt).',
  },
  postsmtp: {
    naam: 'Maillog van Post SMTP',
    soort: 'maillog',
    wat: 'Kopieën van alle verzonden e-mails, dus ook de inhoud van ingevulde formulieren en bestelbevestigingen.',
    instellen: 'Post SMTP > Instellingen > Logging: bewaar alleen de laatste paar honderd berichten of zet het log uit; verwijder logs ouder dan {maanden} maanden.',
  },
  wpmaillogging: {
    naam: 'Maillog van WP Mail Logging',
    soort: 'maillog',
    wat: 'Kopieën van alle verzonden e-mails, dus ook de inhoud van ingevulde formulieren en bestelbevestigingen.',
    instellen: 'WP Mail Logging > Instellingen: logs automatisch opschonen na {maanden} maanden.',
  },
  gebruikers: {
    naam: 'Accounts op de website',
    soort: 'account',
    wat: 'Geregistreerde klanten en abonnees (geen beheerders): naam en e-mailadres.',
    instellen: 'Ruim accounts op die al langer dan {maanden} maanden niet gebruikt zijn.',
  },
  reacties: {
    naam: 'Reacties',
    soort: 'reactie',
    wat: 'Reacties onder berichten, met naam, e-mailadres en IP-adres van de schrijver (ook spam).',
    instellen: 'Verwijder spam en reacties in de prullenbak; overweeg reacties ouder dan {maanden} maanden te sluiten en IP-adressen te wissen.',
  },
};

export interface PgBronIn {
  bron: PgBronKey;
  /** Aantal per jaar, bijv. { "2021": 40, "2022": 112 }. */
  perJaar: Record<string, number>;
  /** Oudste datum (JJJJ-MM-DD). */
  oudste?: string;
  /** Aantal ouder dan 6, 12, 24 en 84 maanden. */
  ouderDan: Partial<Record<`${PgTermijn}`, number>>;
  /**
   * Ingestelde automatische opschoning in maanden: een getal als die aan staat, null als de plug-in zeker weet dat
   * die uit staat, weggelaten als het niet te lezen is (WooCommerce en Gravity Forms nu).
   */
  opschonen?: number | null;
}

export interface WpPersoonsgegevensIn {
  bronnen: PgBronIn[];
  /** Formulier-plug-ins die niets opslaan (alleen e-mail), bijv. Contact Form 7 zonder Flamingo. */
  zonderOpslag?: string[];
}

export type PgStand = 'te-oud' | 'ok' | 'info';

export interface PgBron {
  bron: PgBronKey;
  naam: string;
  soort: PgSoort;
  wat: string;
  totaal: number;
  perJaar: { jaar: number; aantal: number }[];
  oudste: string | null;
  /** Termijn waartegen we meten (maanden). */
  termijn: number;
  /** Aantal ouder dan die termijn. */
  ouder: number;
  opschonen: number | null | undefined;
  stand: PgStand;
  uitleg: string;
  instellen: string;
}

export interface PgOverzicht {
  /** Gekozen termijn voor formulieren (maanden). */
  termijn: number;
  bronnen: PgBron[];
  zonderOpslag: string[];
  totaal: number;
  teOud: number;
  oudsteJaar: number | null;
  jaren: number[];
}

/** Bestellingen: 7 jaar fiscale bewaarplicht. Formulieren: de gekozen termijn. Accounts en reacties: ter informatie. */
export function termijnVoor(soort: PgSoort, formulierTermijn: number): number {
  if (soort === 'bestelling') return 84;
  if (soort === 'formulier' || soort === 'maillog') return formulierTermijn;
  return 24;
}

const getal = (n: number) => n.toLocaleString('nl-NL');
const termijnTekst = (m: number) => (m % 12 === 0 ? `${m / 12} jaar` : `${m} maanden`);

export function beoordeelPersoonsgegevens(pg: WpPersoonsgegevensIn, formulierTermijn: number = 12): PgOverzicht {
  const bronnen: PgBron[] = [];
  for (const b of pg.bronnen) {
    const info = PG_BRONNEN[b.bron];
    if (!info) continue;
    const perJaar = Object.entries(b.perJaar)
      .map(([j, n]) => ({ jaar: Number(j), aantal: n }))
      .filter((x) => Number.isInteger(x.jaar) && x.aantal > 0)
      .sort((a, z) => a.jaar - z.jaar);
    const totaal = perJaar.reduce((s, x) => s + x.aantal, 0);
    if (!totaal) continue;
    const termijn = termijnVoor(info.soort, formulierTermijn);
    const ouder = b.ouderDan[`${termijn}` as `${PgTermijn}`] ?? 0;
    const informatief = info.soort === 'account' || info.soort === 'reactie';
    const stand: PgStand = informatief ? 'info' : ouder > 0 ? 'te-oud' : 'ok';
    const uitleg = informatief
      ? `${getal(totaal)} in totaal, waarvan ${getal(ouder)} ouder dan ${termijnTekst(termijn)}. Ter informatie: hier geldt geen vaste termijn.`
      : ouder > 0
        ? `${getal(ouder)} van de ${getal(totaal)} zijn ouder dan ${termijnTekst(termijn)}${info.soort === 'bestelling' ? ' (de fiscale bewaarplicht)' : ''}. Die heb je waarschijnlijk niet meer nodig; bij een datalek zijn ze wel kwijt.`
        : `Niets ouder dan ${termijnTekst(termijn)}.${
            b.opschonen
              ? ` Automatisch opschonen staat aan (${termijnTekst(b.opschonen)}).`
              : b.opschonen === null
                ? ' Automatisch opschonen staat uit; zonder dat groeit dit elk jaar.'
                : ' We konden niet zien of automatisch opschonen aan staat.'
          }`;
    bronnen.push({
      bron: b.bron,
      naam: info.naam,
      soort: info.soort,
      wat: info.wat,
      totaal,
      perJaar,
      oudste: b.oudste ?? null,
      termijn,
      ouder,
      opschonen: b.opschonen,
      stand,
      uitleg,
      instellen: info.instellen,
    });
  }
  const volgorde: Record<PgStand, number> = { 'te-oud': 0, ok: 1, info: 2 };
  bronnen.sort((a, z) => volgorde[a.stand] - volgorde[z.stand] || z.ouder - a.ouder);
  const jaren = [...new Set(bronnen.flatMap((b) => b.perJaar.map((x) => x.jaar)))].sort((a, z) => a - z);
  return {
    termijn: formulierTermijn,
    bronnen,
    zonderOpslag: (pg.zonderOpslag ?? []).slice(0, 10),
    totaal: bronnen.reduce((s, b) => s + b.totaal, 0),
    teOud: bronnen.filter((b) => b.stand === 'te-oud').reduce((s, b) => s + b.ouder, 0),
    oudsteJaar: jaren[0] ?? null,
    jaren,
  };
}

/** Het verzoek aan de webbouwer, per bron die iets bewaart. {maanden} vult het scherm in met de gekozen termijn. */
export function bewaartermijnBericht(site: string, o: PgOverzicht): { onderwerp: string; tekst: string } {
  const formulieren = o.bronnen.filter((b) => b.soort === 'formulier' || b.soort === 'maillog' || b.soort === 'bestelling');
  const overig = o.bronnen.filter((b) => b.soort === 'account' || b.soort === 'reactie');
  const regel = (b: PgBron) => `- ${b.naam} (${getal(b.totaal)} opgeslagen, oudste uit ${b.perJaar[0]?.jaar ?? 'onbekend'}): ${b.instellen}`;
  return {
    onderwerp: `Verzoek: bewaartermijn persoonsgegevens instellen op ${site}`,
    tekst: [
      'Hoi,',
      '',
      `Onze website ${site} bewaart persoonsgegevens die we na een tijd niet meer nodig hebben. Bij een inbraak of datalek wil je daar zo weinig mogelijk van hebben. Wil je een bewaartermijn van maximaal {maanden} maanden instellen en automatisch laten opschonen?`,
      '',
      ...formulieren.map(regel),
      ...(overig.length ? ['', 'Ook graag bekijken:', ...overig.map(regel)] : []),
      '',
      'Bestellingen bewaren we 7 jaar voor de Belastingdienst; daarna mogen ze geanonimiseerd worden.',
      '',
      'Laat je weten wanneer het is ingesteld? Qbicle controleert het daarna vanzelf.',
      '',
      'Alvast bedankt!',
    ].join('\n'),
  };
}

const BRON_KEYS = new Set(Object.keys(PG_BRONNEN));

/** Strikte controle op wat de plug-in stuurt: alleen aantallen, jaren en datums. */
export function schoonPersoonsgegevens(v: unknown, now: Date = new Date()): WpPersoonsgegevensIn | undefined {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || !Array.isArray(o.bronnen)) return undefined;
  const maxJaar = now.getUTCFullYear() + 1;
  const telling = (n: unknown) => (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 1e9 ? n : undefined);
  const bronnen: PgBronIn[] = [];
  for (const raw of o.bronnen.slice(0, 20)) {
    const b = raw as Record<string, unknown> | null;
    if (!b || typeof b.bron !== 'string' || !BRON_KEYS.has(b.bron) || bronnen.some((x) => x.bron === b.bron)) continue;
    const perJaar: Record<string, number> = {};
    if (b.perJaar && typeof b.perJaar === 'object') {
      for (const [j, n] of Object.entries(b.perJaar as Record<string, unknown>).slice(0, 40)) {
        const jaar = Number(j);
        const t = telling(n);
        if (/^\d{4}$/.test(j) && jaar >= 1995 && jaar <= maxJaar && t !== undefined) perJaar[j] = t;
      }
    }
    const ouderDan: PgBronIn['ouderDan'] = {};
    if (b.ouderDan && typeof b.ouderDan === 'object') {
      for (const t of PG_TERMIJNEN) {
        const n = telling((b.ouderDan as Record<string, unknown>)[`${t}`]);
        if (n !== undefined) ouderDan[`${t}`] = n;
      }
    }
    const oudste = typeof b.oudste === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.oudste) ? b.oudste : undefined;
    const opschonen = b.opschonen === null ? null : telling(b.opschonen) !== undefined && (b.opschonen as number) <= 1200 ? (b.opschonen as number) : undefined;
    bronnen.push({ bron: b.bron as PgBronKey, perJaar, ouderDan, ...(oudste ? { oudste } : {}), ...(opschonen !== undefined ? { opschonen } : {}) });
  }
  const zonderOpslag = Array.isArray(o.zonderOpslag)
    ? o.zonderOpslag.filter((x): x is string => typeof x === 'string').map((x) => x.replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 60)).filter(Boolean).slice(0, 10)
    : undefined;
  return { bronnen, ...(zonderOpslag?.length ? { zonderOpslag } : {}) };
}
