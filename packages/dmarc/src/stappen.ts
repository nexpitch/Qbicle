import type { AfzenderSoort } from './afzenders.ts';

/**
 * Het stappenplan naar volledige bescherming, in drie stappen:
 *   1. Rapporten aan: "p=none" met ons adres. Er verandert nog niets aan de mail.
 *   2. Verdacht in spam: "p=quarantine".
 *   3. Weigeren: "p=reject". Nepmail uit jullie naam komt niet meer aan.
 * We raden pas een volgende stap aan als de rapporten laten zien dat alle eigen mail goed
 * aankomt, er geen afzender meer op een antwoord wacht, en we lang genoeg gekeken hebben.
 * Niet gecontroleerd (DNS gaf geen antwoord) is nooit "in orde".
 */

import type { Beleid } from './rapport.ts';
export type Oordeel = 'van_ons' | 'niet_van_ons';

/** Zo lang kijken we minstens mee vóór een volgende stap. */
export const WACHTDAGEN = 14;
/** Zo'n deel van de mail van een eigen afzender moet goed door DMARC komen. */
export const DREMPEL_GESLAAGD = 0.98;

export interface AfzenderStand {
  sleutel: string;
  naam: string;
  soort: AfzenderSoort;
  /** Herkend uit de lijst van bekende diensten. */
  bekend: boolean;
  /** Berichten in de meetperiode. */
  aantal: number;
  /** Waarvan goed door DMARC (DKIM of SPF gealigneerd). */
  geslaagd: number;
  oordeel: Oordeel | null;
  eerstGezien: Date;
  instellen: string | null;
}

export type AfzenderStatus = 'in_orde' | 'instellen' | 'vraag' | 'nep';

export function afzenderStatus(a: Pick<AfzenderStand, 'aantal' | 'geslaagd' | 'oordeel'>): AfzenderStatus {
  if (a.oordeel === 'niet_van_ons') return 'nep';
  const deel = a.aantal > 0 ? a.geslaagd / a.aantal : 0;
  if (deel >= DREMPEL_GESLAAGD) return 'in_orde';
  return a.oordeel === 'van_ons' ? 'instellen' : 'vraag';
}

export function parseTags(record: string): Map<string, string> {
  const tags = new Map<string, string>();
  for (const deel of record.split(';')) {
    const i = deel.indexOf('=');
    if (i < 0) continue;
    const k = deel.slice(0, i).trim().toLowerCase();
    const v = deel.slice(i + 1).trim();
    if (k && !tags.has(k)) tags.set(k, v);
  }
  return tags;
}

