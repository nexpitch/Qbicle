import { Socket } from 'node:net';
import { PROFIELEN, type Profiel } from './poorten.ts';
import { STANDAARD_PER_SECONDE, TIMEOUT_MS } from './impact.ts';

/**
 * De poortscan zelf: een gewone TCP-verbinding openen (connect-scan), kijken of
 * de poort antwoordt, en de eerste regel lezen als de dienst zichzelf voorstelt.
 * We sturen zelf geen gegevens, proberen niet in te loggen en herhalen niets.
 *
 * Grenzen die hier hard in zitten:
 *   - hooguit `perSeconde` nieuwe verbindingen (standaard 10), hooguit 2 tegelijk per adres;
 *   - vóór elke poging vragen we `doorgaan()`: staat de vlag uit of is de opdracht
 *     ingetrokken, dan stopt de scan meteen;
 *   - elke poging wordt gelogd (adres, poort, uitkomst, duur).
 */
export type Uitkomst = 'open' | 'dicht' | 'gefilterd';

export interface Poging {
  adres: string;
  poort: number;
  uitkomst: Uitkomst;
  ms: number;
  banner?: string;
}

export type Verbind = (adres: string, poort: number, opts: { timeoutMs: number; bronIp?: string | undefined }) => Promise<Omit<Poging, 'adres' | 'poort'>>;

export interface ScanOpties {
  adressen: string[];
  profiel: Profiel;
  perSeconde?: number;
  bronIp?: string;
  /** Vóór elke poging: false = stoppen (vlag uit, opdracht ingetrokken, venster voorbij). */
  doorgaan: () => Promise<boolean> | boolean;
  log: (p: Poging) => Promise<void> | void;
  verbind?: Verbind;
  /** Voor tests: wachten vervangen. */
  slaap?: (ms: number) => Promise<void>;
}

export interface ScanUitslag {
  pogingen: number;
  open: Poging[];
  gestopt: boolean;
}

/** Alleen leesbare tekens, kort, zodat een banner nooit iets vreemds in ons systeem zet. */
export function schoneBanner(raw: string): string {
  return raw.replace(/[^\x20-\x7e]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

export const tcpVerbind: Verbind = (adres, poort, { timeoutMs, bronIp }) =>
  new Promise((resolve) => {
    const start = Date.now();
    const s = new Socket();
    let klaar = false;
    let banner = '';
    let verbonden = false;
    const einde = (uitkomst: Uitkomst) => {
      if (klaar) return;
      klaar = true;
      s.destroy();
      const r: Omit<Poging, 'adres' | 'poort'> = { uitkomst, ms: Date.now() - start };
      if (banner) r.banner = schoneBanner(banner);
      resolve(r);
    };
    s.setTimeout(timeoutMs);
    s.on('timeout', () => einde(verbonden ? 'open' : 'gefilterd'));
    s.on('error', (e: NodeJS.ErrnoException) => einde(verbonden ? 'open' : e.code === 'ECONNREFUSED' ? 'dicht' : 'gefilterd'));
    s.on('data', (d) => {
      banner += d.toString('latin1');
      if (banner.length > 200 || banner.includes('\n')) einde('open');
    });
    s.on('connect', () => {
      verbonden = true;
      // Open. Even wachten of de dienst zich voorstelt; we sturen zelf niets.
      s.setTimeout(1500);
    });
    s.connect({ host: adres, port: poort, ...(bronIp ? { localAddress: bronIp } : {}) });
  });

const echteSlaap = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function scanPoorten(o: ScanOpties): Promise<ScanUitslag> {
  const perSeconde = Math.min(Math.max(o.perSeconde ?? STANDAARD_PER_SECONDE, 1), 50);
  const verbind = o.verbind ?? tcpVerbind;
  const slaap = o.slaap ?? echteSlaap;
  const poorten = PROFIELEN[o.profiel].map((p) => p.poort);
  // Om en om over de adressen, zodat geen enkel apparaat alle pogingen achter elkaar krijgt.
  const taken: { adres: string; poort: number }[] = [];
  for (const poort of poorten) for (const adres of o.adressen) taken.push({ adres, poort });

  const open: Poging[] = [];
  const bezigPerAdres = new Map<string, number>();
  const lopend = new Set<Promise<void>>();
  let pogingen = 0;
  let gestopt = false;
  const tussen = 1000 / perSeconde;

  for (const t of taken) {
    if (!(await o.doorgaan())) {
      gestopt = true;
      break;
    }
    while ((bezigPerAdres.get(t.adres) ?? 0) >= 2) await Promise.race(lopend);
    bezigPerAdres.set(t.adres, (bezigPerAdres.get(t.adres) ?? 0) + 1);
    pogingen++;
    const job = (async () => {
      const r = await verbind(t.adres, t.poort, { timeoutMs: TIMEOUT_MS, bronIp: o.bronIp });
      const p: Poging = { adres: t.adres, poort: t.poort, ...r };
      if (p.uitkomst === 'open') open.push(p);
      await o.log(p);
    })().finally(() => {
      bezigPerAdres.set(t.adres, (bezigPerAdres.get(t.adres) ?? 1) - 1);
      lopend.delete(job);
    });
    lopend.add(job);
    await slaap(tussen);
  }
  await Promise.all(lopend);
  open.sort((a, b) => a.adres.localeCompare(b.adres) || a.poort - b.poort);
  return { pogingen, open, gestopt };
}
