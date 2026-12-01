import { isOpenbaar } from '@qbicle/poortscan';
import { MIN_MS_TUSSEN_VERZOEKEN, shodanSleutel } from './vlag.ts';
import { geenGegevens, vanInternetDb, vanShodanHost, type Waarneming } from './waarneming.ts';

/**
 * Client voor de Shodan-API (https://developer.shodan.io/api). We gebruiken alleen:
 *   GET https://api.shodan.io/shodan/host/{ip}   wat Shodan over één adres weet
 *   GET https://api.shodan.io/api-info            stand van het abonnement (credits, limieten)
 *   GET https://internetdb.shodan.io/{ip}          optioneel, alleen live via de API
 *
 * Bewust NIET: zoeken (/shodan/host/search), scans aanvragen (/shodan/scan), of een
 * lokale kopie van InternetDB. Er is geen algemene zoekfunctie: de client vraagt alleen
 * naar losse openbare adressen, en de platformlaag geeft alleen adressen door waarvan de
 * klant beheer heeft aangetoond.
 *
 * Tempo: hooguit één verzoek per MIN_MS_TUSSEN_VERZOEKEN, voor het hele proces samen.
 */
export interface ApiInfo {
  plan: string | null;
  queryCredits: number | null;
  scanCredits: number | null;
  monitoredIps: number | null;
  limietQueryCredits: number | null;
  limietScanCredits: number | null;
  limietMonitoredIps: number | null;
}

export interface ShodanBron {
  host(ip: string): Promise<Waarneming>;
  internetDb(ip: string): Promise<Waarneming>;
  apiInfo(): Promise<ApiInfo>;
}

export type ShodanFoutCode = 'geen_sleutel' | 'sleutel_geweigerd' | 'te_snel' | 'storing' | 'ongeldig_adres';

export class ShodanFout extends Error {
  constructor(
    readonly code: ShodanFoutCode,
    message: string,
  ) {
    super(message);
  }
  /** Bij deze fouten heeft doorgaan met andere adressen geen zin: de ronde stopt. */
  get stopRonde(): boolean {
    return this.code === 'geen_sleutel' || this.code === 'sleutel_geweigerd' || this.code === 'te_snel';
  }
}

/** Wacht zodat er tussen twee verzoeken minstens `ms` zit. Eén rij voor het hele proces. */
export class Tempo {
  private volgende = 0;
  private rij: Promise<void> = Promise.resolve();
  constructor(
    private readonly ms: number,
    private readonly klok: { nu(): number; slaap(ms: number): Promise<void> } = {
      nu: () => Date.now(),
      slaap: (ms) => new Promise((r) => setTimeout(r, ms)),
    },
  ) {}
  wacht(): Promise<void> {
    const beurt = this.rij.then(async () => {
      const nu = this.klok.nu();
      if (nu < this.volgende) await this.klok.slaap(this.volgende - nu);
      this.volgende = Math.max(nu, this.volgende) + this.ms;
    });
    this.rij = beurt.catch(() => undefined);
    return beurt;
  }
}

const gedeeldTempo = new Tempo(MIN_MS_TUSSEN_VERZOEKEN);

function getal(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export interface ShodanClientOpties {
  sleutel?: string | null;
  fetch?: typeof fetch;
  tempo?: Tempo;
  /** Wordt na elk verzoek aangeroepen, voor de teller per dag. */
  geteld?: (soort: 'host' | 'internetdb' | 'api-info', ok: boolean) => void | Promise<void>;
}

export function shodanClient(opties: ShodanClientOpties = {}): ShodanBron {
  const sleutel = opties.sleutel === undefined ? shodanSleutel() : opties.sleutel;
  const f = opties.fetch ?? fetch;
  const tempo = opties.tempo ?? gedeeldTempo;

  async function haal(soort: 'host' | 'internetdb' | 'api-info', url: string): Promise<{ status: number; json: unknown }> {
    await tempo.wacht();
    let res: Response;
    try {
      res = await f(url, { headers: { accept: 'application/json', 'user-agent': 'Qbicle/1.0' }, signal: AbortSignal.timeout(20_000), redirect: 'error' });
    } catch {
      await opties.geteld?.(soort, false);
      // Nooit de url in een melding: daar staat de sleutel in.
      throw new ShodanFout('storing', 'Shodan was niet bereikbaar.');
    }
    const json = await res.json().catch(() => null);
    await opties.geteld?.(soort, res.ok || res.status === 404);
    return { status: res.status, json };
  }

  function controleer(ip: string): void {
    if (!isOpenbaar(ip)) throw new ShodanFout('ongeldig_adres', `${ip} is geen openbaar adres.`);
  }

  function fout(status: number): ShodanFout {
    if (status === 401 || status === 403) return new ShodanFout('sleutel_geweigerd', 'Shodan weigerde de API-sleutel (verlopen abonnement of verkeerde sleutel).');
    if (status === 429) return new ShodanFout('te_snel', 'Shodan meldt dat we te veel verzoeken doen. De ronde stopt en gaat later verder.');
    return new ShodanFout('storing', `Shodan gaf een fout (${status}).`);
  }

  return {
    async host(ip) {
      controleer(ip);
      if (!sleutel) throw new ShodanFout('geen_sleutel', 'Er is geen Shodan-sleutel ingesteld (SHODAN_API_KEY).');
      const r = await haal('host', `https://api.shodan.io/shodan/host/${encodeURIComponent(ip)}?key=${encodeURIComponent(sleutel)}&minify=false`);
      if (r.status === 404) return geenGegevens('shodan');
      if (r.status !== 200) throw fout(r.status);
      return vanShodanHost(r.json);
    },
    async internetDb(ip) {
      controleer(ip);
      const r = await haal('internetdb', `https://internetdb.shodan.io/${encodeURIComponent(ip)}`);
      if (r.status === 404) return geenGegevens('internetdb');
      if (r.status !== 200) throw fout(r.status);
      return vanInternetDb(r.json);
    },
    async apiInfo() {
      if (!sleutel) throw new ShodanFout('geen_sleutel', 'Er is geen Shodan-sleutel ingesteld (SHODAN_API_KEY).');
      const r = await haal('api-info', `https://api.shodan.io/api-info?key=${encodeURIComponent(sleutel)}`);
      if (r.status !== 200) throw fout(r.status);
      const o = (r.json ?? {}) as Record<string, unknown>;
      const lim = (o.usage_limits ?? {}) as Record<string, unknown>;
      return {
        plan: typeof o.plan === 'string' ? o.plan.slice(0, 40) : null,
        queryCredits: getal(o.query_credits),
        scanCredits: getal(o.scan_credits),
        monitoredIps: getal(o.monitored_ips),
        limietQueryCredits: getal(lim.query_credits),
        limietScanCredits: getal(lim.scan_credits),
        limietMonitoredIps: getal(lim.monitored_ips),
      };
    },
  };
}
