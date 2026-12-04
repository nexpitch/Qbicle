import { WACHTDAGEN, type Plan } from '@qbicle/dmarc';
import type { ForWho } from '@qbicle/score';

/**
 * De DMARC-actie in gewone taal (Erik 4-12-2026: "wij regelen de techniek").
 *
 * De klant hoeft nooit zelf rapporten te lezen. Qbicle leest ze (Mail namens jou, vlag
 * QBICLE_DMARC) en het stappenplan (`maakPlan`) beslist wanneer een volgende stap veilig is.
 * Deze functie vertaalt dat plan naar één kaart: één zin, hooguit één knop.
 *
 * - meekijken-aanzetten: de rapporten komen nog niet bij ons. Ons adres erbij, verder verandert er niets.
 * - wacht: we kijken mee en er hoeft nu niets. Geen knop, ter info. Nooit groen.
 * - vraag: een afzender wacht op "is dit van jullie?".
 * - instellen: een eigen afzender komt nog niet goed door de controle.
 * - kan: alles klopt en we hebben lang genoeg meegekeken. De volgende stap kan veilig.
 * Null: niet gecontroleerd (DNS gaf geen antwoord) of al volledig beschermd. Dan blijft de
 * gewone uitleg staan; niet gecontroleerd is nooit "in orde".
 */

export type DmarcKaartSoort = 'meekijken-aanzetten' | 'wacht' | 'vraag' | 'instellen' | 'kan';

export interface DmarcKaart {
  soort: DmarcKaartSoort;
  domein: string;
  titel: string;
  /** De ene zin onder de titel. */
  zin: string;
  /** Wie het doet. */
  forWho: ForWho;
  /** Ter info: er hoeft nu niets, dus geen aandachtspunt. */
  info: boolean;
  /** Het volledige TXT-record dat erin moet (alleen bij meekijken-aanzetten en kan). */
  record: { naam: string; waarde: string } | null;
  /** Naar welke stap (2 = spam, 3 = weigeren). */
  naar: 1 | 2 | 3 | null;
  /** Knop naar de pagina Mail namens jou (bij een vraag of een dienst die nog ingesteld moet worden). */
  naarPagina: boolean;
}

interface Afzender {
  naam: string;
  /** 'onbekend': de naam is een servernaam die de afzender zelf kiest; nooit als merk tonen. */
  soort: string;
  status: 'in_orde' | 'instellen' | 'vraag' | 'nep';
}

/**
 * Rapporten komen van buiten en kunnen nagemaakt zijn (het adres staat openbaar in het record).
 * Daarom zeggen we pas "kan veilig" als ze van minstens zoveel verschillende partijen komen.
 * Let op: de partij is nu nog `org_name` uit het rapport zelf, dus ook na te maken. Dit is pas
 * echte bescherming als we alleen rapportmail met gecontroleerde afzender (SPF/DKIM van de mail)
 * meetellen. Dat is een harde voorwaarde vóór QBICLE_DMARC_VOLGENDE_STAP aan mag
 * (docs/mail-namens-jou.md).
 */
export const MIN_RAPPORTEURS = 2;

const opsomming = (namen: string[]) => (namen.length <= 1 ? (namen[0] ?? '') : `${namen.slice(0, -1).join(', ')} en ${namen.at(-1)}`);

/** Twee stappen van 14 dagen plus ruim marge: kijken we langer en hoeft er nog steeds niets, dan klopt er iets niet. */
export const MAX_WACHTDAGEN = 56;
/** Zolang na het aanmaken van ons adres mogen er nog geen rapporten zijn. Daarna: niet "wij kijken mee". */
export const STILTE_DAGEN = 7;

