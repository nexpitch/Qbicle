/**
 * Openbare certificaatlogboeken (Certificate Transparency).
 *
 * Elke certificaatuitgever moet elk certificaat in openbare logboeken zetten. Wie
 * daarin kijkt, ziet dus elke naam onder een domein waarvoor iemand een beveiligde
 * verbinding heeft aangevraagd: een nieuwe webshop, een testomgeving, of iemand die
 * controle over een deel van het domein heeft gekregen.
 *
 * Dit is passief: we lezen een openbare zoekdienst (crt.sh). We maken geen
 * verbinding met de servers van de klant.
 */

export interface CtCertificaat {
  namen: string[];
  uitgever: string;
  vanaf: string;
  tot: string;
}

export interface CtWaarneming {
  /** Alle namen onder het domein op certificaten die nu nog geldig zijn. */
  namen: string[];
  /** De organisaties die die certificaten uitgaven. */
  uitgevers: string[];
  /** De nieuwste certificaten (hoogstens 20), voor de uitleg. */
  recent: CtCertificaat[];
}

const MAX_NAMEN = 300;

/** "C=US, O=Let's Encrypt, CN=R11" -> "Let's Encrypt". */
export function uitgeverUit(issuerName: string): string {
  const o = issuerName.match(/(?:^|,\s*)O=(?:"([^"]+)"|([^,]+))/);
  if (o) return (o[1] ?? o[2]!).trim();
  const cn = issuerName.match(/(?:^|,\s*)CN=([^,]+)/);
  return (cn?.[1] ?? issuerName).trim().slice(0, 120);
}

const hoort = (naam: string, domein: string) => naam === domein || naam.endsWith(`.${domein}`) || naam === `*.${domein}`;

/** Leest het JSON-antwoord van crt.sh. Verlopen certificaten tellen niet mee. */
export function parseCrtSh(doc: unknown, domein: string, now: Date): CtWaarneming {
  if (!Array.isArray(doc)) throw new Error('Onverwacht antwoord van het certificaatlogboek.');
  const d = domein.toLowerCase();
  const certs: CtCertificaat[] = [];
  for (const raw of doc) {
    const r = raw as Record<string, unknown>;
    const tot = typeof r.not_after === 'string' ? r.not_after : '';
    const vanaf = typeof r.not_before === 'string' ? r.not_before : '';
    if (!tot || new Date(`${tot}Z`).getTime() < now.getTime()) continue;
    const namen = String(r.name_value ?? '')
      .split(/\s+/)
      .map((n) => n.trim().toLowerCase().replace(/\.$/, ''))
      .filter((n) => n && hoort(n, d));
    if (!namen.length) continue;
    certs.push({ namen: [...new Set(namen)].sort(), uitgever: uitgeverUit(String(r.issuer_name ?? '')), vanaf, tot });
  }
  certs.sort((a, b) => b.vanaf.localeCompare(a.vanaf));
  const namen = [...new Set(certs.flatMap((c) => c.namen))].sort().slice(0, MAX_NAMEN);
  const uitgevers = [...new Set(certs.map((c) => c.uitgever).filter(Boolean))].sort();
  return { namen, uitgevers, recent: certs.slice(0, 20) };
}

/**
 * Haalt de geldige certificaten onder `domein` op. Geeft null als het logboek niet
 * antwoordt: dan weten we niets, en "niets weten" is nooit een verandering.
 */
export async function ctVoorDomein(
  domein: string,
  opts: { fetch?: typeof fetch; timeoutMs?: number; now?: Date; baseUrl?: string } = {},
): Promise<CtWaarneming | null> {
  const f = opts.fetch ?? fetch;
  const url = `${opts.baseUrl ?? 'https://crt.sh/'}?q=${encodeURIComponent(`%.${domein}`)}&output=json&exclude=expired`;
  try {
    const res = await f(url, { headers: { accept: 'application/json', 'user-agent': 'qbicle-bewaking' }, signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000) });
    if (!res.ok) return null;
    return parseCrtSh(await res.json(), domein, opts.now ?? new Date());
  } catch {
    return null;
  }
}
