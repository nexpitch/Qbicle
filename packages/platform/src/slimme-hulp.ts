/**
 * Slimme hulp voor IT-partners, op vaste regels en zonder AI (Erik 2-12-2026: "voor nu op vaste
 * regels, AI kan later erbovenop"). Puur: alles komt uit de klantenlijst die het portaal al heeft,
 * dus geen extra databaserondjes en geen kosten. Een partner moet altijd kunnen zien waarom een
 * klant bovenaan staat; daarom per klant één reden in gewone taal.
 */
import type { PortaalKlant } from './partnerportaal.ts';

type K = Pick<PortaalKlant, 'id' | 'naam' | 'stand' | 'urgentie' | 'openActies' | 'laatsteControle' | 'eersteActie' | 'dezeWeek'>;

export interface BeginHier {
  klant: { id: string; naam: string };
  reden: string;
}

/** Eerste letter klein, behalve bij afkortingen (DMARC, SPF, PHP). */
const klein = (s: string) => (/^[A-Z0-9]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

/**
 * "Begin vandaag bij deze klanten" (max 3), in deze volgorde:
 * 1. urgent, hoogste urgentie eerst, met de zwaarste actie;
 * 2. eerder gecontroleerd maar nu niet meer (niet gecontroleerd is nooit in orde);
 * 3. aandacht, meeste open acties eerst.
 * Klanten waar de partner alleen meekijkt of rustige klanten komen er nooit in.
 */
export function beginVandaag(klanten: K[], max = 3): BeginHier[] {
  const uit: BeginHier[] = [];
  const voeg = (k: K, reden: string) => {
    if (uit.length < max && !uit.some((x) => x.klant.id === k.id)) uit.push({ klant: { id: k.id, naam: k.naam }, reden });
  };
  klanten
    .filter((k) => k.stand === 'urgent')
    .sort((a, b) => (b.urgentie ?? 0) - (a.urgentie ?? 0) || a.naam.localeCompare(b.naam, 'nl'))
    .forEach((k) => voeg(k, k.eersteActie ? `Urgent: ${klein(k.eersteActie.title)}.` : `Urgentie ${k.urgentie ?? '?'} van 100.`));
  klanten
    .filter((k) => k.stand === 'niet_gecontroleerd' && k.laatsteControle)
    .sort((a, b) => (a.laatsteControle?.getTime() ?? 0) - (b.laatsteControle?.getTime() ?? 0))
    .forEach((k) => voeg(k, 'Deze week niet gecontroleerd. Dat betekent niet dat alles in orde is.'));
  klanten
    .filter((k) => k.stand === 'aandacht')
    .sort((a, b) => b.openActies - a.openActies || (b.urgentie ?? 0) - (a.urgentie ?? 0) || a.naam.localeCompare(b.naam, 'nl'))
    .forEach((k) => voeg(k, k.eersteActie ? `${k.openActies === 1 ? '1 open actie' : `${k.openActies} open acties`}, eerst: ${klein(k.eersteActie.title)}.` : `${k.openActies} open acties.`));
  return uit;
}

/** Eén zin: wat is de volgende stap bij deze klant? null als de partner niets kan zien. */
export function volgendeStap(k: Pick<K, 'stand' | 'laatsteControle' | 'eersteActie'>): string | null {
  if (k.stand === 'geen_toegang') return null;
  if (k.stand === 'niet_gecontroleerd') {
    return k.laatsteControle ? 'Kijk of het domein nog bereikbaar is; dan loopt de controle weer.' : 'Vraag de eigenaar het domein te bevestigen; dan start de eerste controle.';
  }
  if (k.eersteActie) return `Pak eerst op: ${klein(k.eersteActie.title)}.`;
  return 'Niets te doen. Bespreek de stand bij het volgende contact.';
}

/**
 * Concept-bericht aan de klant. Qbicle verstuurt niets: de partner past het aan en verstuurt het
 * zelf. Geen technische termen erbij verzinnen; alleen wat de controle zag.
 */
export function conceptBericht(k: K, afzender: { partner: string }): string | null {
  const stap = volgendeStap(k);
  if (!stap) return null;
  const stand =
    k.stand === 'urgent'
      ? 'Er staat iets dat snel aandacht nodig heeft.'
      : k.stand === 'aandacht'
        ? `Er ${k.openActies === 1 ? 'staat 1 punt' : `staan ${k.openActies} punten`} open.`
        : k.stand === 'niet_gecontroleerd'
          ? 'Deze week konden we niet controleren. Dat betekent niet dat alles in orde is.'
          : 'Alles is gecontroleerd en er staan geen punten open.';
  const voorstel =
    k.stand === 'rustig'
      ? 'Er is nu niets te doen. We houden het voor je in de gaten.'
      : k.eersteActie && k.stand !== 'niet_gecontroleerd'
        ? `Ons voorstel: we beginnen met "${k.eersteActie.title}". Zullen we dat deze week inplannen?`
        : `Ons voorstel: ${klein(stap)} Zullen we dat deze week inplannen?`;
  return `Hoi,\n\nWe hebben de controle van ${k.naam} bekeken. ${stand}\n\n${voorstel}\n\nGroet,\n${afzender.partner}`;
}
