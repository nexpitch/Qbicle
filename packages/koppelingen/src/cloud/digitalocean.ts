import { gevaarlijkInBereik, isInternetBron, meervoud, sorteerCloud, tien, type CloudAsset, type CloudBevinding, type CloudUitkomst } from './types.ts';
import { haalJson, isPriveIp, lijstOfNull, MAX_PAGINAS, poortBereik, TokenCloudFout, type Fetch } from './token-api.ts';
import type { Dekking } from '../google/client.ts';

/**
 * DigitalOcean, alleen-lezen met een persoonlijk token met eigen rechten (custom scopes).
 *
 * We vragen vijf leesrechten: droplet:read, reserved_ip:read, load_balancer:read, firewall:read
 * en domain:read. Bewust NIET:
 *   database:read  de lijst databases bevat ook het wachtwoord van de verbinding
 *   app:read       de instellingen van een app kunnen omgevingsvariabelen met geheimen bevatten
 *   spaces / volumes / snapshots   dat is opslag en inhoud
 * DigitalOcean kan niet laten zien welke rechten een token heeft zonder dat het ook token:read
 * krijgt. Daarom staat "rechten van het token" eerlijk op niet gecontroleerd.
 */

export const DIGITALOCEAN_SCOPES = ['droplet:read', 'reserved_ip:read', 'load_balancer:read', 'firewall:read', 'domain:read'] as const;

export const DIGITALOCEAN_RECHTEN = [
  { naam: 'droplet:read', uitleg: 'Welke servers (droplets) er zijn en hun IP-adressen.' },
  { naam: 'reserved_ip:read', uitleg: 'Vaste IP-adressen en waar ze aan hangen.' },
  { naam: 'load_balancer:read', uitleg: 'Load balancers en op welke poorten ze luisteren.' },
  { naam: 'firewall:read', uitleg: 'Firewallregels: welke poorten open staan en voor wie.' },
  { naam: 'domain:read', uitleg: 'Domeinen en DNS-records bij DigitalOcean.' },
];

/** Een DigitalOcean-token begint met dop_v1_ en heeft daarna 64 tekens. */
export function lijktDigitalOceanToken(t: string): boolean {
  return /^dop_v1_[a-f0-9]{64}$/.test(t.trim());
}

export interface DigitalOceanRuw {
  droplets: { id: number; naam: string; ipv4: string[]; tags: string[] }[] | null;
  ips: { ip: string; dropletNaam: string | null }[] | null;
  loadbalancers: { naam: string; ip: string | null; poorten: number[] }[] | null;
  firewalls: { naam: string; droplets: number[]; tags: string[]; regels: { protocol: string; poorten: string; bronnen: string[] }[] }[] | null;
  domeinen: { naam: string; records: { type: string; naam: string; inhoud: string }[] | null }[] | null;
  redenen?: Partial<Record<'droplets' | 'ips' | 'loadbalancers' | 'firewalls' | 'domeinen', string>>;
}

const RECHT_REDEN = (scope: string) => `Het token mist het recht ${scope}.`;

