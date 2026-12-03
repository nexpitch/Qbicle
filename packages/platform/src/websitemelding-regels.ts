import type { MailOpmaak } from './mailsjabloon.ts';

/**
 * Mail als je website plat ligt of veel te traag is (Erik 3-12-2026). Pure regels, zonder database.
 * Ontwerp: https://claude.ai/artifact/U7YWSebPanrPuXoM9SRrxy, uitleg in docs/website-en-mail-bereikbaar.md.
 *
 * Vlag (standaard uit; dan werkt de bereikbaarheid precies zoals sinds PR 134):
 *   QBICLE_WEBSITE_MELDING=aan                voor iedereen
 *   QBICLE_WEBSITE_MELDING=<org-id>,...       alleen voor deze organisaties (bèta)
 *
 * Meten blijft licht en passief: één gewoon verzoek naar de homepage, zoals een bezoeker. De traagheid
 * komt uit dezelfde meting; er gaan geen extra verzoeken naar de website.
 */
export function websiteMeldingAan(organizationId?: string | null, env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.QBICLE_WEBSITE_MELDING ?? '').trim();
  if (!v || v === 'uit') return false;
  if (v === 'aan') return true;
  if (!organizationId) return false;
  return v.split(',').map((x) => x.trim()).includes(organizationId);
}

/** Staat de vlag voor iemand aan? Voor de worker: alleen dan hoeft hij de nieuwe regels toe te passen. */
export function websiteMeldingStand(env: Record<string, string | undefined> = process.env): { alles: boolean; orgs: string[] } {
  const v = (env.QBICLE_WEBSITE_MELDING ?? '').trim();
  if (!v || v === 'uit') return { alles: false, orgs: [] };
  if (v === 'aan') return { alles: true, orgs: [] };
  return { alles: false, orgs: v.split(',').map((x) => x.trim()).filter((x) => /^[0-9a-f-]{36}$/i.test(x)) };
}

// --- Getallen ------------------------------------------------------------------------------

/** Na de eerste mislukte meting zo snel opnieuw proberen. */
export const HERHAAL_SECONDEN = 60;
/** Pas na zoveel goede metingen op rij is een storing voorbij. */
export const HERSTEL_OP_RIJ = 3;
/** Komt een storing binnen dit aantal minuten na herstel terug, dan is het dezelfde storing. */
export const ZELFDE_STORING_MINUTEN = 60;
/** Hooguit zoveel mails per website per dag; daarna één samenvatting de volgende ochtend. */
export const MAX_MAILS_PER_DAG = 4;
/** Samenvatting van de dag ervoor: vanaf dit uur (Nederlandse tijd). */
export const SAMENVATTING_UUR = 8;
/** De eerste dagen leren we wat normaal is; dan alleen melden boven ALTIJD_TRAAG_MS. */
export const LEER_DAGEN = 2;
/** Zoveel dagen terug kijken voor het eigen normaal. */
export const NORMAAL_DAGEN = 7;
/** Traag = zoveel keer het normaal ... */
export const TRAAG_FACTOR = 3;
/** ... én minstens zo lang (ms). */
export const TRAAG_MIN_MS = 3000;
/** Hierboven is het altijd te traag, wat het normaal ook is (ms). */
export const ALTIJD_TRAAG_MS = 10_000;
/** Weer normaal = onder zoveel keer het normaal. */
export const NORMAAL_FACTOR = 1.5;
/** Zoveel metingen op rij moeten het eens zijn (traag of weer normaal). */
export const SNELHEID_OP_RIJ = 3;
/** "Zijn wij het zelf?": ligt in één ronde meer dan dit deel van de websites plat, dan ligt het bij ons. */
export const EIGEN_FOUT_DEEL = 0.2;
/** ... maar alleen als er genoeg websites in de ronde zaten om dat te zeggen. */
export const EIGEN_FOUT_MIN_WEBSITES = 10;
/**
 * Werkt ons eigen internet wel, maar ligt een groot deel tegelijk plat (bijv. één grote hoster)? Dan wachten we
 * hooguit zoveel rondes op rij (elke ronde is ongeveer een minuut) en mailen we daarna toch. Een echte grote
 * hostingstoring mag niet ongemerkt blijven.
 */
export const EIGEN_FOUT_MAX_RONDES = 3;
/** Business: elke minuut. Start en MKB: elke 5 minuten (BEREIKBAAR_MINUTEN). */
export const BUSINESS_MINUTEN = 1;

/** Middelste waarde. Leeg = null. */
export function mediaan(waarden: readonly number[]): number | null {
  if (!waarden.length) return null;
  const s = [...waarden].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
}

export type Snelheid = 'traag' | 'normaal' | 'onbekend';

