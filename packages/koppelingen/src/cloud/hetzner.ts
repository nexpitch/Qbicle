import { gevaarlijkInBereik, isInternetBron, meervoud, sorteerCloud, tien, type CloudAsset, type CloudBevinding, type CloudUitkomst } from './types.ts';
import { haalJson, lijstOfNull, MAX_PAGINAS, poortBereik, TokenCloudFout, type Fetch } from './token-api.ts';
import type { Dekking } from '../google/client.ts';

/**
 * Hetzner Cloud, alleen-lezen met een projecttoken van de klant.
 *
 * Hetzner geeft per project een API-token met de keuze "Lezen" of "Lezen en schrijven". Wij vragen
 * "Lezen". Hetzner kan niet laten zien welke keuze een token heeft (er is geen opvraag-API), en
 * schrijven proberen doen we nooit. Daarom staat "rechten van het token" eerlijk op niet gecontroleerd.
 *
 * Wat we lezen: servers (IP-adressen en of er een Hetzner-firewall op zit), vaste IP-adressen
 * (primary en floating), load balancers en firewallregels. Geen inhoud van servers, geen
 * SSH-sleutels, geen afbeeldingen of back-ups. Hetzner DNS en Robot (dedicated servers) zitten
 * apart en vallen hier buiten (keuze voor later).
 */

export const HETZNER_RECHTEN = [
  { naam: 'API-token met recht "Lezen" (per project)', uitleg: 'Mag servers, IP-adressen, load balancers en firewalls bekijken. Niets aanmaken, wijzigen of verwijderen.' },
];

/** Een Hetzner Cloud-token is 64 tekens (letters en cijfers). Geen echte controle: dat doet verifieer. */
export function lijktHetznerToken(t: string): boolean {
  return /^[A-Za-z0-9]{64}$/.test(t.trim());
}

export interface HetznerRuw {
  project?: string;
  servers: { naam: string; ipv4: string | null; ipv6: string | null; firewalls: number[] }[] | null;
  ips: { ip: string; soort: 'primary' | 'floating'; naam: string; gekoppeld: boolean }[] | null;
  loadbalancers: { naam: string; ipv4: string | null; poorten: number[] }[] | null;
  firewalls: { id: number; naam: string; regels: { protocol: string; poort?: string | null; bronnen: string[] }[] }[] | null;
  redenen?: Partial<Record<'servers' | 'ips' | 'loadbalancers' | 'firewalls', string>>;
}