export function bouwRecord(tags: Map<string, string>): string {
  const volgorde = ['v', 'p', 'sp', 'pct', 'rua', 'ruf', 'adkim', 'aspf', 'fo', 'ri', 'np'];
  const sleutels = [...tags.keys()].sort((a, b) => {
    const ia = volgorde.indexOf(a);
    const ib = volgorde.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  return sleutels.map((k) => `${k}=${tags.get(k)}`).join('; ');
}

/** Staat ons adres in rua? (mailto:, hoofdletterongevoelig, eventueel met !grootte) */
export function heeftOnsAdres(rua: string | undefined, onsAdres: string): boolean {
  if (!rua) return false;
  return rua
    .split(',')
    .map((x) => x.trim().toLowerCase().replace(/^mailto:/, '').replace(/!.*$/, ''))
    .includes(onsAdres.toLowerCase());
}

function voegAdresToe(tags: Map<string, string>, onsAdres: string): void {
  const rua = tags.get('rua');
  if (heeftOnsAdres(rua, onsAdres)) return;
  tags.set('rua', rua ? `${rua},mailto:${onsAdres}` : `mailto:${onsAdres}`);
}

export interface PlanInput {
  domein: string;
  /** Het DMARC-record nu in DNS; null = er is er geen. 'mislukt' = DNS gaf geen antwoord. */
  dns: { status: 'ok'; records: string[] } | { status: 'mislukt' };
  onsAdres: string;
  /** Eerste rapport dat we voor dit domein kregen. */
  eersteRapport: Date | null;
  /** Sinds wanneer de rapporten het huidige beleid (p=) laten zien. */
  beleidSinds: Date | null;
  afzenders: AfzenderStand[];
  nu?: Date;
}

export interface VolgendeStap {
  /** De stap waar het domein naartoe gaat (1, 2 of 3). */
  naar: 1 | 2 | 3;
  titel: string;
  /** Wat er verandert, in één zin. */
  uitleg: string;
  /** TXT-record: naam en volledige waarde. */
  naam: string;
  record: string;
  /** Tekst om door te sturen aan wie de DNS beheert. */
  kopieertekst: string;
}

export interface Plan {
  /** In welke stap staat het domein: 0 = nog geen rapporten, 3 = volledig beschermd. null = niet gecontroleerd. */
  stap: 0 | 1 | 2 | 3 | null;
  beleid: Beleid | null;
  stand: 'ok' | 'warn' | 'crit' | 'unk';
  label: string;
  zin: string;
  /** Mag de volgende stap nu? Zo niet: waarom (gewone taal). */
  klaar: boolean;
  wachtOp: string[];
  volgende: VolgendeStap | null;
  /** Dagen dat we al meekijken (sinds het eerste rapport). */
  dagenGekeken: number;
  /** Zoveel dagen kijken we nog mee voordat de volgende stap kan (0 = niet wachten op tijd). */
  dagenNog: number;
}

const STAP_TITEL: Record<1 | 2 | 3, string> = {
  1: 'Rapporten aanzetten',
  2: 'Verdachte mail naar de spam',
  3: 'Nepmail weigeren',
};

const STAP_UITLEG: Record<1 | 2 | 3, string> = {
  1: 'Er verandert nog niets aan jullie mail. Ontvangers sturen ons elke dag een rapport over wie er namens jullie mailt.',
  2: 'Mail die zich voordoet als jullie, maar niet van jullie komt, gaat bij de ontvanger naar de spam.',
  3: 'Mail die zich voordoet als jullie, maar niet van jullie komt, wordt geweigerd. Dit is volledige bescherming.',
};

function volgende(domein: string, tags: Map<string, string>, naar: 1 | 2 | 3, onsAdres: string): VolgendeStap {
  const t = new Map(tags);
  t.set('v', 'DMARC1');
  if (naar === 1) {
    if (!t.has('p') || !['none', 'quarantine', 'reject'].includes((t.get('p') ?? '').toLowerCase())) t.set('p', 'none');
  } else {
    t.set('p', naar === 2 ? 'quarantine' : 'reject');
    // Volledig: geen gedeeltelijk percentage en subdomeinen niet uitgezonderd.
    t.delete('pct');
    if ((t.get('sp') ?? '').toLowerCase() === 'none') t.delete('sp');
  }
  voegAdresToe(t, onsAdres);
  const record = bouwRecord(t);
  const naam = `_dmarc.${domein}`;
  return {
    naar,
    titel: STAP_TITEL[naar],
    uitleg: STAP_UITLEG[naar],
    naam,
    record,
    kopieertekst:
      `Hoi, wil je in de DNS van ${domein} het TXT-record op ${naam} instellen op:\n\n${record}\n\n` +
      `Staat er al een DMARC-record, vervang dat dan (er mag er maar één zijn). Dit is stap ${naar} van 3 naar volledige bescherming tegen nepmail uit onze naam. Bedankt!`,
  };
}

const dagenTussen = (a: Date, b: Date) => Math.floor((b.getTime() - a.getTime()) / 86_400_000);

export function maakPlan(i: PlanInput): Plan {
  const nu = i.nu ?? new Date();
  const dagenGekeken = i.eersteRapport ? Math.max(0, dagenTussen(i.eersteRapport, nu)) : 0;
  const basis = { dagenGekeken, dagenNog: 0 };
  if (i.dns.status === 'mislukt') {
    return { ...basis, stap: null, beleid: null, stand: 'unk', label: 'Niet gecontroleerd', zin: `We konden het DMARC-record van ${i.domein} nu niet opvragen. Dat is niet hetzelfde als in orde; we proberen het later opnieuw.`, klaar: false, wachtOp: [], volgende: null };
  }
  const geldig = i.dns.records.filter((r) => /^v=dmarc1(\s*;|\s*$)/i.test(r.trim()));
  if (geldig.length > 1) {
    return { ...basis, stap: 0, beleid: null, stand: 'crit', label: 'Werkt niet', zin: `Er staan ${geldig.length} DMARC-records op _dmarc.${i.domein}. Er mag er maar één zijn; ontvangers negeren ze nu allemaal.`, klaar: true, wachtOp: [], volgende: volgende(i.domein, parseTags(geldig[0]!), 1, i.onsAdres) };
  }
  const tags = geldig[0] ? parseTags(geldig[0]) : new Map<string, string>();
  const p = (tags.get('p') ?? '').toLowerCase();
  const beleid: Beleid | null = p === 'none' || p === 'quarantine' || p === 'reject' ? p : null;

  // Stap 0: nog geen (geldig) record, of de rapporten komen niet bij ons.
  if (!beleid || !heeftOnsAdres(tags.get('rua'), i.onsAdres)) {
    const zin = !geldig[0]
      ? `${i.domein} heeft nog geen DMARC. Iedereen kan nu mail versturen die van jullie lijkt te komen, en jullie zien het niet.`
      : !beleid
        ? `Het DMARC-record van ${i.domein} mist een geldig beleid, daardoor negeren ontvangers het.`
        : `${i.domein} heeft DMARC, maar de rapporten komen nog niet bij Qbicle. Voeg ons adres toe; het bestaande beleid blijft hetzelfde.`;
    return { ...basis, stap: 0, beleid, stand: beleid === 'reject' ? 'ok' : 'warn', label: 'Stap 1 van 3', zin, klaar: true, wachtOp: [], volgende: volgende(i.domein, tags, 1, i.onsAdres) };
  }

  if (!i.eersteRapport) {
    return {
      ...basis,
      dagenNog: WACHTDAGEN,
      stap: 1,
      beleid,
      stand: 'unk',
      label: 'Wacht op rapporten',
      zin: 'Ons adres staat goed. De eerste rapporten komen meestal binnen één tot twee dagen, zodra er mail van jullie verstuurd is.',
      klaar: false,
      wachtOp: ['Nog geen rapporten ontvangen.'],
      volgende: null,
    };
  }

  const pct = tags.has('pct') ? Number(tags.get('pct')) : 100;
  const spNone = (tags.get('sp') ?? '').toLowerCase() === 'none';
  const volledig = beleid === 'reject' && (!Number.isFinite(pct) || pct >= 100) && !spNone;
  const statussen = i.afzenders.map((a) => ({ a, s: afzenderStatus(a) }));
  const vragen = statussen.filter((x) => x.s === 'vraag');
  const instellen = statussen.filter((x) => x.s === 'instellen');

  if (volledig) {
    const nep = statussen.filter((x) => x.s === 'nep' || x.s === 'vraag').length;
    return {
      ...basis,
      stap: 3,
      beleid,
      stand: instellen.length ? 'warn' : 'ok',
      label: instellen.length ? 'Eigen mail komt niet aan' : 'Volledig beschermd',
      zin: instellen.length
        ? `${i.domein} weigert nepmail, maar ook mail van ${instellen.map((x) => x.a.naam).join(', ')} komt niet goed aan. Stel die dienst goed in.`
        : nep
          ? `${i.domein} weigert nepmail. Ontvangers weigerden de afgelopen weken mail van ${nep === 1 ? 'één onbekende afzender' : `${nep} onbekende afzenders`}.`
          : `${i.domein} weigert nepmail uit jullie naam. We blijven meekijken en melden het als er een nieuwe afzender opduikt.`,
      klaar: false,
      wachtOp: [],
      volgende: null,
    };
  }

  const wachtOp: string[] = [];
  // Strenger dan none maar nog geen rapport onder dit beleid: dan hebben we het nog niet gezien.
  // Niet terugvallen op het eerste rapport ooit, anders sla je de wachttijd onder quarantine over.
  const sinds = beleid === 'none' ? i.eersteRapport : i.beleidSinds;
  const gekeken = sinds ? dagenTussen(sinds, nu) : 0;
  const dagenNog = Math.max(0, WACHTDAGEN - gekeken);
  if (gekeken < WACHTDAGEN) {
    const nog = WACHTDAGEN - gekeken;
    wachtOp.push(`We kijken nog ${nog === 1 ? 'één dag' : `${nog} dagen`} mee, zodat ook mail die maar af en toe gaat (facturen, nieuwsbrief) in beeld is.`);
  }
  if (vragen.length) wachtOp.push(vragen.length === 1 ? `Eén afzender wacht op jullie antwoord: ${vragen[0]!.a.naam}.` : `${vragen.length} afzenders wachten op jullie antwoord.`);
  for (const x of instellen) wachtOp.push(`${x.a.naam} is van jullie, maar nog niet goed ingesteld.`);

  const naar: 2 | 3 = beleid === 'none' ? 2 : 3;
  const klaar = wachtOp.length === 0;
  const stap = beleid === 'none' ? 1 : 2;
  return {
    ...basis,
    dagenNog,
    stap,
    beleid,
    // Nog niet volledig beschermd is nooit groen, ook niet als alles klopt.
    stand: 'warn',
    label: `Stap ${naar} van 3`,
    zin: klaar
      ? beleid === 'reject'
        ? `Bijna klaar: het beleid geldt nog niet voor alle mail of niet voor subdomeinen. Zet het volledig aan.`
        : `Alle eigen mail komt goed aan. ${i.domein} kan de volgende stap zetten: ${STAP_TITEL[naar].toLowerCase()}.`
      : vragen.length
        ? `${vragen.length === 1 ? 'Eén afzender' : `${vragen.length} afzenders`} verstuurde${vragen.length === 1 ? '' : 'n'} mail namens ${i.domein} die niet goed door de controle kwam. Is dat van jullie?`
        : instellen.length
          ? `Mail van ${instellen.map((x) => x.a.naam).join(', ')} komt nog niet goed door de controle. Stel dat eerst in, anders belandt die mail straks in de spam.`
          : `We kijken mee. Tot nu toe komt alle eigen mail goed aan.`,
    klaar,
    wachtOp,
    volgende: volgende(i.domein, tags, naar, i.onsAdres),
  };
}