export function beoordeelDigitalOcean(r: DigitalOceanRuw): CloudUitkomst {
  const bron = (wat: string) => `DigitalOcean: ${wat}`;
  const dekking: Dekking[] = [];
  const dek = (onderdeel: string, ok: boolean, reden: string) => dekking.push(ok ? { onderdeel, status: 'gecontroleerd' } : { onderdeel, status: 'niet_gecontroleerd', reden });
  dek('servers (droplets)', r.droplets !== null, r.redenen?.droplets ?? RECHT_REDEN('droplet:read'));
  dek('vaste IP-adressen', r.ips !== null, r.redenen?.ips ?? RECHT_REDEN('reserved_ip:read'));
  dek('load balancers', r.loadbalancers !== null, r.redenen?.loadbalancers ?? RECHT_REDEN('load_balancer:read'));
  dek('firewalls', r.firewalls !== null, r.redenen?.firewalls ?? RECHT_REDEN('firewall:read'));
  dek('DNS', r.domeinen !== null, r.redenen?.domeinen ?? RECHT_REDEN('domain:read'));
  dekking.push({ onderdeel: 'rechten van het token', status: 'niet_gecontroleerd', reden: 'DigitalOcean laat niet zien welke rechten een token heeft. Kies bij het maken alleen de vijf leesrechten.' });

  const assets: CloudAsset[] = [];
  const voeg = (a: CloudAsset) => {
    if (!assets.some((x) => x.soort === a.soort && x.waarde === a.waarde)) assets.push(a);
  };
  const v = { open: [] as string[], zonder: [] as string[], los: [] as string[] };

  for (const d of r.droplets ?? []) for (const ip of d.ipv4) voeg({ soort: 'server', waarde: ip, bron: bron(`droplet ${d.naam}`), openbaar: true, scannen: true });
  for (const ip of r.ips ?? []) {
    voeg({ soort: 'ip', waarde: ip.ip, bron: bron(ip.dropletNaam ? `vast IP-adres bij ${ip.dropletNaam}` : 'vast IP-adres (hangt nergens aan)'), openbaar: true, scannen: Boolean(ip.dropletNaam) });
    if (!ip.dropletNaam) v.los.push(ip.ip);
  }
  for (const lb of r.loadbalancers ?? []) if (lb.ip) voeg({ soort: 'loadbalancer', waarde: lb.ip, bron: bron(`load balancer ${lb.naam}${lb.poorten.length ? ` (poort ${lb.poorten.join(', ')})` : ''}`), openbaar: true, scannen: true });

  if (r.firewalls !== null) {
    const beschermd = new Set<number>();
    for (const fw of r.firewalls) {
      const geldtVoor = (r.droplets ?? []).filter((d) => fw.droplets.includes(d.id) || d.tags.some((t) => fw.tags.includes(t)));
      for (const d of geldtVoor) beschermd.add(d.id);
      voeg({ soort: 'beveiligingsgroep', waarde: fw.naam, bron: bron(`firewall voor ${geldtVoor.length} ${meervoud(geldtVoor.length, 'droplet', 'droplets')}`), openbaar: false, scannen: false });
      if (!geldtVoor.length) continue;
      for (const regel of fw.regels) {
        if (!['tcp', 'udp'].includes(regel.protocol) || !regel.bronnen.some(isInternetBron)) continue;
        const { van, tot } = poortBereik(regel.poorten);
        for (const p of gevaarlijkInBereik(van, tot)) v.open.push(`${fw.naam}: ${p} open voor iedereen`);
      }
    }
    for (const d of r.droplets ?? []) if (d.ipv4.length && !beschermd.has(d.id)) v.zonder.push(`${d.naam} (${d.ipv4[0]})`);
  }

  for (const dom of r.domeinen ?? []) {
    voeg({ soort: 'dns-zone', waarde: dom.naam, bron: bron('DNS'), openbaar: true, scannen: false });
    if (dom.records === null) dekking.push({ onderdeel: `${dom.naam}: DNS-records`, status: 'niet_gecontroleerd', reden: 'Niet kunnen lezen.' });
    for (const rec of dom.records ?? []) {
      if (!['A', 'AAAA', 'CNAME'].includes(rec.type)) continue;
      const host = rec.naam === '@' ? dom.naam : `${rec.naam}.${dom.naam}`;
      const openbaarDoel = rec.type === 'CNAME' || !isPriveIp(rec.inhoud);
      voeg({ soort: 'hostnaam', waarde: host, bron: bron(`${dom.naam}: ${rec.type} → ${rec.inhoud}`), openbaar: true, scannen: openbaarDoel });
    }
  }

  const b: CloudBevinding[] = [];
  const n = (xs: unknown[]) => xs.length;
  if (n(v.open))
    b.push({ code: 'do.fw.open', onderdeel: 'firewalls', urgentie: 'crit', titel: `${n(v.open)} ${meervoud(n(v.open), 'beheer- of databasepoort staat', 'beheer- of databasepoorten staan')} open voor heel internet`, actie: 'Beperk in de DigitalOcean-firewall de bron tot het IP-adres van kantoor of de VPN.', bewijs: tien(v.open) });
  if (n(v.zonder))
    b.push({ code: 'do.droplet.geen-firewall', onderdeel: 'servers (droplets)', urgentie: 'warn', titel: `${n(v.zonder)} ${meervoud(n(v.zonder), 'droplet heeft', 'droplets hebben')} geen DigitalOcean-firewall`, actie: 'Maak een firewall met alleen de poorten die echt nodig zijn en hang de droplet eraan (of geef hem een tag).', bewijs: tien(v.zonder) });
  if (n(v.los))
    b.push({ code: 'do.ip.los', onderdeel: 'vaste IP-adressen', urgentie: 'ok', titel: `${n(v.los)} vast ${meervoud(n(v.los), 'IP-adres hangt', 'IP-adressen hangen')} nergens aan`, actie: 'Verwijder het als je het niet meer gebruikt. Het kost geld.', bewijs: tien(v.los) });
  return { bevindingen: sorteerCloud(b), dekking, assets, teVeelRechten: [] };
}

export function testRuwDigitalOcean(): DigitalOceanRuw {
  return {
    droplets: [
      { id: 1, naam: 'app-prod', ipv4: ['203.0.113.61'], tags: ['web'] },
      { id: 2, naam: 'test-oud', ipv4: ['203.0.113.62'], tags: [] },
    ],
    ips: [
      { ip: '203.0.113.70', dropletNaam: 'app-prod' },
      { ip: '203.0.113.71', dropletNaam: null },
    ],
    loadbalancers: [{ naam: 'lb-app', ip: '203.0.113.80', poorten: [443] }],
    firewalls: [{ naam: 'web', droplets: [], tags: ['web'], regels: [{ protocol: 'tcp', poorten: '443', bronnen: ['0.0.0.0/0'] }, { protocol: 'tcp', poorten: '3389', bronnen: ['0.0.0.0/0', '::/0'] }] }],
    domeinen: [
      {
        naam: 'voorbeeld-app.nl',
        records: [
          { type: 'A', naam: '@', inhoud: '203.0.113.80' },
          { type: 'A', naam: 'beheer', inhoud: '203.0.113.62' },
          { type: 'CNAME', naam: 'www', inhoud: 'voorbeeld-app.nl.' },
          { type: 'MX', naam: '@', inhoud: 'mx.voorbeeld.nl.' },
        ],
      },
    ],
  };
}

