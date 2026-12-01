import { isOpenbaar } from '@qbicle/poortscan';
import { MIN_MS_TUSSEN_VERZOEKEN, shodanSleutel } from './vlag.ts';
import { geenGegevens, vanInternetDb, vanShodanHost, type Waarneming } from './waarneming.ts';
import { geldigDomein, vanShodanDns, vanShodanHistorie, type HostHistorie } from './historie.ts';

/**
 * Client voor de Shodan-API (https://developer.shodan.io/api). We gebruiken alleen:
 *   GET https://api.shodan.io/shodan/host/{ip}   wat Shodan over één adres weet
 *   GET https://api.shodan.io/api-info            stand van het abonnement (credits, limieten)
 *   GET https://internetdb.shodan.io/{ip}          optioneel, alleen live via de API
 *   GET https://api.shodan.io/dns/domain/{domein}  subdomeinen van een bevestigd domein (1 querycredit, alleen pagina 1)
 *   GET https://api.shodan.io/shodan/host/{ip}?history=true  eenmalig de historie van een gevolgd adres
 *
 *   Shodan Monitor (vlag QBICLE_SHODAN_MONITOR): POST/DELETE /shodan/alert, PUT .../trigger, POST /notifier,
 *     PUT .../notifier/{id}. Alleen met adressen waarvan de klant beheer heeft aangetoond.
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
  /** Subdomeinen uit Shodan DNS. Kost 1 querycredit. Alleen pagina 1 (hooguit 100 regels). */
  dnsDomein?(domein: string): Promise<{ namen: string[]; meer: boolean }>;
  /** Historie van één adres. Alleen voor adressen waarvan de klant beheer heeft aangetoond. */
  hostHistorie?(ip: string): Promise<HostHistorie | null>;
  /** Shodan Monitor: melding per organisatie voor de eigen, bevestigde adressen. */
  monitor?: MonitorApi;
}

export interface MonitorApi {
  maakAlert(naam: string, ips: string[]): Promise<string>;
  wijzigAlert(id: string, ips: string[]): Promise<void>;
  verwijderAlert(id: string): Promise<void>;
  zetTriggers(id: string, triggers: string[]): Promise<void>;
  maakWebhook(url: string): Promise<string>;
  koppelNotifier(alertId: string, notifierId: string): Promise<void>;
}

/** Waarop Shodan Monitor een seintje geeft. */
export const MONITOR_TRIGGERS = ['new_service', 'open_database', 'iot', 'vulnerable', 'industrial_control_system'];

export type ShodanVerzoekSoort = 'host' | 'internetdb' | 'api-info' | 'dns' | 'historie' | 'monitor';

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
  geteld?: (soort: ShodanVerzoekSoort, ok: boolean) => void | Promise<void>;
}

