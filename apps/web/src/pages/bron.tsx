/** @jsxImportSource hono/jsx */
import { SHODAN_BRON } from '@qbicle/shodan';

/**
 * De vaste bronvermelding (voorwaarde van Shodan). Staat in de voettekst van elke pagina met
 * Shodan-gegevens; in de lopende tekst noemen we de naam niet (Erik, 1-12-2026).
 */
export function ShodanBron() {
  return (
    <p class="bron-shodan small">
      Bron:{' '}
      <a href={SHODAN_BRON.url} rel="noopener noreferrer" target="_blank">
        {SHODAN_BRON.naam}
      </a>
    </p>
  );
}

/** Zo heet een subdomein uit Shodan DNS in de interface: neutraal, de bron staat in de voettekst. */
export const VIA_SHODAN_DNS = 'openbare DNS-gegevens';