// ---------------------------------------------------------------------------------------
// Echte uitlezing (alleen met de vlag aan). JSON-API, alleen GET.
// ---------------------------------------------------------------------------------------

const API = 'https://api.digitalocean.com/v2';
const NAAM = 'DigitalOcean';

async function alles<T>(f: Fetch, token: string, pad: string, sleutel: string): Promise<T[]> {
  const uit: T[] = [];
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const r = await haalJson<Record<string, unknown> & { links?: { pages?: { next?: string } } }>(f, NAAM, `${API}${pad}${pad.includes('?') ? '&' : '?'}per_page=200&page=${pagina}`, token);
    uit.push(...((r[sleutel] as T[] | undefined) ?? []));
    if (!r.links?.pages?.next) break;
  }
  return uit;
}

/** Controleert of het token werkt (401 = ongeldig; 403 = mist alleen dit recht, dat is goed genoeg). */
export async function verifieerDigitalOceanToken(token: string, f: Fetch = fetch): Promise<void> {
  await haalJson(f, NAAM, `${API}/droplets?per_page=1`, token).catch((e) => {
    if (e instanceof TokenCloudFout && e.code === 'recht') return;
    throw e;
  });
}

const MAX_DOMEINEN = 100;

export async function leesDigitalOcean(token: string, f: Fetch = fetch): Promise<DigitalOceanRuw> {
  type D = { id: number; name: string; tags?: string[]; networks?: { v4?: { ip_address: string; type: string }[] } };
  type R = { ip: string; droplet?: { name: string } | null };
  type L = { name: string; ip?: string; forwarding_rules?: { entry_port: number }[] };
  type F = { name: string; droplet_ids?: number[]; tags?: string[]; inbound_rules?: { protocol: string; ports: string; sources?: { addresses?: string[] } }[] };
  type Dom = { name: string };
  type Rec = { type: string; name: string; data: string };
  const droplets = await lijstOfNull(() => alles<D>(f, token, '/droplets', 'droplets'));
  const ips = await lijstOfNull(() => alles<R>(f, token, '/reserved_ips', 'reserved_ips'));
  const lbs = await lijstOfNull(() => alles<L>(f, token, '/load_balancers', 'load_balancers'));
  const fws = await lijstOfNull(() => alles<F>(f, token, '/firewalls', 'firewalls'));
  const doms = await lijstOfNull(() => alles<Dom>(f, token, '/domains', 'domains'));
  const domeinen = doms.items
    ? await Promise.all(
        doms.items.slice(0, MAX_DOMEINEN).map(async (d) => ({
          naam: d.name,
          records: await alles<Rec>(f, token, `/domains/${encodeURIComponent(d.name)}/records`, 'domain_records')
            .then((xs) => xs.map((x) => ({ type: x.type, naam: x.name, inhoud: x.data })))
            .catch(() => null),
        })),
      )
    : null;
  return {
    droplets: droplets.items?.map((d) => ({ id: d.id, naam: d.name, tags: d.tags ?? [], ipv4: (d.networks?.v4 ?? []).filter((n) => n.type === 'public').map((n) => n.ip_address) })) ?? null,
    ips: ips.items?.map((x) => ({ ip: x.ip, dropletNaam: x.droplet?.name ?? null })) ?? null,
    loadbalancers: lbs.items?.map((l) => ({ naam: l.name, ip: l.ip ?? null, poorten: (l.forwarding_rules ?? []).map((x) => x.entry_port) })) ?? null,
    firewalls: fws.items?.map((x) => ({ naam: x.name, droplets: x.droplet_ids ?? [], tags: x.tags ?? [], regels: (x.inbound_rules ?? []).map((r) => ({ protocol: r.protocol, poorten: r.ports, bronnen: r.sources?.addresses ?? [] })) })) ?? null,
    domeinen,
    redenen: {
      droplets: droplets.recht ? RECHT_REDEN('droplet:read') : droplets.reden,
      ips: ips.recht ? RECHT_REDEN('reserved_ip:read') : ips.reden,
      loadbalancers: lbs.recht ? RECHT_REDEN('load_balancer:read') : lbs.reden,
      firewalls: fws.recht ? RECHT_REDEN('firewall:read') : fws.reden,
      domeinen: doms.recht ? RECHT_REDEN('domain:read') : doms.reden,
    },
  };
}