export function beoordeelHetzner(r: HetznerRuw): CloudUitkomst {
  const bron = (wat: string) => `Hetzner Cloud${r.project ? ` ${r.project}` : ''}: ${wat}`;
  const dekking: Dekking[] = [];
  const dek = (onderdeel: string, ok: boolean, reden?: string) =>
    dekking.push(ok ? { onderdeel, status: 'gecontroleerd' } : { onderdeel, status: 'niet_gecontroleerd', reden: reden ?? 'Niet kunnen lezen.' });
  dek('servers', r.servers !== null, r.redenen?.servers);
  dek('IP-adressen', r.ips !== null, r.redenen?.ips);
  dek('load balancers', r.loadbalancers !== null, r.redenen?.loadbalancers);
  dek('firewalls', r.firewalls !== null, r.redenen?.firewalls);
  dekking.push({ onderdeel: 'rechten van het token', status: 'niet_gecontroleerd', reden: 'Hetzner laat niet zien of een token ook mag schrijven. Kies bij het maken van het token "Lezen".' });

  const assets: CloudAsset[] = [];
  const voeg = (a: CloudAsset) => {
    if (!assets.some((x) => x.soort === a.soort && x.waarde === a.waarde)) assets.push(a);
  };
  const v = { open: [] as string[], zonder: [] as string[], los: [] as string[] };

  for (const s of r.servers ?? []) {
    if (s.ipv4) voeg({ soort: 'server', waarde: s.ipv4, bron: bron(`server ${s.naam}`), openbaar: true, scannen: true });
    if (s.ipv6) voeg({ soort: 'ip', waarde: s.ipv6, bron: bron(`server ${s.naam} (IPv6-blok)`), openbaar: true, scannen: false });
    if ((s.ipv4 || s.ipv6) && s.firewalls.length === 0 && r.firewalls !== null) v.zonder.push(`${s.naam}${s.ipv4 ? ` (${s.ipv4})` : ''}`);
  }
  for (const ip of r.ips ?? []) {
    voeg({ soort: 'ip', waarde: ip.ip, bron: bron(`${ip.soort === 'primary' ? 'vast' : 'zwevend'} IP-adres ${ip.naam}`), openbaar: true, scannen: ip.gekoppeld && !ip.ip.includes('/') });
    if (!ip.gekoppeld) v.los.push(ip.ip);
  }
  for (const lb of r.loadbalancers ?? []) {
    if (lb.ipv4) voeg({ soort: 'loadbalancer', waarde: lb.ipv4, bron: bron(`load balancer ${lb.naam}${lb.poorten.length ? ` (poort ${lb.poorten.join(', ')})` : ''}`), openbaar: true, scannen: true });
  }
  const inGebruik = new Set((r.servers ?? []).flatMap((s) => s.firewalls));
  for (const fw of r.firewalls ?? []) {
    voeg({ soort: 'beveiligingsgroep', waarde: fw.naam, bron: bron(`firewall${inGebruik.has(fw.id) ? '' : ' (niet in gebruik)'}`), openbaar: false, scannen: false });
    if (!inGebruik.has(fw.id)) continue;
    for (const regel of fw.regels) {
      if (!['tcp', 'udp'].includes(regel.protocol)) continue;
      if (!regel.bronnen.some(isInternetBron)) continue;
      const { van, tot } = poortBereik(regel.poort);
      for (const p of gevaarlijkInBereik(van, tot)) v.open.push(`${fw.naam}: ${p} open voor iedereen`);
    }
  }

  const b: CloudBevinding[] = [];
  const n = (xs: unknown[]) => xs.length;
  if (n(v.open))
    b.push({ code: 'hz.fw.open', onderdeel: 'firewalls', urgentie: 'crit', titel: `${n(v.open)} ${meervoud(n(v.open), 'beheer- of databasepoort staat', 'beheer- of databasepoorten staan')} open voor heel internet`, actie: 'Beperk in de Hetzner-firewall de bron tot het IP-adres van kantoor of de VPN.', bewijs: tien(v.open) });
  if (n(v.zonder))
    b.push({ code: 'hz.server.geen-firewall', onderdeel: 'servers', urgentie: 'warn', titel: `${n(v.zonder)} ${meervoud(n(v.zonder), 'server heeft', 'servers hebben')} geen Hetzner-firewall`, actie: 'Hang een firewall aan de server met alleen de poorten die echt nodig zijn, bijv. 443. Zonder firewall is elke poort bereikbaar die de server zelf openzet.', bewijs: tien(v.zonder) });
  if (n(v.los))
    b.push({ code: 'hz.ip.los', onderdeel: 'IP-adressen', urgentie: 'ok', titel: `${n(v.los)} ${meervoud(n(v.los), 'IP-adres hangt', 'IP-adressen hangen')} nergens aan`, actie: 'Niet gevaarlijk, wel vergeten: verwijder het als je het niet meer gebruikt. Het kost geld.', bewijs: tien(v.los) });
  return { bevindingen: sorteerCloud(b), dekking, assets, teVeelRechten: [] };
}

export function testRuwHetzner(): HetznerRuw {
  return {
    project: 'Webshop',
    servers: [
      { naam: 'web-1', ipv4: '203.0.113.31', ipv6: '2001:db8:1::/64', firewalls: [1] },
      { naam: 'staging', ipv4: '203.0.113.32', ipv6: null, firewalls: [] },
      { naam: 'db-1', ipv4: '203.0.113.33', ipv6: null, firewalls: [2] },
    ],
    ips: [
      { ip: '203.0.113.40', soort: 'floating', naam: 'shop-ip', gekoppeld: true },
      { ip: '203.0.113.41', soort: 'primary', naam: 'oud', gekoppeld: false },
    ],
    loadbalancers: [{ naam: 'lb-shop', ipv4: '203.0.113.50', poorten: [80, 443] }],
    firewalls: [
      { id: 1, naam: 'web', regels: [{ protocol: 'tcp', poort: '443', bronnen: ['0.0.0.0/0', '::/0'] }, { protocol: 'tcp', poort: '22', bronnen: ['198.51.100.10/32'] }] },
      { id: 2, naam: 'database', regels: [{ protocol: 'tcp', poort: '5432', bronnen: ['0.0.0.0/0'] }] },
    ],
  };
}