/**
 * Is de website nu veel te traag, weer normaal, of zeggen de metingen nog niets?
 * - Leren (eerste LEER_DAGEN dagen of nog geen normaal): alleen ALTIJD_TRAAG_MS telt.
 * - Traag: de laatste SNELHEID_OP_RIJ metingen allemaal ≥ TRAAG_FACTOR × normaal én ≥ TRAAG_MIN_MS, of allemaal ≥ ALTIJD_TRAAG_MS.
 * - Normaal: de laatste SNELHEID_OP_RIJ metingen allemaal onder NORMAAL_FACTOR × normaal (of, bij leren, onder ALTIJD_TRAAG_MS).
 * Daartussen: 'onbekend' (een open melding blijft dan open, er komt geen nieuwe).
 */
export function beoordeelSnelheid(recent: readonly number[], normaal: number | null, leren: boolean): Snelheid {
  const r = recent.slice(-SNELHEID_OP_RIJ);
  if (r.length < SNELHEID_OP_RIJ) return 'onbekend';
  if (r.every((ms) => ms >= ALTIJD_TRAAG_MS)) return 'traag';
  if (leren || !normaal) return r.every((ms) => ms < ALTIJD_TRAAG_MS) ? 'normaal' : 'onbekend';
  const grens = Math.max(TRAAG_FACTOR * normaal, TRAAG_MIN_MS);
  if (r.every((ms) => ms >= grens)) return 'traag';
  if (r.every((ms) => ms < Math.max(NORMAAL_FACTOR * normaal, 1))) return 'normaal';
  return 'onbekend';
}

/** Zijn in deze ronde verdacht veel websites tegelijk plat? */
export function isMassaUitval(ronde: { gecontroleerd: number; neer: number }): boolean {
  return ronde.gecontroleerd >= EIGEN_FOUT_MIN_WEBSITES && ronde.neer / ronde.gecontroleerd > EIGEN_FOUT_DEEL;
}

/**
 * Ligt het aan ons? Ons eigen internet werkt niet: altijd. Te veel websites tegelijk plat terwijl ons internet
 * werkt: alleen de eerste EIGEN_FOUT_MAX_RONDES rondes op rij (`massaRondesEerder` = zoveel rondes ervoor waren
 * het ook al), daarna melden we gewoon.
 */
export function isEigenFout(ronde: { gecontroleerd: number; neer: number }, eigenInternetOk: boolean | null, massaRondesEerder = 0): boolean {
  if (eigenInternetOk === false) return true;
  return isMassaUitval(ronde) && massaRondesEerder < EIGEN_FOUT_MAX_RONDES;
}

// --- Teksten ---------------------------------------------------------------------------------

