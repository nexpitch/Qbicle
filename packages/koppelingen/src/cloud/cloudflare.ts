import { meervoud, sorteerCloud, tien, type CloudAsset, type CloudBevinding, type CloudUitkomst } from './types.ts';
import type { Dekking } from '../google/client.ts';

/**
 * Cloudflare, alleen-lezen met een API-token van de klant.
 *
 * Cloudflare heeft (nog) geen manier om een andere partij toegang te geven zonder geheim, zoals
 * een rol bij AWS of toestemming bij Microsoft. Daarom een API-token, met zo min mogelijk rechten:
 *   Zone → Zone → Lezen            welke domeinen (zones) er zijn
 *   Zone → DNS → Lezen             welke records er zijn, en of ze via Cloudflare lopen (proxied)
 *   Zone → Zone-instellingen → Lezen   SSL/TLS-modus, altijd HTTPS, minimale TLS-versie
 * Geen accountrechten, geen schrijfrechten, geen Workers, geen logs.
 *
 * Regels voor het token (zie advies): versleuteld opgeslagen (AES-256-GCM, sleutel buiten de
 * database, gebonden aan organisatie en koppeling), nooit in logs of API-antwoorden (Secret-klasse),
 * in de interface alleen de laatste 4 tekens. Bij intrekken direct gewist.
 */

export const CLOUDFLARE_RECHTEN = [
  { naam: 'Zone → Zone → Lezen', uitleg: 'Welke domeinen (zones) er in Cloudflare staan.' },
  { naam: 'Zone → DNS → Lezen', uitleg: 'De DNS-records, en of verkeer via Cloudflare loopt of rechtstreeks naar de server gaat.' },
  { naam: 'Zone → Zone-instellingen → Lezen', uitleg: 'Instellingen zoals de SSL/TLS-modus en "Altijd HTTPS gebruiken".' },
];

/** Optioneel recht voor Vindbaarheid: of "AI-bots blokkeren" aanstaat. Zonder dit recht: niet gecontroleerd. */
export const CLOUDFLARE_RECHT_VINDBAARHEID = { naam: 'Zone → Bot Management → Lezen (optioneel)', uitleg: 'Alleen om te zien of "AI-bots blokkeren" aanstaat, voor het tabblad Vindbaarheid.' };

/** Herkent een Cloudflare-token aan de vorm (40 tekens). Geen echte controle: dat doet verifieer. */
export function lijktCloudflareToken(t: string): boolean {
  return /^[A-Za-z0-9_-]{40}$/.test(t.trim());
}

export function laatsteVier(t: string): string {
  return t.trim().slice(-4);
}

export interface CfZoneRuw {
  naam: string;
  status: string;
  /** null = niet kunnen lezen. */
  records: { naam: string; type: string; inhoud: string; proxied: boolean }[] | null;
  instellingen: { ssl?: string; altijdHttps?: string; minTls?: string } | null;
  /**
   * Vindbaarheid (2-12-2026): staat "AI-bots blokkeren" aan voor deze zone? Uit Bot Management
   * (`ai_bots_protection`). Vraagt het extra, optionele recht Zone → Bot Management → Lezen;
   * zonder dat recht null = niet gecontroleerd (nooit "niet geblokkeerd").
   */
  aiBots?: 'block' | 'disabled' | 'only_on_ad_pages' | null;
}
export interface CloudflareRuw {
  zones: CfZoneRuw[] | null;
  /** Rechten die het token heeft en die we niet nodig hebben. */
  teVeel: string[];
  fout?: string;
}

const PRIVE = /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

