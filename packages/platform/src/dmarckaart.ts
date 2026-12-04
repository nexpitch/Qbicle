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
  status: 'in_orde' | 'instellen' | 'vraag' | 'nep';
}

const opsomming = (namen: string[]) => (namen.length <= 1 ? (namen[0] ?? '') : `${namen.slice(0, -1).join(', ')} en ${namen.at(-1)}`);

export function dmarcKaart(d: { domein: string; plan: Plan; afzenders: Afzender[] }): DmarcKaart | null {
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
      zin: 'Dan controleren wij of je de bescherming tegen nepmail veilig strenger kunt zetten. Er verandert niets aan jullie mail.',
      record,
      naar: 1,
    };
  }

  const vragen = d.afzenders.filter((a) => a.status === 'vraag');
  const instellen = d.afzenders.filter((a) => a.status === 'instellen');

  if (plan.stap === 3) {
    if (!instellen.length) return null;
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
    const een = vragen.length === 1;
    return {
      ...basis,
      soort: 'vraag',
      titel: een ? `Gebruiken jullie ${vragen[0]!.naam}?` : `Zijn deze ${vragen.length} afzenders van jullie?`,
      zin: een
        ? `Er gaat mail namens ${domein} via ${vragen[0]!.naam}. Laat ons weten of dat klopt, dan kunnen we verder.`
        : `Er gaat mail namens ${domein} via ${vragen.length} afzenders die we niet kennen. Laat ons weten of ze van jullie zijn, dan kunnen we verder.`,
      forWho: 'zelf',
      naarPagina: true,
    };
  }

  if (instellen.length) {
    const namen = opsomming(instellen.map((a) => a.naam));
    return {
      ...basis,
      soort: 'instellen',
      titel: `Laat ${namen} goed instellen voor ${domein}`,
      zin: `Mail van ${namen} komt nog niet goed door de controle. Laat dit eerst regelen, anders belandt die mail straks in de spam.`,
      naarPagina: true,
    };
  }

  if (plan.klaar && record && plan.volgende) {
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

  // Wij kijken mee en er hoeft nu niets.
  return {
    ...basis,
    soort: 'wacht',
    titel: `Wij kijken mee met de mail van ${domein}`,
    zin:
      plan.stap === 1 && plan.stand === 'unk'
        ? 'De eerste gegevens komen meestal binnen een paar dagen binnen. Daarna laten we weten wanneer de volgende stap veilig kan.'
        : plan.dagenNog > 0
          ? `Over ${plan.dagenNog === 1 ? 'één dag' : `${plan.dagenNog} dagen`} laten we weten of de volgende stap veilig kan.`
          : 'We laten het weten zodra de volgende stap veilig kan.',
    forWho: 'zelf',
    info: true,
  };
}
