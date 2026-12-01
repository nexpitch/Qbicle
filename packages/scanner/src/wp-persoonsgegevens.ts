/**
 * Persoonsgegevens die een WordPress-site zelf bewaart: formulierinzendingen, maillogs, nieuwsbrief, bestellingen,
 * accounts en reacties. De Qbicle-plug-in telt alleen (aantal per jaar en per maand, oudste datum) en leest
 * of verstuurt nooit de inhoud. Doel: bij een incident niet meer oude persoonsgegevens kwijtraken dan nodig.
 *
 * Geen juridisch advies: hoe lang je iets mag of moet bewaren hangt af van het doel (AVG art. 5 lid 1 e). Alleen de
 * fiscale bewaarplicht van 7 jaar voor bestellingen is een vaste regel; die houden we aan.
 */

/** Oude plug-in 0.2.0 telde alleen tegen deze vaste termijnen; nieuwe stuurt aantallen per maand. */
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
  | 'wpmaillogging'
  | 'mailpoet'
  | 'newsletter'
  | 'eigen';

export type PgSoort = 'formulier' | 'eigen' | 'maillog' | 'nieuwsbrief' | 'bestelling' | 'account' | 'reactie';

interface BronInfo {
  naam: string;
  soort: PgSoort;
  /** Wat erin staat, in gewone taal. */
  wat: string;
  /** Hoe de webbouwer een bewaartermijn instelt. {termijn} wordt ingevuld ("1 jaar", "18 maanden"). */
  instellen: string;
}

/**
 * Per soort: wat er na de termijn gebeurt en de standaardtermijn (maanden; null = niet opschonen).
 * Bestellingen worden nooit verwijderd maar na de fiscale bewaarplicht geanonimiseerd; bij een nieuwsbrief blijven
 * actieve inschrijvingen altijd staan; accounts en reacties schonen we standaard niet op.
 */
export const PG_SOORTEN: Record<PgSoort, { label: string; actie: string; standaard: number | null; minimum?: number }> = {
  formulier: { label: 'Formulieren', actie: 'verwijderen', standaard: 12 },
  eigen: { label: 'Eigen opslag (maatwerk)', actie: 'verwijderen', standaard: 12 },
  maillog: { label: 'Maillogs', actie: 'verwijderen', standaard: 6 },
  nieuwsbrief: { label: 'Nieuwsbrief', actie: 'afgemelde en onbevestigde adressen verwijderen (actieve inschrijvingen blijven staan)', standaard: 12 },
  bestelling: { label: 'Bestellingen', actie: 'anonimiseren (niet verwijderen)', standaard: 84, minimum: 84 },
  account: { label: 'Accounts', actie: 'accounts verwijderen die zo lang niet gebruikt zijn', standaard: null },
  reactie: { label: 'Reacties', actie: 'naam, e-mail en IP-adres wissen', standaard: null },
};

