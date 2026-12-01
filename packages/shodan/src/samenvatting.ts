import type { Waarneming } from './waarneming.ts';

/**
 * Eén getal, één zin, één knop (docs/ontwerpregels.md) voor de Shodan-waarnemingen van
 * een organisatie. Het getal is het aantal diensten dat aandacht vraagt (nu dichtzetten
 * of nalopen). Nul aandachtspunten is nooit "in orde": Shodan ziet niet alles.
 */
export interface Samenvatting {
  getal: number | null;
  /** 'crit' en 'warn' zoals elders; 'unk' = we weten het (nog) niet. Nooit 'ok'. */
  soort: 'crit' | 'warn' | 'unk';
  zin: string;
  knop: 'toevoegen' | 'bewijs' | 'bekijk';
}

export interface AdresStand {
  actief: boolean;
  waarneming: Waarneming | null;
}

export const NIET_GEZIEN_IS_NIET_IN_ORDE =
  'Dat betekent niet dat alles dicht is: Shodan kijkt af en toe en niet naar elke poort.';

export function samenvatting(adressen: AdresStand[]): Samenvatting {
  const actief = adressen.filter((a) => a.actief);
  if (adressen.length === 0) {
    return { getal: null, soort: 'unk', zin: 'Voeg de vaste IP-adressen van je kantoor of servers toe, dan laten we zien wat Shodan daar van buiten ziet.', knop: 'toevoegen' };
  }
  if (actief.length === 0) {
    return { getal: null, soort: 'unk', zin: 'Nog geen adres is bevestigd. Rond het bewijs af, dan halen we de gegevens op.', knop: 'bewijs' };
  }
  const opgehaald = actief.filter((a) => a.waarneming);
  if (opgehaald.length === 0) {
    return { getal: null, soort: 'unk', zin: 'We halen de gegevens bij Shodan op. Dat gebeurt binnen een dag.', knop: 'bekijk' };
  }
  const diensten = opgehaald.flatMap((a) => a.waarneming!.diensten);
  const crit = diensten.filter((d) => d.urgentie === 'crit').length;
  const warn = diensten.filter((d) => d.urgentie === 'warn').length;
  const nogNiet = actief.length - opgehaald.length;
  const staart = nogNiet ? ` Van ${nogNiet} ${nogNiet === 1 ? 'adres' : 'adressen'} hebben we nog geen gegevens.` : '';
  if (crit) {
    return {
      getal: crit + warn,
      soort: 'crit',
      zin:
        `Shodan zag ${crit === 1 ? 'een dienst' : `${crit} diensten`} die niet open op internet ${crit === 1 ? 'hoort' : 'horen'}. Zet ${crit === 1 ? 'die' : 'ze'} vandaag dicht.` +
        (warn ? ` Daarnaast ${warn === 1 ? 'een dienst' : `${warn} diensten`} om na te lopen.` : '') +
        staart,
      knop: 'bekijk',
    };
  }
  if (warn) {
    return { getal: warn, soort: 'warn', zin: `Shodan zag ${warn === 1 ? 'een dienst' : `${warn} diensten`} om na te lopen.${staart}`, knop: 'bekijk' };
  }
  const zin = diensten.length
    ? `Shodan zag ${diensten.length === 1 ? 'een dienst' : `${diensten.length} diensten`}, geen daarvan vraagt nu actie. ${NIET_GEZIEN_IS_NIET_IN_ORDE}`
    : `Shodan zag op je adressen geen open diensten. ${NIET_GEZIEN_IS_NIET_IN_ORDE}`;
  return { getal: 0, soort: 'unk', zin: zin + staart, knop: 'bekijk' };
}
