import { PROFIELEN, type Profiel } from './poorten.ts';

/**
 * Het korte overzicht dat de klant ziet vóór het tekenen: wat we gaan doen,
 * hoe lang het duurt, wat de kans op hinder is en wat we nooit doen.
 */
export interface ImpactOverzicht {
  adressen: number;
  poortenPerAdres: number;
  verbindingen: number;
  /** Geschatte duur in minuten (bovengrens, inclusief time-outs). */
  minuten: number;
  perSeconde: number;
  wat: string[];
  nooit: string[];
  risico: string[];
  advies: string[];
}

export const STANDAARD_PER_SECONDE = 10;
export const TIMEOUT_MS = 3000;

export function impactOverzicht(adressen: number, profiel: Profiel, perSeconde = STANDAARD_PER_SECONDE): ImpactOverzicht {
  const poorten = PROFIELEN[profiel].length;
  const verbindingen = adressen * poorten;
  // Bovengrens: alles gefilterd (elke poging wacht de time-out af), max 2 tegelijk per adres.
  const seconden = Math.max(verbindingen / perSeconde, (poorten * TIMEOUT_MS) / 1000 / 2);
  return {
    adressen,
    poortenPerAdres: poorten,
    verbindingen,
    minuten: Math.max(1, Math.ceil(seconden / 60)),
    perSeconde,
    wat: [
      `We proberen per adres ${poorten} bekende poorten één keer te openen, zoals een browser of mailprogramma dat ook doet.`,
      'Als een dienst zichzelf meteen voorstelt (bijvoorbeeld een mailserver of SSH), noteren we die eerste regel. We sturen zelf niets mee.',
      `Hooguit ${perSeconde} verbindingen per seconde voor de hele scan, en hooguit 2 tegelijk per adres.`,
      'Alleen vanaf onze vaste scanadressen, zodat je ons in je firewall of logboek herkent.',
    ],
    nooit: [
      'Geen inlogpogingen en geen wachtwoorden raden.',
      'Geen aanvallen, geen exploits en geen kwetsbaarheden uitproberen.',
      'Geen overbelasting: geen stresstest, geen herhaalde pogingen.',
      'Geen adressen buiten deze opdracht, en nooit gedeelde adressen van hosters of CDN\'s.',
    ],
    risico: [
      'Bij moderne apparatuur merk je niets.',
      'Heel oude of goedkope apparaten (oude printers, camera\'s, recorders, industriële besturing, oude routers) kunnen in zeldzame gevallen even haperen of herstarten.',
      'Een firewall of inbraakdetectie kan de scan melden of ons adres tijdelijk blokkeren. Dat is normaal en geen schade.',
    ],
    advies: [
      'Kies een tijdvenster buiten werktijd, bijvoorbeeld \'s nachts.',
      'Laat je IT-partner of hoster weten dat de scan komt, met onze scanadressen.',
      'Staan er kwetsbare apparaten (productie, medische apparatuur)? Laat die adressen weg.',
    ],
  };
}