export const PG_BRONNEN: Record<PgBronKey, BronInfo> = {
  flamingo: {
    naam: 'Contact Form 7 (opgeslagen in Flamingo)',
    soort: 'formulier',
    wat: 'Ingevulde contactformulieren: meestal naam, e-mailadres en bericht.',
    instellen: 'Flamingo heeft geen automatische bewaartermijn: verwijder berichten ouder dan {termijn} met een geplande opschoontaak, of zet Flamingo uit als de e-mail genoeg is.',
  },
  wpforms: {
    naam: 'WPForms',
    soort: 'formulier',
    wat: 'Ingevulde formulieren (inzendingen).',
    instellen: 'Verwijder inzendingen ouder dan {termijn} (WPForms > Inzendingen) en stel een geplande opschoontaak in, of zet het opslaan van inzendingen uit per formulier.',
  },
  gravityforms: {
    naam: 'Gravity Forms',
    soort: 'formulier',
    wat: 'Ingevulde formulieren (inzendingen).',
    instellen: 'Per formulier: Instellingen > Personal Data > Retention Policy: inzendingen verwijderen na {termijn}.',
  },
  elementor: {
    naam: 'Elementor-formulieren',
    soort: 'formulier',
    wat: 'Ingevulde Elementor-formulieren (Submissions).',
    instellen: 'Elementor heeft geen automatische bewaartermijn: verwijder inzendingen ouder dan {termijn} (Elementor > Submissions) met een geplande opschoontaak, of zet "Collect Submissions" uit.',
  },
  ninjaforms: {
    naam: 'Ninja Forms',
    soort: 'formulier',
    wat: 'Ingevulde formulieren (inzendingen).',
    instellen: 'Verwijder inzendingen ouder dan {termijn} en stel een geplande opschoontaak in, of zet het opslaan van inzendingen uit per formulier.',
  },
  formidable: {
    naam: 'Formidable Forms',
    soort: 'formulier',
    wat: 'Ingevulde formulieren (entries).',
    instellen: 'Verwijder entries ouder dan {termijn} en stel een geplande opschoontaak in, of zet het opslaan van entries uit per formulier.',
  },
  fluentforms: {
    naam: 'Fluent Forms',
    soort: 'formulier',
    wat: 'Ingevulde formulieren (inzendingen).',
    instellen: 'Verwijder inzendingen ouder dan {termijn} en stel een geplande opschoontaak in.',
  },
  woocommerce: {
    naam: 'WooCommerce-bestellingen',
    soort: 'bestelling',
    wat: 'Bestellingen met naam, adres, e-mailadres en telefoonnummer van klanten.',
    instellen:
      'WooCommerce > Instellingen > Accounts en privacy > Persoonsgegevens bewaren: voltooide en terugbetaalde bestellingen anonimiseren na {termijn}; mislukte, geannuleerde en openstaande bestellingen na een paar maanden naar de prullenbak.',
  },
  wpmailsmtp: {
    naam: 'Maillog van WP Mail SMTP',
    soort: 'maillog',
    wat: 'Kopieën van alle verzonden e-mails, dus ook de inhoud van ingevulde formulieren en bestelbevestigingen.',
    instellen: 'WP Mail SMTP > Instellingen > E-maillog: logs automatisch verwijderen na {termijn} (of het log uitzetten als je het niet gebruikt).',
  },
  postsmtp: {
    naam: 'Maillog van Post SMTP',
    soort: 'maillog',
    wat: 'Kopieën van alle verzonden e-mails, dus ook de inhoud van ingevulde formulieren en bestelbevestigingen.',
    instellen: 'Post SMTP > Instellingen > Logging: bewaar alleen de laatste paar honderd berichten of zet het log uit; verwijder logs ouder dan {termijn}.',
  },
  wpmaillogging: {
    naam: 'Maillog van WP Mail Logging',
    soort: 'maillog',
    wat: 'Kopieën van alle verzonden e-mails, dus ook de inhoud van ingevulde formulieren en bestelbevestigingen.',
    instellen: 'WP Mail Logging > Instellingen: logs automatisch opschonen na {termijn}.',
  },
  gebruikers: {
    naam: 'Accounts op de website',
    soort: 'account',
    wat: 'Geregistreerde klanten en abonnees (geen beheerders): naam en e-mailadres. We tellen op registratiedatum; of iemand nog actief is, zien we niet.',
    instellen: 'Verwijder accounts die langer dan {termijn} niet gebruikt zijn (bij WooCommerce: Accounts en privacy > Inactieve accounts verwijderen).',
  },
  reacties: {
    naam: 'Reacties',
    soort: 'reactie',
    wat: 'Reacties onder berichten, met naam, e-mailadres en IP-adres van de schrijver (ook spam).',
    instellen: 'Verwijder spam en reacties in de prullenbak, en wis IP-adressen en e-mailadressen van reacties ouder dan {termijn}.',
  },
  eigen: {
    naam: 'Eigen tabellen in de database',
    soort: 'eigen',
    wat: 'Tabellen die je webbouwer zelf maakte (of een plug-in die we niet kennen), met kolommen die op persoonsgegevens lijken, zoals e-mail, naam of telefoon. We zien alleen de tabel- en kolomnamen en tellen de rijen; wat erin staat zien we niet.',
    instellen: 'Verwijder rijen ouder dan {termijn} met een geplande opschoontaak (WP-Cron of een databasetaak) en laat ons weten als een tabel geen persoonsgegevens bevat.',
  },
  mailpoet: {
    naam: 'MailPoet-nieuwsbrief',
    soort: 'nieuwsbrief',
    wat: 'Inschrijvingen voor de nieuwsbrief. Actieve inschrijvingen zijn nodig en blijven staan; we tellen afgemelde, onbevestigde en onbestelbare adressen apart.',
    instellen: 'MailPoet > Abonnees: verwijder afgemelde, onbevestigde en gebouncete adressen ouder dan {termijn} (MailPoet kan onbevestigde adressen ook automatisch opruimen).',
  },
  newsletter: {
    naam: 'Nieuwsbrief (Newsletter-plug-in)',
    soort: 'nieuwsbrief',
    wat: 'Inschrijvingen voor de nieuwsbrief. Actieve inschrijvingen zijn nodig en blijven staan; we tellen afgemelde, onbevestigde en onbestelbare adressen apart.',
    instellen: 'Newsletter > Abonnees: verwijder afgemelde, onbevestigde en gebouncete adressen ouder dan {termijn}.',
  },
};

