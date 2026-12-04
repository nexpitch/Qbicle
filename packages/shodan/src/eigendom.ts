import type { Soort } from '@qbicle/poortscan';

/**
 * Welke adressen we bij Shodan opvragen. Shodan-gegevens zijn passief (we sturen zelf niets
 * naar het adres), maar we tonen een klant alleen gegevens over adressen die van hem zijn.
 * Drie voorwaarden, allemaal nodig:
 *
 *   1. De organisatie heeft een domein dat sterk bevestigd is (DNS-TXT of een beheermailbox).
 *   2. Een gebruiker met beheerrechten bevestigt: "deze adressen zijn van ons of beheren wij".
 *      Bij cloud, hosting en een internetaansluiting komt daar bij: "het is een vast adres
 *      dat alleen wij gebruiken" (geen gedeelde hosting, geen wisselend thuisadres).
 *   3. Eén bewijs dat het adres bij dat domein hoort:
 *        - dns:         een naam onder het bevestigde domein wijst naar dit adres (A/AAAA of MX);
 *        - ptr:         de reverse-DNS-naam ligt onder het domein en wijst terug;
 *        - ripe-domein: een RIPE-contact van het bereik ligt op het domein;
 *        - webbestand:  op http://<adres>/.well-known/qbicle-scanopdracht.txt staat de code.
 *
 * CDN-adressen (Cloudflare, Akamai, ...) vragen we nooit op: daar draaien duizenden sites
 * en wat Shodan ziet is van de CDN, niet van de klant.
 *
 * dns en ptr controleren we bij elke verversing opnieuw; klopt het niet meer, dan stoppen
 * we met ophalen tot het weer klopt.
 *
 * NB voor de jurist en Erik: "dns" bewijst beheer van het domein, niet van het IP-adres
 * (iedereen kan elk adres in zijn eigen DNS zetten). Voor actieve poortscans telt het daarom
 * niet. Voor passieve, openbare Shodan-gegevens accepteren we het samen met de expliciete
 * bevestiging van de klant. Zie docs/shodan.md.
 */
/**
 * `aansluiting`: een beheerder van het bedrijf zelf (geen IT-partner) bevestigde op kantoor "dit is onze
 * internetaansluiting, vast adres, alleen van ons". Het adres komt van de verbinding zelf, nooit uit invoer.
 * Geldt zolang die bevestiging geldt (7 dagen, docs/aansluiting.md). Alleen via de eenvoudige flow.
 */
export const SHODAN_METHODES = ['dns', 'ptr', 'ripe-domein', 'webbestand', 'aansluiting'] as const;
export type ShodanMethode = (typeof SHODAN_METHODES)[number];

export type ShodanRegel = 'uitsluiten' | 'bevestiging' | 'bewijs';

export function shodanRegel(soort: Soort): ShodanRegel {
  switch (soort) {
    case 'cdn':
      return 'uitsluiten';
    case 'cloud':
    case 'hosting':
    case 'provider':
      return 'bevestiging';
    case 'eigen':
    case 'onbekend':
      return 'bewijs';
  }
}

export function shodanMethodes(soort: Soort): ShodanMethode[] {
  switch (soort) {
    case 'cdn':
      return [];
    case 'cloud':
    case 'hosting':
      // RIPE-contacten zijn hier van de cloud, hoster of provider, niet van de klant.
      return ['dns', 'ptr', 'webbestand'];
    case 'provider':
      return ['dns', 'ptr', 'webbestand', 'aansluiting'];
    case 'eigen':
    case 'onbekend':
      return ['dns', 'ptr', 'ripe-domein', 'webbestand', 'aansluiting'];
  }
}

export const SHODAN_UITLEG: Record<Soort, (partij: string | null) => string> = {
  eigen: () => 'Dit bereik staat bij RIPE op naam van jouw organisatie.',
  cloud: (p) => `Dit adres hoort bij ${p ?? 'een cloudpartij'}. Bevestig dat het een vast adres van je eigen server is.`,
  hosting: (p) =>
    `Dit adres hoort bij ${p ?? 'een hostingpartij'}. Op gewone webhosting delen veel klanten één adres; dan zie je ook wat van anderen is. Alleen bij een eigen server of VPS nemen we het mee.`,
  provider: (p) => `Dit lijkt een internetaansluiting bij ${p ?? 'een provider'}. Bevestig dat het het vaste adres van jullie eigen aansluiting is.`,
  cdn: (p) => `Dit adres is van ${p ?? 'een gedeelde dienst (CDN of websitebouwer)'}. Wat daar van buiten te zien is, is van hen, niet van jou. Dit adres nemen we niet mee.`,
  onbekend: () => 'We konden niet vaststellen van wie dit adres is. Laat met een bewijs zien dat het bij jouw domein hoort.',
};

/** Mag dit adres nu bij Shodan opgevraagd worden? */
export function magOphalen(a: {
  regel: ShodanRegel;
  klantBevestigd: boolean;
  eigenAdresBevestigd: boolean;
  bewijsMethode: ShodanMethode | null;
  bewijsAt: Date | null;
  heeftSterkDomein: boolean;
}, nu: Date, geldigDagen = 30): boolean {
  if (a.regel === 'uitsluiten') return false;
  if (!a.heeftSterkDomein || !a.klantBevestigd) return false;
  if (a.regel === 'bevestiging' && !a.eigenAdresBevestigd) return false;
  if (!a.bewijsMethode || !a.bewijsAt) return false;
  return nu.getTime() - a.bewijsAt.getTime() <= geldigDagen * 86_400_000;
}

/** Ligt een naam onder (of is hij) een van deze domeinen? */
export function onderDomein(naam: string, domeinen: string[]): string | null {
  const n = naam.toLowerCase().replace(/\.$/, '');
  return domeinen.find((d) => n === d || n.endsWith(`.${d}`)) ?? null;
}