export function dmarcKaart(d: {
  domein: string;
  plan: Plan;
  afzenders: Afzender[];
  aantalRapporteurs?: number;
  volgendeStapAan?: boolean;
  /** Laatste rapport en aanmaakdatum van ons adres: komt er niets binnen, dan zeggen we niet "wij kijken mee". */
  laatsteRapport?: Date | null;
  adresSinds?: Date | null;
  nu?: Date;
}): DmarcKaart | null {
  const { domein, plan } = d;
  if (plan.stap === null) return null;
  const record = plan.volgende ? { naam: plan.volgende.naam, waarde: plan.volgende.record } : null;
  const basis = { domein, record: null, naar: null, naarPagina: false, info: false, forWho: 'it-partner' as ForWho };

  if (plan.stap === 0) {
    if (!record) return null;
    // Zonder geldig beleid of met dubbele regels hoort dit bij "DMARC aanzetten", niet hier.
    if (!plan.beleid) return null;
    return {
      ...basis,
      soort: 'meekijken-aanzetten',
      titel: `Laat Qbicle meekijken met de mail van ${domein}`,
      zin: d.volgendeStapAan
        ? 'Dan controleren wij of je de bescherming tegen nepmail veilig strenger kunt zetten. Er verandert niets aan jullie mail.'
        : 'Dan kijken wij mee en zie je wie er namens jullie mailt. Er verandert niets aan jullie mail.',
      record,
      naar: 1,
    };
  }

  const vragen = d.afzenders.filter((a) => a.status === 'vraag');
  const instellen = d.afzenders.filter((a) => a.status === 'instellen');

  if (plan.stap === 3) {
    if (!instellen.length) return null;
    if (instellen.some((a) => a.soort === 'onbekend')) return onbekendInstellen(basis, domein);
    const namen = opsomming(instellen.map((a) => a.naam));
    return {
      ...basis,
      soort: 'instellen',
      titel: `Laat ${namen} goed instellen voor ${domein}`,
      zin: `Mail van ${namen} komt nu niet aan. Laat dit regelen door wie die dienst voor jullie beheert.`,
      naarPagina: true,
    };
  }

  if (vragen.length) {
    // Nooit een merknaam in deze vraag: een naam uit een rapport (servernaam, DKIM-domein van een
    // mislukte handtekening) kan de afzender van nepmail zelf kiezen. Een vertrouwd klinkende naam
    // mag de klant niet tot "ja, van ons" verleiden. Op de pagina staan de details met uitleg.
    return {
      ...basis,
      soort: 'vraag',
      titel: vragen.length === 1 ? `Er gaat mail namens ${domein} via een afzender die we niet kunnen plaatsen` : `Er gaat mail namens ${domein} via ${vragen.length} afzenders die we niet kunnen plaatsen`,
      zin: 'Dat kan een dienst van jullie zijn die nog niet goed is ingesteld, of iemand die zich voordoet als jullie. Kijk het na; twijfel je, vraag het dan je IT-partner.',
      forWho: 'zelf',
      naarPagina: true,
    };
  }

  if (instellen.length) {
    if (instellen.some((a) => a.soort === 'onbekend')) return onbekendInstellen(basis, domein);
    const namen = opsomming(instellen.map((a) => a.naam));
    return {
      ...basis,
      soort: 'instellen',
      titel: `Laat ${namen} goed instellen voor ${domein}`,
      zin: `Mail van ${namen} komt nog niet goed door de controle. Laat dit eerst regelen, anders belandt die mail straks in de spam.`,
      naarPagina: true,
    };
  }

  // Alles klopt, maar "kan veilig" staat uit: de gewone kaart, waarin de IT-partner zelf meekijkt.
  if (plan.klaar && !d.volgendeStapAan) return null;
  if (plan.klaar && record && plan.volgende && (d.aantalRapporteurs ?? 0) >= MIN_RAPPORTEURS) {
    const naar = plan.volgende.naar;
    const dagen = Math.max(plan.dagenGekeken, WACHTDAGEN);
    const titel =
      plan.beleid === 'reject'
        ? `Laat de bescherming van ${domein} voor alle mail gelden`
        : naar === 2
          ? `Zet nepmail uit naam van ${domein} in de spam`
          : `Laat nepmail uit naam van ${domein} weigeren`;
    return {
      ...basis,
      soort: 'kan',
      titel,
      zin: `We hebben ${dagen} dagen meegekeken: al jullie eigen mail komt goed aan. Deze stap kan nu veilig.`,
      record,
      naar,
    };
  }

  // Wij kijken mee en er hoeft nu niets. Maar alleen als er echt iets binnenkomt: zonder recente
  // rapporten (adres ouder dan een week) of na weken zonder voortgang de gewone uitleg, waarin de
  // IT-partner zelf kijkt. Niet gecontroleerd is nooit "in orde", en ook nooit "ter info".
  const nu = (d.nu ?? new Date()).getTime();
  const dagGeleden = (x: Date | null | undefined) => (x ? (nu - x.getTime()) / 86_400_000 : Infinity);
  const stil = dagGeleden(d.laatsteRapport) > STILTE_DAGEN && dagGeleden(d.adresSinds) > STILTE_DAGEN;
  // Zonder "kan veilig" komt er geen bericht dat de stap kan: dan ook niet beloven dat het komt.
  // De gewone kaart geeft de IT-partner de stappen (securityreview PR 205).
  if (!d.volgendeStapAan || stil || plan.dagenGekeken > MAX_WACHTDAGEN) return null;
  return {
    ...basis,
    soort: 'wacht',
    titel: `Wij kijken mee met de mail van ${domein}`,
    zin:
      plan.stap === 1 && plan.stand === 'unk'
        ? 'De eerste gegevens komen meestal binnen een paar dagen binnen. Daarna laten we weten wanneer de volgende stap veilig kan.'
        : plan.klaar
          ? 'Tot nu toe komt alle eigen mail goed aan. We wachten nog op gegevens van een tweede mailpartij, zodat we het zeker weten.'
          : plan.dagenNog > 0
          ? `Over ${plan.dagenNog === 1 ? 'één dag' : `${plan.dagenNog} dagen`} laten we weten of de volgende stap veilig kan.`
          : 'We laten het weten zodra de volgende stap veilig kan.',
    forWho: 'zelf',
    info: true,
  };
}

/** Jullie zeiden "van ons" over een server die we niet kennen: eerst laten nagaan, niet blind instellen. */
function onbekendInstellen(basis: Omit<DmarcKaart, 'soort' | 'titel' | 'zin'>, domein: string): DmarcKaart {
  return {
    ...basis,
    soort: 'instellen',
    titel: `Laat een onbekende server voor ${domein} nakijken`,
    zin: 'Jullie gaven aan dat deze server van jullie is, maar we kennen hem niet. Laat je IT-partner nagaan of dat klopt voordat hij wordt ingesteld.',
    forWho: 'it-partner',
    naarPagina: true,
  };
}
