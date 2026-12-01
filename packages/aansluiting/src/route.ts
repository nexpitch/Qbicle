import type { Herkenning } from './herken.ts';

/**
 * Welke route kiezen we na het herkennen? Twee manieren om te zien of er op kantoor iets
 * "van buiten" bereikbaar is (een camera, NAS, RDP of VPN met een doorgezette poort):
 *
 *   buiten: opzoeken wat een internetbrede bron (Shodan, PR 109) al over het adres weet.
 *           Passief, zinvol als het adres van de klant alleen is (geen CGNAT, geen VPN).
 *   binnen: het modem of de router zelf vragen welke poorten zijn doorgezet. Dat is de
 *           betrouwbaarste bron, maar vraagt iets op kantoor: de routerkoppeling (PR 38)
 *           of de Connector (PR 97, 1.1). KPN- en Ziggo-modems eerst in de routerbèta.
 */

export type BuitenRoute =
  /** Opzoeken heeft zin: eigen adres. */
  | 'opzoeken'
  /** Opzoeken kan, maar het adres wisselt mogelijk: alleen tot het wisselt. */
  | 'opzoeken-tot-wissel'
  /** Gedeeld adres (mobiel, CGNAT): wat er te zien is, is niet van deze klant. */
  | 'niet-per-klant'
  /** IPv6: per aansluiting een heel blok, internetbrede bronnen dekken dat slecht. */
  | 'ipv6'
  /** Geen kantooraansluiting (VPN, cloud, hosting) of geen openbaar adres. */
  | 'geen';

export type BinnenRoute =
  /** KPN- of Ziggo-modem: eerst in de routerbèta (UPnP, modempagina). */
  | 'modem-kpn-ziggo'
  /** Andere provider of eigen router: routerkoppeling (FRITZ!Box, UniFi, MikroTik, Meraki ...). */
  | 'router'
  /** Eerst opnieuw bevestigen vanaf het kantoornetwerk. */
  | 'eerst-kantoor';

export interface Route {
  buiten: BuitenRoute;
  binnen: BinnenRoute;
  /** Eén zin waarom, voor de klant. */
  waarom: string;
}

export function kiesRoute(h: Herkenning): Route {
  if (h.soortAdres === 'niet-openbaar' || h.soortAdres === 'hosting' || h.soortAdres === 'cloud' || h.soortAdres === 'cdn') {
    return {
      buiten: 'geen',
      binnen: 'eerst-kantoor',
      waarom: 'Dit is niet het adres van een kantooraansluiting. Zet een VPN uit en bevestig opnieuw vanaf het kantoornetwerk.',
    };
  }
  const binnen: BinnenRoute = h.provider.id === 'kpn' || h.provider.id === 'ziggo' ? 'modem-kpn-ziggo' : 'router';
  if (h.ipVersie === 6) {
    return { buiten: 'ipv6', binnen, waarom: 'Je kantoor gebruikt IPv6. Van buiten is dat slecht op te zoeken; het modem uitlezen werkt wel.' };
  }
  if (h.gedeeld.waarde === 'ja') {
    return {
      buiten: 'niet-per-klant',
      binnen,
      waarom: 'Jullie delen dit adres met andere klanten van de provider. Van buiten is dan niet te zien wat van jullie is; alleen het modem uitlezen werkt.',
    };
  }
  if (h.adres.waarde === 'wisselend') {
    return {
      buiten: 'opzoeken-tot-wissel',
      binnen,
      waarom: 'Het adres kan wisselen. We zoeken het van buiten op tot het wisselt; het modem uitlezen blijft de betrouwbaarste bron.',
    };
  }
  return { buiten: 'opzoeken', binnen, waarom: 'Eigen adres: we kunnen opzoeken wat er van buiten bekend is, en het modem vertelt wat er is doorgezet.' };
}
