import { beoordeelDigitalOcean, leesDigitalOcean, lijktDigitalOceanToken, verifieerDigitalOceanToken } from './digitalocean.ts';
import { beoordeelHetzner, leesHetzner, lijktHetznerToken, verifieerHetznerToken } from './hetzner.ts';
import type { CloudUitkomst } from './types.ts';

/**
 * Clouds die we met een plak-token koppelen, allemaal op dezelfde manier: token plakken, één keer
 * lezen bij "Controleren", niet bewaren (tot de kluis er is). Cloudflare heeft om historische
 * redenen een eigen route. Een nieuwe aanbieder = één regel hier + catalogus + module.
 */
export interface TokenCloud {
  id: 'hetzner' | 'digitalocean';
  /** Waar de klant het token maakt. */
  openLink: string;
  openTekst: string;
  /** Voor het invoerveld. */
  placeholder: string;
  lijkt: (token: string) => boolean;
  /** Foutmelding als het niet op een token lijkt. Noemt nooit het token zelf. */
  vormFout: string;
  verifieer: (token: string) => Promise<void>;
  lees: (token: string) => Promise<CloudUitkomst>;
}

export const TOKEN_CLOUDS: TokenCloud[] = [
  {
    id: 'hetzner',
    openLink: 'https://console.hetzner.com/projects',
    openTekst: 'Hetzner Console openen',
    placeholder: '64 tekens',
    lijkt: lijktHetznerToken,
    vormFout: 'Dit lijkt geen Hetzner Cloud-token. Een token is 64 tekens lang (letters en cijfers).',
    verifieer: (t) => verifieerHetznerToken(t),
    lees: async (t) => beoordeelHetzner(await leesHetzner(t)),
  },
  {
    id: 'digitalocean',
    openLink: 'https://cloud.digitalocean.com/account/api/tokens',
    openTekst: 'DigitalOcean openen',
    placeholder: 'dop_v1_…',
    lijkt: lijktDigitalOceanToken,
    vormFout: 'Dit lijkt geen DigitalOcean-token. Een token begint met dop_v1_ en heeft daarna 64 tekens.',
    verifieer: (t) => verifieerDigitalOceanToken(t),
    lees: async (t) => beoordeelDigitalOcean(await leesDigitalOcean(t)),
  },
];

export const vindTokenCloud = (id: string) => TOKEN_CLOUDS.find((c) => c.id === id);