export function beoordeelCloudflare(r: CloudflareRuw): CloudUitkomst {
  const dekking: Dekking[] = [];
  const assets: CloudAsset[] = [];
  const v = { sslUit: [] as string[], flexibel: [] as string[], geenHttps: [] as string[], oudeTls: [] as string[], direct: [] as string[] };
  if (r.zones === null) dekking.push({ onderdeel: 'zones', status: 'niet_gecontroleerd', reden: r.fout ?? 'Niet kunnen lezen.' });
  for (const z of r.zones ?? []) {
    if (z.status !== 'active') continue;
    assets.push({ soort: 'dns-zone', waarde: z.naam, bron: 'Cloudflare', openbaar: true, scannen: false });
    dekking.push(z.records ? { onderdeel: `${z.naam}: DNS`, status: 'gecontroleerd' } : { onderdeel: `${z.naam}: DNS`, status: 'niet_gecontroleerd', reden: 'Het token mag de DNS-records niet lezen (Zone → DNS → Lezen ontbreekt).' });
    for (const rec of z.records ?? []) {
      if (!['A', 'AAAA', 'CNAME'].includes(rec.type)) continue;
      const openbaarDoel = rec.type === 'CNAME' || !PRIVE.test(rec.inhoud);
      assets.push({ soort: 'hostnaam', waarde: rec.naam, bron: `Cloudflare ${z.naam}: ${rec.type}${rec.proxied ? ' via Cloudflare' : ` → ${rec.inhoud}`}`, openbaar: true, scannen: openbaarDoel });
      if (!rec.proxied && rec.type !== 'CNAME' && openbaarDoel) {
        assets.push({ soort: 'ip', waarde: rec.inhoud, bron: `Cloudflare ${z.naam}: ${rec.naam} (rechtstreeks, niet via Cloudflare)`, openbaar: true, scannen: true });
        v.direct.push(`${rec.naam} → ${rec.inhoud}`);
      }
    }
    dekking.push(z.instellingen ? { onderdeel: `${z.naam}: instellingen`, status: 'gecontroleerd' } : { onderdeel: `${z.naam}: instellingen`, status: 'niet_gecontroleerd', reden: 'Het token mag de instellingen niet lezen (Zone → Zone-instellingen → Lezen ontbreekt).' });
    const s = z.instellingen;
    if (!s) continue;
    if (s.ssl === 'off') v.sslUit.push(z.naam);
    else if (s.ssl === 'flexible') v.flexibel.push(z.naam);
    if (s.altijdHttps === 'off') v.geenHttps.push(z.naam);
    if (s.minTls === '1.0' || s.minTls === '1.1') v.oudeTls.push(`${z.naam} (TLS ${s.minTls})`);
  }
  // Dubbele ip's samenvoegen.
  const uniek = assets.filter((a, i) => assets.findIndex((x) => x.soort === a.soort && x.waarde === a.waarde) === i);

  const b: CloudBevinding[] = [];
  const n = (xs: unknown[]) => xs.length;
  if (n(v.sslUit)) b.push({ code: 'cf.ssl.uit', onderdeel: 'instellingen', urgentie: 'crit', titel: `SSL staat uit voor ${n(v.sslUit)} ${meervoud(n(v.sslUit), 'domein', 'domeinen')}`, actie: 'Zet in Cloudflare onder SSL/TLS de modus op "Volledig (strikt)".', bewijs: tien(v.sslUit) });
  if (n(v.flexibel)) b.push({ code: 'cf.ssl.flexibel', onderdeel: 'instellingen', urgentie: 'warn', titel: `${n(v.flexibel)} ${meervoud(n(v.flexibel), 'domein gebruikt', 'domeinen gebruiken')} SSL "Flexibel": het laatste stuk naar de server is onversleuteld`, actie: 'Zet een certificaat op de server (gratis via Cloudflare Origin CA) en kies daarna "Volledig (strikt)".', bewijs: tien(v.flexibel) });
  if (n(v.geenHttps)) b.push({ code: 'cf.https', onderdeel: 'instellingen', urgentie: 'warn', titel: `"Altijd HTTPS gebruiken" staat uit voor ${n(v.geenHttps)} ${meervoud(n(v.geenHttps), 'domein', 'domeinen')}`, actie: 'Zet het aan onder SSL/TLS → Edge-certificaten.', bewijs: tien(v.geenHttps) });
  if (n(v.oudeTls)) b.push({ code: 'cf.tls.oud', onderdeel: 'instellingen', urgentie: 'warn', titel: `Oude TLS-versies toegestaan voor ${n(v.oudeTls)} ${meervoud(n(v.oudeTls), 'domein', 'domeinen')}`, actie: 'Zet "Minimale TLS-versie" op 1.2 onder SSL/TLS → Edge-certificaten.', bewijs: tien(v.oudeTls) });
  if (n(v.direct)) b.push({ code: 'cf.dns.direct', onderdeel: 'dns', urgentie: 'ok', titel: `${n(v.direct)} ${meervoud(n(v.direct), 'adres gaat', 'adressen gaan')} rechtstreeks naar een server, niet via Cloudflare`, actie: 'Vaak bewust (bijv. mail). We nemen deze IP-adressen mee in de scan van buiten.', bewijs: tien(v.direct) });
  return { bevindingen: sorteerCloud(b), dekking, assets: uniek, teVeelRechten: r.teVeel };
}

export function testRuwCloudflare(): CloudflareRuw {
  return {
    teVeel: [],
    zones: [
      {
        naam: 'voorbeeld.nl',
        status: 'active',
        records: [
          { naam: 'voorbeeld.nl', type: 'A', inhoud: '203.0.113.10', proxied: true },
          { naam: 'www.voorbeeld.nl', type: 'CNAME', inhoud: 'voorbeeld.nl', proxied: true },
          { naam: 'portaal.voorbeeld.nl', type: 'A', inhoud: '198.51.100.7', proxied: false },
          { naam: 'mail.voorbeeld.nl', type: 'A', inhoud: '198.51.100.8', proxied: false },
          { naam: 'intern.voorbeeld.nl', type: 'A', inhoud: '10.0.0.5', proxied: false },
        ],
        instellingen: { ssl: 'flexible', altijdHttps: 'off', minTls: '1.0' },
      },
      { naam: 'voorbeeld-shop.nl', status: 'active', records: [{ naam: 'voorbeeld-shop.nl', type: 'A', inhoud: '203.0.113.20', proxied: true }], instellingen: { ssl: 'strict', altijdHttps: 'on', minTls: '1.2' } },
    ],
  };
}

