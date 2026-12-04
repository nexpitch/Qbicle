import { Resolver } from 'node:dns/promises';
import { isPublicIp } from '@qbicle/scanner';

/**
 * Geeft de TXT-records van een naam; elk record als één samengevoegde string.
 * `zone` (optioneel) is het domein waar de naam onder valt: dan vragen we het ook direct
 * aan de nameservers van dat domein, zodat een net toegevoegde regel niet verborgen blijft
 * achter een oud "bestaat niet"-antwoord in de cache van de provider.
 */
export interface TxtResolver {
  resolveTxt(name: string, zone?: string): Promise<string[]>;
}

function isEmpty(err: unknown): boolean {
  const code = (err as { code?: string }).code;
  return code === 'ENOTFOUND' || code === 'ENODATA';
}

/** Echte DNS via het besturingssysteem, met time-out. NXDOMAIN en NODATA geven een lege lijst. */
export function systemTxtResolver(servers?: string[]): TxtResolver {
  const r = new Resolver({ timeout: 5000, tries: 2 });
  if (servers?.length) r.setServers(servers);

  async function viaRecursive(name: string): Promise<string[]> {
    try {
      const records = await r.resolveTxt(name);
      return records.map((chunks) => chunks.join(''));
    } catch (err) {
      if (isEmpty(err)) return [];
      throw err;
    }
  }

  /** Direct bij de nameservers van het domein (zonder cache). Null = lukte niet. */
  async function viaAuthoritative(name: string, zone: string): Promise<string[] | null> {
    try {
      const ns = (await r.resolveNs(zone)).slice(0, 4);
      // Alleen publieke adressen: een nameserver die naar 10.x, 127.0.0.1 of 169.254.x wijst, vragen we niets.
      const ips = (await Promise.all(ns.map((h) => r.resolve4(h).catch(() => [] as string[])))).flat().filter(isPublicIp);
      if (!ips.length) return null;
      const direct = new Resolver({ timeout: 4000, tries: 1 });
      direct.setServers(ips.slice(0, 4));
      try {
        return (await direct.resolveTxt(name)).map((chunks) => chunks.join(''));
      } catch (err) {
        return isEmpty(err) ? [] : null;
      }
    } catch {
      return null;
    }
  }

  return {
    async resolveTxt(name, zone) {
      // Eigen DNS-servers ingesteld (tests, bedrijfsnetwerk): alleen die gebruiken.
      if (!zone || servers?.length) return viaRecursive(name);
      const [auth, rec] = await Promise.allSettled([viaAuthoritative(name, zone), viaRecursive(name)]);
      const a = auth.status === 'fulfilled' ? auth.value : null;
      if (rec.status === 'rejected' && a === null) throw rec.reason;
      return [...new Set([...(a ?? []), ...(rec.status === 'fulfilled' ? rec.value : [])])];
    },
  };
}