// ---------------------------------------------------------------------------------------
// Echte uitlezing (alleen met de vlag aan). JSON-API, alleen GET.
// ---------------------------------------------------------------------------------------

const API = 'https://api.hetzner.cloud/v1';
const NAAM = 'Hetzner';

async function alles<T>(f: Fetch, token: string, pad: string, sleutel: string): Promise<T[]> {
  const uit: T[] = [];
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const r = await haalJson<Record<string, unknown> & { meta?: { pagination?: { next_page?: number | null } } }>(f, NAAM, `${API}${pad}?per_page=50&page=${pagina}`, token);
    uit.push(...((r[sleutel] as T[] | undefined) ?? []));
    if (!r.meta?.pagination?.next_page) break;
  }
  return uit;
}

/** Controleert of het token werkt. Het token zelf komt nooit in een foutmelding of log. */
export async function verifieerHetznerToken(token: string, f: Fetch = fetch): Promise<void> {
  await haalJson(f, NAAM, `${API}/servers?per_page=1`, token).catch((e) => {
    if (e instanceof TokenCloudFout && e.code === 'recht') return;
    throw e;
  });
}

export async function leesHetzner(token: string, f: Fetch = fetch): Promise<HetznerRuw> {
  type S = { name: string; public_net?: { ipv4?: { ip: string } | null; ipv6?: { ip: string } | null; firewalls?: { id: number }[] } };
  type P = { ip: string; name: string; assignee_id?: number | null; server?: number | null };
  type L = { name: string; public_net?: { enabled?: boolean; ipv4?: { ip?: string | null } }; services?: { listen_port: number }[] };
  type F = { id: number; name: string; rules?: { direction: string; protocol: string; port?: string | null; source_ips?: string[] }[] };
  const servers = await lijstOfNull(() => alles<S>(f, token, '/servers', 'servers'));
  const primary = await lijstOfNull(() => alles<P>(f, token, '/primary_ips', 'primary_ips'));
  const floating = await lijstOfNull(() => alles<P>(f, token, '/floating_ips', 'floating_ips'));
  const lbs = await lijstOfNull(() => alles<L>(f, token, '/load_balancers', 'load_balancers'));
  const fws = await lijstOfNull(() => alles<F>(f, token, '/firewalls', 'firewalls'));
  const ips =
    primary.items && floating.items
      ? [
          ...primary.items.map((x) => ({ ip: x.ip, soort: 'primary' as const, naam: x.name, gekoppeld: Boolean(x.assignee_id) })),
          ...floating.items.map((x) => ({ ip: x.ip, soort: 'floating' as const, naam: x.name, gekoppeld: Boolean(x.server) })),
        ]
      : null;
  return {
    servers: servers.items?.map((s) => ({ naam: s.name, ipv4: s.public_net?.ipv4?.ip ?? null, ipv6: s.public_net?.ipv6?.ip ?? null, firewalls: (s.public_net?.firewalls ?? []).map((x) => x.id) })) ?? null,
    ips,
    loadbalancers: lbs.items?.filter((l) => l.public_net?.enabled !== false).map((l) => ({ naam: l.name, ipv4: l.public_net?.ipv4?.ip ?? null, poorten: (l.services ?? []).map((x) => x.listen_port) })) ?? null,
    firewalls: fws.items?.map((x) => ({ id: x.id, naam: x.name, regels: (x.rules ?? []).filter((r) => r.direction === 'in').map((r) => ({ protocol: r.protocol, poort: r.port ?? null, bronnen: r.source_ips ?? [] })) })) ?? null,
    redenen: { servers: servers.reden, ips: primary.reden ?? floating.reden, loadbalancers: lbs.reden, firewalls: fws.reden },
  };
}