// ---------------------------------------------------------------------------------------
// Echte uitlezing (alleen met de vlag aan). Eenvoudige JSON-API, alleen GET.
// ---------------------------------------------------------------------------------------

const API = 'https://api.cloudflare.com/client/v4';
type Fetch = typeof fetch;

export class CloudflareFout extends Error {
  constructor(
    readonly code: 'ongeldig' | 'netwerk' | 'onverwacht',
    message: string,
  ) {
    super(message);
  }
}

async function get<T>(f: Fetch, token: string, pad: string): Promise<T> {
  let res: Response;
  try {
    res = await f(`${API}${pad}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new CloudflareFout('netwerk', 'Cloudflare was niet bereikbaar. Probeer het straks opnieuw.');
  }
  const body = (await res.json().catch(() => null)) as { success?: boolean; result?: T } | null;
  if (res.status === 401 || res.status === 403) throw new CloudflareFout('ongeldig', 'Cloudflare accepteert dit token niet, of het mist een leesrecht.');
  if (!res.ok || !body?.success) throw new CloudflareFout('onverwacht', `Onverwacht antwoord van Cloudflare (${res.status}).`);
  return body.result as T;
}

/** Controleert het token (actief, niet verlopen). Het token zelf komt nooit in een foutmelding of log. */
export async function verifieerCloudflareToken(token: string, f: Fetch = fetch): Promise<{ verlooptOp: string | null }> {
  const r = await get<{ status: string; expires_on?: string }>(f, token, '/user/tokens/verify');
  if (r.status !== 'active') throw new CloudflareFout('ongeldig', 'Dit token is niet actief (verlopen of uitgezet).');
  return { verlooptOp: r.expires_on ?? null };
}

const MAX_ZONES = 200;

export async function leesCloudflare(token: string, f: Fetch = fetch): Promise<CloudflareRuw> {
  let zones: { id: string; name: string; status: string }[];
  try {
    zones = await get(f, token, `/zones?per_page=50&page=1`);
  } catch (e) {
    return { zones: null, teVeel: [], fout: e instanceof Error ? e.message : 'Niet kunnen lezen.' };
  }
  const uit: CfZoneRuw[] = [];
  for (const z of zones.slice(0, MAX_ZONES)) {
    const records = await get<{ name: string; type: string; content: string; proxied?: boolean }[]>(f, token, `/zones/${z.id}/dns_records?per_page=500`)
      .then((xs) => xs.map((x) => ({ naam: x.name, type: x.type, inhoud: x.content, proxied: Boolean(x.proxied) })))
      .catch(() => null);
    const inst = await get<{ id: string; value: unknown }[]>(f, token, `/zones/${z.id}/settings`)
      .then((xs) => {
        const w = (id: string) => (xs.find((x) => x.id === id)?.value as string | undefined) ?? undefined;
        return { ssl: w('ssl'), altijdHttps: w('always_use_https'), minTls: w('min_tls_version') };
      })
      .catch(() => null);
    const aiBots = await get<{ ai_bots_protection?: string }>(f, token, `/zones/${z.id}/bot_management`)
      .then((b) => (b.ai_bots_protection === 'block' || b.ai_bots_protection === 'disabled' || b.ai_bots_protection === 'only_on_ad_pages' ? b.ai_bots_protection : null))
      .catch(() => null);
    uit.push({ naam: z.name, status: z.status, records, instellingen: inst, aiBots });
  }
  return { zones: uit, teVeel: [] };
}

/**
 * Vindbaarheid: één zin over "AI-bots blokkeren" in Cloudflare, voor het tabblad Vindbaarheid.
 * Dicht het gat dat we van buiten niet kunnen zien: een firewall die AI-bots tegenhoudt. Ter info,
 * want het is vaak een bewuste keuze. null = niet gecontroleerd.
 */
export function cloudflareAiBotsZin(zone: Pick<CfZoneRuw, 'naam' | 'aiBots'>): { stand: 'info' | 'ok' | 'niet'; zin: string } {
  if (zone.aiBots === 'block') return { stand: 'info', zin: `In Cloudflare staat "AI-bots blokkeren" aan voor ${zone.naam}: AI-diensten zoals ChatGPT en Claude komen er dan niet langs. Is dat bewust? Dan hoef je niets te doen.` };
  if (zone.aiBots === 'only_on_ad_pages') return { stand: 'info', zin: `In Cloudflare blokkeert ${zone.naam} AI-bots alleen op pagina's met advertenties.` };
  if (zone.aiBots === 'disabled') return { stand: 'ok', zin: `In Cloudflare staat "AI-bots blokkeren" uit voor ${zone.naam}.` };
  return { stand: 'niet', zin: `Niet gecontroleerd: het Cloudflare-token mag de botinstellingen van ${zone.naam} niet lezen (Zone → Bot Management → Lezen).` };
}
