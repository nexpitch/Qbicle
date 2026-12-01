import type { Soort } from './soort.ts';

/**
 * Bewijs dat de klant een IP-adres beheert. Toestemming van de klant is alleen
 * geldig voor wat écht van hem is; dit bewijs legt dat per adres vast.
 *
 * Sterk genoeg op zichzelf:
 *   - ripe-mail: een bevestigingslink naar een contactadres (abuse/admin/tech) uit
 *     RIPE/RDAP voor dit bereik. Wie die mailbox leest, beheert het bereik.
 *   - ripe-domein: een RIPE-contactadres ligt op een domein dat de klant al
 *     bevestigd heeft in Qbicle (bijv. noc@klant.nl, en klant.nl is geverifieerd).
 *   - ptr: de reverse-DNS-naam van het adres ligt onder een bevestigd domein, en die
 *     naam wijst weer terug naar hetzelfde adres. Reverse DNS stelt alleen de houder
 *     van het IP-bereik in (of degene aan wie hij dat delegeert).
 *   - webbestand: op http://<adres>/.well-known/qbicle-scanopdracht.txt staat de code.
 *     Dat bewijst beheer van de webserver op dat adres. NIET genoeg bij hosting of
 *     cloud zonder bevestiging, want op gedeelde hosting kan elke klant een bestand plaatsen.
 *
 * Niet genoeg (alleen aanvullend): een DNS-TXT-record op het eigen domein met het
 * IP-adres. Dat bewijst beheer van het domein, niet van het adres: iedereen kan
 * elk willekeurig IP in zijn eigen DNS zetten.
 */
export const BEWIJS_METHODES = ['ripe-mail', 'ripe-domein', 'ptr', 'webbestand'] as const;
export type BewijsMethode = (typeof BEWIJS_METHODES)[number];

export const WEBBESTAND_PAD = '/.well-known/qbicle-scanopdracht.txt';
export const WEBBESTAND_PREFIX = 'qbicle-scanopdracht=';

/** Hoe lang een bewijs geldig blijft. Bij elke run controleren we ptr en webbestand opnieuw. */
export const BEWIJS_GELDIG_DAGEN: Record<BewijsMethode, number> = {
  'ripe-mail': 365,
  'ripe-domein': 30,
  ptr: 30,
  webbestand: 30,
};

/** Welke methodes tellen voor welke soort adres. */
export function methodesVoor(soort: Soort): BewijsMethode[] {
  switch (soort) {
    case 'eigen':
    case 'onbekend':
      return ['ripe-mail', 'ripe-domein', 'ptr', 'webbestand'];
    case 'cloud':
    case 'hosting':
      // Het bereik is van de cloud of hoster; RIPE-contacten zijn van hen, niet van de klant.
      // De webserver op dat vaste adres beheren, plus de expliciete bevestiging, is hier het bewijs.
      return ['ptr', 'webbestand'];
    case 'cdn':
    case 'provider':
      return [];
  }
}

/** Is een PTR-naam van dit adres een naam onder een bevestigd domein? */
export function ptrOnderDomein(ptr: string, domeinen: string[]): string | null {
  const n = ptr.toLowerCase().replace(/\.$/, '');
  return domeinen.find((d) => n === d || n.endsWith(`.${d}`)) ?? null;
}

/** Een contactadres op een bevestigd domein? */
export function mailOpDomein(mail: string, domeinen: string[]): string | null {
  const host = mail.toLowerCase().split('@')[1] ?? '';
  return domeinen.find((d) => host === d || host.endsWith(`.${d}`)) ?? null;
}

export function webbestandKlopt(inhoud: string, code: string): boolean {
  return inhoud.split(/\r?\n/).some((r) => r.trim() === `${WEBBESTAND_PREFIX}${code}`);
}

export function bewijsVerlopen(methode: BewijsMethode, op: Date, nu: Date): boolean {
  return nu.getTime() - op.getTime() > BEWIJS_GELDIG_DAGEN[methode] * 86_400_000;
}