export function shodanClient(opties: ShodanClientOpties = {}): ShodanBron {
  const sleutel = opties.sleutel === undefined ? shodanSleutel() : opties.sleutel;
  const f = opties.fetch ?? fetch;
  const tempo = opties.tempo ?? gedeeldTempo;

  /** Het historie-antwoord kan groot zijn (meting: 6 MB voor 1000 waarnemingen). Groter dan dit lezen we niet. */
  const MAX_BYTES = 32 * 1024 * 1024;
  async function haal(soort: ShodanVerzoekSoort, url: string, init: { method?: string; body?: string; type?: string } = {}): Promise<{ status: number; json: unknown }> {
    await tempo.wacht();
    let res: Response;
    try {
      res = await f(url, {
        method: init.method ?? 'GET',
        headers: { accept: 'application/json', 'user-agent': 'Qbicle/1.0', ...(init.type ? { 'content-type': init.type } : {}) },
        ...(init.body !== undefined ? { body: init.body } : {}),
        signal: AbortSignal.timeout(20_000),
        redirect: 'error',
      });
    } catch {
      await opties.geteld?.(soort, false);
      // Nooit de url in een melding: daar staat de sleutel in.
      throw new ShodanFout('storing', 'Shodan was niet bereikbaar.');
    }
    const lengte = Number(res.headers.get('content-length') ?? 0);
    if (lengte > MAX_BYTES) {
      await res.body?.cancel().catch(() => undefined);
      await opties.geteld?.(soort, false);
      throw new ShodanFout('storing', 'Het antwoord van Shodan was te groot.');
    }
    const tekst = await res.text().catch(() => '');
    if (tekst.length > MAX_BYTES) {
      await opties.geteld?.(soort, false);
      throw new ShodanFout('storing', 'Het antwoord van Shodan was te groot.');
    }
    let json: unknown = null;
    try {
      json = tekst ? JSON.parse(tekst) : null;
    } catch {
      json = null;
    }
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

  const metSleutel = () => {
    if (!sleutel) throw new ShodanFout('geen_sleutel', 'Er is geen Shodan-sleutel ingesteld (SHODAN_API_KEY).');
    return encodeURIComponent(sleutel);
  };
  const veiligId = (id: string) => {
    if (!/^[A-Za-z0-9]{1,64}$/.test(id)) throw new ShodanFout('storing', 'Ongeldig id van Shodan.');
    return id;
  };
  const alleenOpenbaar = (ips: string[]) => {
    for (const ip of ips) controleer(ip);
    return ips;
  };
  const monitor: MonitorApi = {
    async maakAlert(naam, ips) {
      const r = await haal('monitor', `https://api.shodan.io/shodan/alert?key=${metSleutel()}`, {
        method: 'POST', type: 'application/json', body: JSON.stringify({ name: naam.slice(0, 60), filters: { ip: alleenOpenbaar(ips) }, expires: 0 }),
      });
      const id = (r.json as { id?: unknown } | null)?.id;
      if (r.status !== 200 || typeof id !== 'string') throw fout(r.status === 200 ? 500 : r.status);
      return veiligId(id);
    },
    async wijzigAlert(id, ips) {
      const r = await haal('monitor', `https://api.shodan.io/shodan/alert/${veiligId(id)}?key=${metSleutel()}`, {
        method: 'POST', type: 'application/json', body: JSON.stringify({ filters: { ip: alleenOpenbaar(ips) } }),
      });
      if (r.status !== 200) throw fout(r.status);
    },
    async verwijderAlert(id) {
      const r = await haal('monitor', `https://api.shodan.io/shodan/alert/${veiligId(id)}?key=${metSleutel()}`, { method: 'DELETE' });
      if (r.status !== 200 && r.status !== 404) throw fout(r.status);
    },
    async zetTriggers(id, triggers) {
      const t = triggers.filter((x) => /^[a-z_]{1,40}$/.test(x)).join(',');
      const r = await haal('monitor', `https://api.shodan.io/shodan/alert/${veiligId(id)}/trigger/${t}?key=${metSleutel()}`, { method: 'PUT' });
      if (r.status !== 200) throw fout(r.status);
    },
    async maakWebhook(url) {
      const body = new URLSearchParams({ provider: 'webhook', description: 'Qbicle bewaking', url }).toString();
      const r = await haal('monitor', `https://api.shodan.io/notifier?key=${metSleutel()}`, { method: 'POST', type: 'application/x-www-form-urlencoded', body });
      const id = (r.json as { id?: unknown } | null)?.id;
      if (r.status !== 200 || typeof id !== 'string') throw fout(r.status === 200 ? 500 : r.status);
      return veiligId(id);
    },
    async koppelNotifier(alertId, notifierId) {
      const r = await haal('monitor', `https://api.shodan.io/shodan/alert/${veiligId(alertId)}/notifier/${veiligId(notifierId)}?key=${metSleutel()}`, { method: 'PUT' });
      if (r.status !== 200) throw fout(r.status);
    },
  };

  return {
    monitor,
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
    async dnsDomein(domein) {
      const d = domein.trim().toLowerCase().replace(/\.$/, '');
      if (!geldigDomein(d)) throw new ShodanFout('ongeldig_adres', `${domein} is geen geldige domeinnaam.`);
      if (!sleutel) throw new ShodanFout('geen_sleutel', 'Er is geen Shodan-sleutel ingesteld (SHODAN_API_KEY).');
      const r = await haal('dns', `https://api.shodan.io/dns/domain/${encodeURIComponent(d)}?key=${encodeURIComponent(sleutel)}`);
      if (r.status === 404) return { namen: [], meer: false };
      if (r.status !== 200) throw fout(r.status);
      return vanShodanDns(d, r.json);
    },
    async hostHistorie(ip) {
      controleer(ip);
      if (!sleutel) throw new ShodanFout('geen_sleutel', 'Er is geen Shodan-sleutel ingesteld (SHODAN_API_KEY).');
      // Niet minify: dan laat Shodan de banners weg, en juist die (poort, tijd, software) hebben we nodig.
      // Het antwoord kan groot zijn; we bewaren er alleen een samenvatting van.
      const r = await haal('historie', `https://api.shodan.io/shodan/host/${encodeURIComponent(ip)}?key=${encodeURIComponent(sleutel)}&history=true`);
      if (r.status === 404) return null;
      if (r.status !== 200) throw fout(r.status);
      return vanShodanHistorie(r.json);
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