/** "7,2 s" of "0,6 seconde". */
export function seconden(ms: number, lang = false): string {
  const s = (Math.round(ms / 100) / 10).toLocaleString('nl-NL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return lang ? `${s} ${s === '1,0' ? 'seconde' : 'seconden'}` : `${s} s`;
}

/** "35 minuten", "1 uur en 5 minuten", "2 uur". */
export function storingDuur(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min} ${min === 1 ? 'minuut' : 'minuten'}`;
  const u = Math.floor(min / 60);
  const rest = min % 60;
  return rest ? `${u} uur en ${rest} ${rest === 1 ? 'minuut' : 'minuten'}` : `${u} uur`;
}

/** "09:12" (Nederlandse tijd), met datum als het niet vandaag is. */
export function storingKlok(d: Date, now = new Date()): string {
  const tz = { timeZone: 'Europe/Amsterdam' } as const;
  const tijd = d.toLocaleTimeString('nl-NL', { ...tz, hour: '2-digit', minute: '2-digit' });
  const dag = (x: Date) => x.toLocaleDateString('nl-NL', tz);
  return dag(d) === dag(now) ? tijd : `${d.toLocaleDateString('nl-NL', { ...tz, day: 'numeric', month: 'long' })} ${tijd}`;
}

export type WebsiteMailSoort = 'plat' | 'traag' | 'hersteld' | 'samenvatting';

export interface WebsiteMailInhoud {
  soort: WebsiteMailSoort;
  host: string;
  organisatie: string;
  /** Plat: begin van de storing. Hersteld: begin en eind. */
  begon?: Date;
  hersteld?: Date;
  /** Plat: korte foutzin (bijv. "Geen antwoord binnen 15 seconden."). */
  fout?: string | null;
  /** Plat: dit is de zoveelste keer binnen dezelfde storing. */
  haperingen?: number;
  /** Traag: gemeten en normaal (ms). */
  ms?: number | null;
  normaalMs?: number | null;
  /** Hersteld: was het plat of traag. */
  wasSoort?: 'plat' | 'traag';
  /** Samenvatting: hoe vaak en hoe lang gisteren. */
  keer?: number;
  minuten?: number;
}

export interface WebsiteMail {
  subject: string;
  text: string;
  opmaak: MailOpmaak;
}

/**
 * De mail in gewone taal: één zin wat er is, wat je nu doet, één knop. Bij een extern contact
 * komt er een afmeldlink onder; bij een gebruiker de link naar de instellingen.
 */
export function websiteMail(
  m: WebsiteMailInhoud,
  links: { bekijk: string; instellingen: string; afmelden?: string },
  now = new Date(),
): WebsiteMail {
  const h = m.host;
  let subject: string;
  let kop: string;
  let ernst: MailOpmaak['ernst'];
  let ernstLabel: string;
  let getal: MailOpmaak['getal'];
  const alineas: string[] = [];
  switch (m.soort) {
    case 'plat': {
      const opnieuw = (m.haperingen ?? 1) > 1;
      subject = opnieuw ? `Belangrijk: ${h} is opnieuw niet bereikbaar` : `Belangrijk: ${h} is niet bereikbaar`;
      kop = `${h} is sinds ${storingKlok(m.begon ?? now, now)} niet te openen.`;
      ernst = 'crit';
      ernstLabel = 'Direct nakijken';
      alineas.push(
        `We probeerden het twee keer op rij en kregen geen goed antwoord.${m.fout ? ` ${m.fout}` : ''} Bezoekers lopen hier nu waarschijnlijk ook tegenaan.`,
        'Bel of mail je webbouwer of hostingpartij. Werkt de website weer, dan krijg je vanzelf een mail.',
      );
      break;
    }
    case 'traag': {
      subject = `${h} is erg traag`;
      kop = `De server van ${h} doet er ${seconden(m.ms ?? 0, true)} over om te antwoorden.${m.normaalMs ? ` Normaal is dat ${seconden(m.normaalMs, true)}.` : ''}`;
      ernst = 'warn';
      ernstLabel = 'Aandacht';
      getal = { waarde: seconden(m.ms ?? 0) };
      alineas.push(
        'We maten dit drie keer op rij. Vaak ligt het aan de server of de hosting. Stuur deze mail door naar je webbouwer of hostingpartij.',
      );
      break;
    }
    case 'hersteld': {
      const begon = m.begon ?? now;
      const eind = m.hersteld ?? now;
      const duur = storingDuur(eind.getTime() - begon.getTime());
      if (m.wasSoort === 'traag') {
        subject = `${h} is weer snel`;
        kop = `${h} antwoordt sinds ${storingKlok(eind, now)} weer normaal. Hij was ${duur} erg traag.`;
      } else {
        subject = `${h} werkt weer`;
        kop = `${h} is sinds ${storingKlok(eind, now)} weer bereikbaar. Hij lag ${duur} plat (${storingKlok(begon, now)} tot ${storingKlok(eind, now)}).`;
      }
      ernst = 'ok';
      ernstLabel = 'Weer in orde';
      alineas.push(
        (m.haperingen ?? 1) > 1
          ? `De website viel in die tijd ${m.haperingen} keer weg. Vraag je hostingpartij wat de oorzaak was.`
          : 'Gebeurt dit vaker? Vraag je hostingpartij wat de oorzaak was.',
      );
      break;
    }
    case 'samenvatting': {
      subject = `${h} haperde gisteren ${m.keer} keer`;
      kop = `${h} haperde gisteren ${m.keer} keer${m.minuten ? `, samen ${storingDuur(m.minuten * 60_000)}` : ''}.`;
      ernst = 'warn';
      ernstLabel = 'Aandacht';
      alineas.push(
        `Om je niet te overspoelen sturen we hooguit ${MAX_MAILS_PER_DAG} mails per website per dag. Vraag je webbouwer of hostingpartij om naar de oorzaak te kijken.`,
      );
      break;
    }
  }
  const knop = m.soort === 'hersteld' ? 'Bekijk storingen' : 'Bekijk in Qbicle';
  const reden =
    m.soort === 'traag' || (m.soort === 'hersteld' && m.wasSoort === 'traag')
      ? `Je krijgt deze mail omdat "Website erg traag" aanstaat voor ${m.organisatie}.`
      : `Je krijgt deze mail omdat "Website niet bereikbaar" aanstaat voor ${m.organisatie}.`;
  const opmaak: MailOpmaak = {
    label: 'Bewaking',
    kop,
    ernst,
    ernstLabel,
    ...(getal ? { getal } : {}),
    blokken: [
      ...alineas.map((tekst) => ({ soort: 'alinea' as const, tekst })),
      { soort: 'knoppen', knoppen: [{ label: knop, href: links.bekijk, soort: m.soort === 'hersteld' ? 'tweede' : 'hoofd' }] },
    ],
    datum: now,
    reden,
    ...(links.afmelden ? { afmelden: links.afmelden } : { instellingen: { label: 'Uitzetten of ontvangers wijzigen', href: links.instellingen } }),
  };
  const text = [kop, ...alineas, `${knop}: ${links.bekijk}`, reden, links.afmelden ? `Geen meldingen meer ontvangen? ${links.afmelden}` : `Uitzetten of ontvangers wijzigen: ${links.instellingen}`].join('\n\n');
  return { subject, text, opmaak };
}