export interface PgFormulierIn {
  /** ID van het formulier in de plug-in (geen persoonsgegeven). */
  id: string;
  /** Naam van het formulier zoals de beheerder die gaf. */
  naam: string;
  /** Titel van de pagina waar het formulier op staat, als bekend. */
  pagina?: string;
  /** Inzendingen per maand ("2024-03"). */
  perMaand: Record<string, number>;
  oudste?: string;
}

export interface PgBronIn {
  bron: PgBronKey;
  /** Aantal per jaar (alles), bijv. { "2021": 40, "2022": 112 }. */
  perJaar: Record<string, number>;
  /** Oudste datum (JJJJ-MM-DD). */
  oudste?: string;
  /**
   * Aantal per maand ("2024-03") van wat in aanmerking komt voor opschonen. Meestal alles; bij een nieuwsbrief alleen
   * afgemelde, onbevestigde en onbestelbare adressen. Hiermee klopt elke termijn die de klant kiest.
   */
  perMaand?: Record<string, number>;
  /** Uitsplitsing per formulier (alleen namen en aantallen), als de plug-in dat kan laten zien. */
  formulieren?: PgFormulierIn[];
  /** Plug-in 0.2.0: aantal ouder dan 6, 12, 24 en 84 maanden. */
  ouderDan?: Partial<Record<`${PgTermijn}`, number>>;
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

/**
 * Bewaartermijnen die de klant koos (maanden; null = niet opschonen). Sleutels: een soort ("formulier") voor de hele
 * sectie, of "form:<bron>:<id>" voor één formulier. Ontbreekt: de termijn van de sectie, anders de standaard.
 */
export type PgTermijnen = { [sleutel: string]: number | null | undefined };

export const PG_MAX_MAANDEN = 1200;
export const formulierSleutel = (bron: PgBronKey, id: string) => `form:${bron}:${id}` as const;

export type PgStand = 'te-oud' | 'ok' | 'bewaren';

export interface PgFormulier {
  id: string;
  sleutel: string;
  naam: string;
  pagina: string | null;
  totaal: number;
  perJaar: { jaar: number; aantal: number }[];
  oudste: string | null;
  termijn: number | null;
  /** Eigen termijn voor dit formulier (anders die van de sectie). */
  eigenTermijn: boolean;
  ouder: number;
  stand: PgStand;
}

export interface PgBron {
  bron: PgBronKey;
  naam: string;
  soort: PgSoort;
  wat: string;
  totaal: number;
  perJaar: { jaar: number; aantal: number }[];
  oudste: string | null;
  /** Termijn van de sectie in maanden, of null: niet opschonen. */
  termijn: number | null;
  /** Of de klant de termijn van de sectie zelf koos (anders de standaard). */
  zelfGekozen: boolean;
  /** Wat er na de termijn gebeurt. */
  actie: string;
  /** Aantal dat ouder is dan de termijn (en in aanmerking komt); bij formulieren opgeteld per formulier. */
  ouder: number;
  /** True als "ouder" een ondergrens is (oude plug-in zonder telling per maand). */
  ongeveer: boolean;
  /** Per formulier, of null als de plug-in dat niet kan laten zien. */
  formulieren: PgFormulier[] | null;
  opschonen: number | null | undefined;
  stand: PgStand;
  uitleg: string;
  /** Waarschuwing, bijv. korter dan de fiscale bewaarplicht. */
  let_op: string | null;
  /** Hoe de webbouwer het instelt, met de termijn van de sectie ingevuld. */
  instellen: string;
}

export interface PgOverzicht {
  bronnen: PgBron[];
  zonderOpslag: string[];
  totaal: number;
  teOud: number;
  oudsteJaar: number | null;
  jaren: number[];
}

const getal = (n: number) => n.toLocaleString('nl-NL');
export const termijnTekst = (m: number) => (m % 12 === 0 ? (m === 12 ? '1 jaar' : `${m / 12} jaar`) : m === 1 ? '1 maand' : `${m} maanden`);
const heeft = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

export function termijnVoor(soort: PgSoort, termijnen: PgTermijnen = {}): { termijn: number | null; zelfGekozen: boolean } {
  if (heeft(termijnen, soort)) return { termijn: termijnen[soort] ?? null, zelfGekozen: true };
  return { termijn: PG_SOORTEN[soort].standaard, zelfGekozen: false };
}

function grensMaand(termijn: number, now: Date): string {
  const g = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - termijn, 1));
  return `${g.getUTCFullYear()}-${String(g.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Alleen hele maanden vóór de grens tellen mee, dus nooit te veel. */
const ouderPerMaand = (perMaand: Record<string, number>, termijn: number, now: Date) => {
  const g = grensMaand(termijn, now);
  return Object.entries(perMaand).reduce((s, [m, n]) => s + (m < g ? n : 0), 0);
};

function telOuder(b: PgBronIn, termijn: number, now: Date): { ouder: number; ongeveer: boolean } {
  if (b.perMaand) return { ouder: ouderPerMaand(b.perMaand, termijn, now), ongeveer: false };
  const vast = b.ouderDan?.[`${termijn}` as `${PgTermijn}`];
  if (vast !== undefined) return { ouder: vast, ongeveer: false };
  const jaar = Number(grensMaand(termijn, now).slice(0, 4));
  return { ouder: Object.entries(b.perJaar).reduce((s, [j, n]) => s + (Number(j) < jaar ? n : 0), 0), ongeveer: true };
}

const jarenUit = (perJaar: Record<string, number>) =>
  Object.entries(perJaar)
    .map(([j, n]) => ({ jaar: Number(j), aantal: n }))
    .filter((x) => Number.isInteger(x.jaar) && x.aantal > 0)
    .sort((a, z) => a.jaar - z.jaar);

const perJaarUitMaand = (perMaand: Record<string, number>) => {
  const uit: Record<string, number> = {};
  for (const [m, n] of Object.entries(perMaand)) uit[m.slice(0, 4)] = (uit[m.slice(0, 4)] ?? 0) + n;
  return uit;
};

const standVan = (termijn: number | null, ouder: number): PgStand => (termijn === null ? 'bewaren' : ouder > 0 ? 'te-oud' : 'ok');

export function beoordeelPersoonsgegevens(pg: WpPersoonsgegevensIn, termijnen: PgTermijnen = {}, now: Date = new Date()): PgOverzicht {
  const bronnen: PgBron[] = [];
  for (const b of pg.bronnen) {
    const info = PG_BRONNEN[b.bron];
    if (!info) continue;
    const perJaar = jarenUit(b.perJaar);
    const totaal = perJaar.reduce((s, x) => s + x.aantal, 0);
    if (!totaal) continue;
    const soort = PG_SOORTEN[info.soort];
    const { termijn, zelfGekozen } = termijnVoor(info.soort, termijnen);
    const formulieren: PgFormulier[] | null = b.formulieren
      ? b.formulieren
          .map((f) => {
            const sleutel = formulierSleutel(b.bron, f.id);
            const eigenTermijn = heeft(termijnen, sleutel);
            const t = eigenTermijn ? (termijnen[sleutel] ?? null) : termijn;
            const fj = jarenUit(perJaarUitMaand(f.perMaand));
            const ouder = t === null ? 0 : ouderPerMaand(f.perMaand, t, now);
            return {
              id: f.id,
              sleutel,
              naam: f.naam,
              pagina: f.pagina ?? null,
              totaal: fj.reduce((s, x) => s + x.aantal, 0),
              perJaar: fj,
              oudste: f.oudste ?? null,
              termijn: t,
              eigenTermijn,
              ouder,
              stand: standVan(t, ouder),
            };
          })
          .filter((f) => f.totaal > 0)
          .sort((a, z) => z.totaal - a.totaal)
      : null;
    const { ouder, ongeveer } = formulieren
      ? { ouder: formulieren.reduce((s, f) => s + f.ouder, 0), ongeveer: false }
      : termijn === null
        ? { ouder: 0, ongeveer: false }
        : telOuder(b, termijn, now);
    const stand: PgStand = formulieren ? (ouder > 0 ? 'te-oud' : formulieren.every((f) => f.termijn === null) ? 'bewaren' : 'ok') : standVan(termijn, ouder);
    const ingesteld = b.opschonen
      ? ` Automatisch opschonen staat aan (${termijnTekst(b.opschonen)}).`
      : b.opschonen === null
        ? ' Automatisch opschonen staat uit.'
        : '';
    const uitleg = formulieren
      ? ouder > 0
        ? `${getal(ouder)} van de ${getal(totaal)} ${info.soort === 'eigen' ? 'rijen zijn ouder dan de termijn van hun tabel' : 'inzendingen zijn ouder dan de termijn van hun formulier'}.${ingesteld}`
        : stand === 'bewaren'
          ? `${getal(totaal)} opgeslagen. Je bewaart deze gegevens bewust.`
          : `Niets ouder dan de termijn.${ingesteld || ' Stel automatisch opschonen in, anders groeit dit elk jaar weer aan.'}`
      : termijn === null
        ? `${getal(totaal)} opgeslagen. Je bewaart deze gegevens bewust; we stellen niets voor.`
        : ouder > 0
          ? `${ongeveer ? 'Minstens ' : ''}${getal(ouder)} ${ouder === 1 ? 'is' : 'zijn'} ouder dan ${termijnTekst(termijn)}: ${soort.actie}.${ingesteld}`
          : `Niets ouder dan ${termijnTekst(termijn)}.${ingesteld || ' Stel automatisch opschonen in, anders groeit dit elk jaar weer aan.'}`;
    const kort = termijn !== null && soort.minimum && termijn < soort.minimum;
    bronnen.push({
      bron: b.bron,
      naam: info.naam,
      soort: info.soort,
      wat: info.wat,
      totaal,
      perJaar,
      oudste: b.oudste ?? null,
      termijn,
      zelfGekozen,
      actie: soort.actie,
      ouder,
      ongeveer,
      formulieren,
      opschonen: b.opschonen,
      stand,
      uitleg,
      let_op: kort ? `Korter dan de fiscale bewaarplicht van ${termijnTekst(soort.minimum!)}. Bestellingen moet je voor de Belastingdienst zo lang bewaren.` : null,
      instellen: info.instellen.replaceAll('{termijn}', termijn === null ? 'de termijn per formulier' : termijnTekst(termijn)),
    });
  }
  const volgorde: Record<PgStand, number> = { 'te-oud': 0, ok: 1, bewaren: 2 };
  bronnen.sort((a, z) => volgorde[a.stand] - volgorde[z.stand] || z.ouder - a.ouder);
  const jaren = [...new Set(bronnen.flatMap((b) => b.perJaar.map((x) => x.jaar)))].sort((a, z) => a - z);
  return {
    bronnen,
    zonderOpslag: (pg.zonderOpslag ?? []).slice(0, 10),
    totaal: bronnen.reduce((s, b) => s + b.totaal, 0),
    teOud: bronnen.reduce((s, b) => s + b.ouder, 0),
    oudsteJaar: jaren[0] ?? null,
    jaren,
  };
}

/** Per soort gegevens (sectie): de bronnen, de termijn en hoeveel er ouder is. Volgorde zoals in PG_SOORTEN. */
export function perSoort(o: PgOverzicht): { soort: PgSoort; label: string; actie: string; termijn: number | null; zelfGekozen: boolean; ouder: number; totaal: number; bronnen: PgBron[] }[] {
  return (Object.keys(PG_SOORTEN) as PgSoort[])
    .map((soort) => {
      const bronnen = o.bronnen.filter((b) => b.soort === soort);
      const eerste = bronnen[0];
      return {
        soort,
        label: PG_SOORTEN[soort].label,
        actie: PG_SOORTEN[soort].actie,
        termijn: eerste ? eerste.termijn : PG_SOORTEN[soort].standaard,
        zelfGekozen: eerste?.zelfGekozen ?? false,
        ouder: bronnen.reduce((s, b) => s + b.ouder, 0),
        totaal: bronnen.reduce((s, b) => s + b.totaal, 0),
        bronnen,
      };
    })
    .filter((x) => x.bronnen.length);
}

const tt = (t: number | null) => (t === null ? 'niet opschonen' : termijnTekst(t));

/** Het verzoek aan de webbouwer met precies de termijnen per sectie (en per formulier) die de klant opsloeg. */
export function bewaartermijnBericht(site: string, o: PgOverzicht): { onderwerp: string; tekst: string } | null {
  const secties = perSoort(o);
  const opschonen = secties.filter((x) => x.termijn !== null || x.bronnen.some((b) => b.formulieren?.some((f) => f.termijn !== null)));
  if (!opschonen.length) return null;
  const bewaren = secties.filter((x) => !opschonen.includes(x));
  return {
    onderwerp: `Verzoek: bewaartermijnen persoonsgegevens instellen op ${site}`,
    tekst: [
      'Hoi,',
      '',
      `Onze website ${site} bewaart persoonsgegevens die we na een tijd niet meer nodig hebben. Bij een inbraak of datalek wil je daar zo weinig mogelijk van hebben. Wil je per onderdeel deze bewaartermijn instellen en het opschonen automatisch laten gebeuren?`,
      ...opschonen.flatMap((x) => [
        '',
        `${x.label}: ${x.actie} na ${tt(x.termijn)} (nu ${getal(x.totaal)} opgeslagen, ${getal(x.ouder)} ouder)`,
        ...x.bronnen.flatMap((b) => [
          `- ${b.naam}: ${b.instellen}`,
          ...(b.formulieren ?? []).map((f) => `  - ${f.naam}${f.pagina ? ` (pagina ${f.pagina})` : ''}: ${tt(f.termijn)} (${getal(f.totaal)} inzendingen, ${getal(f.ouder)} ouder)`),
        ]),
      ]),
      ...(bewaren.length ? ['', `Niet opschonen (bewaren we bewust): ${bewaren.map((x) => x.label.toLowerCase()).join(', ')}.`] : []),
      '',
      'Laat je weten wanneer het is ingesteld? Qbicle controleert het daarna vanzelf.',
      '',
      'Alvast bedankt!',
    ].join('\n'),
  };
}

const BRON_KEYS = new Set(Object.keys(PG_BRONNEN));
const FORM_ID = /^[A-Za-z0-9_-]{1,64}$/;
const FORM_SLEUTEL = /^form:([a-z0-9]+):([A-Za-z0-9_-]{1,64})$/;

/** Controle op de termijnen die de klant instelt: bekende soorten of formulieren, hele maanden 1 tot 1200, of null. */
export function schoonTermijnen(v: unknown): PgTermijnen | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const uit: Record<string, number | null> = {};
  const rijen = Object.entries(v as Record<string, unknown>);
  if (rijen.length > 500) return null;
  for (const [k, w] of rijen) {
    const f = FORM_SLEUTEL.exec(k);
    if (!(k in PG_SOORTEN) && !(f && BRON_KEYS.has(f[1]!))) return null;
    if (w === null) uit[k] = null;
    else if (typeof w === 'number' && Number.isInteger(w) && w >= 1 && w <= PG_MAX_MAANDEN) uit[k] = w;
    else return null;
  }
  return uit;
}

/** Strikte controle op wat de plug-in stuurt: alleen aantallen, jaren, maanden, datums en formuliernamen. */
export function schoonPersoonsgegevens(v: unknown, now: Date = new Date()): WpPersoonsgegevensIn | undefined {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || !Array.isArray(o.bronnen)) return undefined;
  const maxJaar = now.getUTCFullYear() + 1;
  const telling = (n: unknown) => (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 1e9 ? n : undefined);
  const datum = (d: unknown) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined);
  const tekst = (t: unknown, max: number) => (typeof t === 'string' ? t.replace(/[^\p{L}\p{N} .,:;!?()&'/_+·-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const maanden = (v: unknown) => {
    const uit: Record<string, number> = {};
    if (v && typeof v === 'object') {
      for (const [m, n] of Object.entries(v as Record<string, unknown>).slice(0, 480)) {
        const t = telling(n);
        const jaar = Number(m.slice(0, 4));
        if (/^\d{4}-(0[1-9]|1[0-2])$/.test(m) && jaar >= 1995 && jaar <= maxJaar && t !== undefined) uit[m] = t;
      }
    }
    return uit;
  };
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
    const perMaand = b.perMaand && typeof b.perMaand === 'object' ? maanden(b.perMaand) : undefined;
    let formulieren: PgFormulierIn[] | undefined;
    if (Array.isArray(b.formulieren)) {
      formulieren = [];
      for (const fr of b.formulieren.slice(0, 50)) {
        const f = fr as Record<string, unknown> | null;
        const id = f && (typeof f.id === 'string' || typeof f.id === 'number') ? String(f.id) : '';
        if (!f || !FORM_ID.test(id) || formulieren.some((x) => x.id === id)) continue;
        const pagina = tekst(f.pagina, 100);
        const oudste = datum(f.oudste);
        formulieren.push({ id, naam: tekst(f.naam, 100) || `Formulier ${id}`, ...(pagina ? { pagina } : {}), perMaand: maanden(f.perMaand), ...(oudste ? { oudste } : {}) });
      }
    }
    let ouderDan: PgBronIn['ouderDan'];
    if (b.ouderDan && typeof b.ouderDan === 'object') {
      ouderDan = {};
      for (const t of PG_TERMIJNEN) {
        const n = telling((b.ouderDan as Record<string, unknown>)[`${t}`]);
        if (n !== undefined) ouderDan[`${t}`] = n;
      }
    }
    const oudste = datum(b.oudste);
    const opschonen = b.opschonen === null ? null : telling(b.opschonen) !== undefined && (b.opschonen as number) <= PG_MAX_MAANDEN ? (b.opschonen as number) : undefined;
    bronnen.push({
      bron: b.bron as PgBronKey,
      perJaar,
      ...(perMaand ? { perMaand } : {}),
      ...(formulieren ? { formulieren } : {}),
      ...(ouderDan ? { ouderDan } : {}),
      ...(oudste ? { oudste } : {}),
      ...(opschonen !== undefined ? { opschonen } : {}),
    });
  }
  const zonderOpslag = Array.isArray(o.zonderOpslag)
    ? o.zonderOpslag.filter((x): x is string => typeof x === 'string').map((x) => x.replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 60)).filter(Boolean).slice(0, 10)
    : undefined;
  return { bronnen, ...(zonderOpslag?.length ? { zonderOpslag } : {}) };
}
