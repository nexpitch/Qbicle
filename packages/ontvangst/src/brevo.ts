import { AFGEKAPT } from './authenticatie.ts';
import { GRENZEN, htmlNaarTekst, kaalAdres, OntvangstFout, type InkomendBericht, type Koppen } from './bericht.ts';

/**
 * Brevo Inbound Parsing: Brevo ontvangt de mail op rapport.qbicle.nl (MX naar Brevo) en
 * stuurt per bericht een webhook met JSON `{ items: [...] }`. Bijlagen zitten er niet in:
 * die halen we op met het DownloadToken via
 *   GET https://api.brevo.com/v3/inbound/attachments/{downloadToken}   header api-key
 * Veldnamen volgens de documentatie van Brevo (december 2026); nog te verifiëren met een
 * echt bericht (zie docs/ontvangst.md). Onbekende of ontbrekende velden geven geen fout,
 * maar een leeg veld: een bericht zonder bruikbaar adres wordt daarna genegeerd.
 */

interface BrevoAdres {
  Name?: string | null;
  Address?: string | null;
}

interface BrevoBijlage {
  Name?: string;
  ContentType?: string;
  ContentLength?: number;
  DownloadToken?: string;
}

export interface BrevoItem {
  Uuid?: string[];
  MessageId?: string;
  From?: BrevoAdres;
  To?: BrevoAdres[];
  Cc?: BrevoAdres[];
  Recipients?: string[];
  SentAtDate?: string;
  Subject?: string;
  RawTextBody?: string;
  RawHtmlBody?: string;
  ExtractedMarkdownMessage?: string;
  Attachments?: BrevoBijlage[];
  /** Alle kopregels: een object naam → tekst, of tekst[] als de kopregel vaker voorkomt (volgorde van het bericht). */
  Headers?: Record<string, string | string[]> | null;
}

export const BREVO_BIJLAGE_URL = 'https://api.brevo.com/v3/inbound/attachments/';

export interface BrevoOpties {
  apiKey?: string;
  /**
   * Het ruwe webhook-lichaam. JSON.parse houdt bij een dubbele sleutel alleen de laatste over; met de
   * ruwe tekst zien we dat (en dan vertrouwt de afzendercontrole niets).
   */
  ruw?: string;
  fetch?: typeof fetch;
}

/** Haalt een bijlage op bij Brevo, met een harde grens op de grootte. */
export async function brevoBijlage(token: string, opts: BrevoOpties): Promise<Buffer> {
  if (!opts.apiKey) throw new OntvangstFout('BREVO_API_KEY ontbreekt: bijlage kan niet worden opgehaald.');
  if (!/^[A-Za-z0-9._~-]{1,500}$/.test(token)) throw new OntvangstFout('Ongeldig downloadtoken.');
  const res = await (opts.fetch ?? fetch)(BREVO_BIJLAGE_URL + encodeURIComponent(token), {
    headers: { 'api-key': opts.apiKey, accept: 'application/octet-stream' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new OntvangstFout(`Brevo gaf de bijlage niet: HTTP ${res.status}`);
  const lengte = Number(res.headers.get('content-length') ?? '0');
  if (lengte > GRENZEN.bijlageBytes) throw new OntvangstFout('Bijlage is te groot.');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > GRENZEN.bijlageBytes) throw new OntvangstFout('Bijlage is te groot.');
  return buf;
}

/** Kopregels uit de webhook naar dezelfde vorm als bij ruwe MIME. Begrensd tegen grote invoer. */
export function brevoKoppen(h: BrevoItem['Headers']): Koppen {
  const koppen: Koppen = new Map();
  if (!h || typeof h !== 'object' || Array.isArray(h)) return koppen;
  // Begrensd, maar nooit stil: wordt er iets weggelaten of afgekapt, dan markeren we dat en
  // vertrouwt de afzendercontrole niets (de echte regel kan net weggevallen zijn).
  let afgekapt = false;
  const entries = Object.entries(h);
  if (entries.length > 200) afgekapt = true;
  for (const [naam, waarde] of entries.slice(0, 200)) {
    const ruwe: unknown[] = Array.isArray(waarde) ? waarde : [waarde];
    const alle = ruwe.filter((x): x is string => typeof x === 'string');
    if (alle.length !== ruwe.length) afgekapt = true; // een waarde die geen tekst is: niet stil weglaten
    if (alle.length > 50 || alle.some((x) => x.length > 16_000) || naam.length > 100) afgekapt = true;
    const lijst = alle.slice(0, 50).map((x) => x.slice(0, 16_000));
    const sleutel = naam.toLowerCase().slice(0, 100);
    if (lijst.length) koppen.set(sleutel, [...(koppen.get(sleutel) ?? []), ...lijst]);
  }
  if (afgekapt) koppen.set(AFGEKAPT, ['1']);
  return koppen;
}

export function leesBrevoItem(item: BrevoItem, opts: BrevoOpties = {}, ontvangen = new Date()): InkomendBericht {
  const adressen = [...(item.Recipients ?? []), ...(item.To ?? []).map((a) => a.Address ?? ''), ...(item.Cc ?? []).map((a) => a.Address ?? '')]
    .map(kaalAdres)
    .filter(Boolean);
  const datum = Date.parse(item.SentAtDate ?? '');
  const tekst = item.RawTextBody?.trim() ? item.RawTextBody : item.RawHtmlBody ? htmlNaarTekst(item.RawHtmlBody) : (item.ExtractedMarkdownMessage ?? '');
  const id = (item.MessageId ?? '').replace(/[<>\s]/g, '') || (item.Uuid?.[0] ? `brevo:${item.Uuid[0]}` : '');
  if (!id) throw new OntvangstFout('Bericht zonder MessageId of Uuid.');
  return {
    berichtId: id.slice(0, 300),
    van: kaalAdres(item.From?.Address ?? ''),
    aan: [...new Set(adressen)],
    onderwerp: (item.Subject ?? '').slice(0, 500),
    tekst: tekst.slice(0, GRENZEN.tekstTekens),
    datum: Number.isFinite(datum) ? new Date(datum) : ontvangen,
    bijlagen: (item.Attachments ?? []).slice(0, GRENZEN.bijlagen).map((b) => ({
      naam: (b.Name ?? 'bijlage').slice(0, 200),
      type: (b.ContentType ?? '').toLowerCase(),
      grootte: Number(b.ContentLength ?? 0),
      ...(b.DownloadToken ? { ophalen: () => brevoBijlage(b.DownloadToken!, opts) } : {}),
    })),
    koppen: brevoKoppen(item.Headers),
    route: 'brevo',
  };
}

/** De hele webhook-body. Een ongeldige body is een fout; een leeg `items` is gewoon niets. */
export function leesBrevoWebhook(body: unknown, opts: BrevoOpties = {}, ontvangen = new Date()): InkomendBericht[] {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { items?: unknown }).items)) throw new OntvangstFout('Geen geldige Brevo-webhook.');
  const items = (body as { items: unknown[] }).items.slice(0, 50).filter((i): i is BrevoItem => Boolean(i) && typeof i === 'object');
  const berichten = items.map((i) => leesBrevoItem(i, opts, ontvangen));
  if (opts.ruw !== undefined && dubbeleKopsleutels(opts.ruw)) for (const b of berichten) b.koppen?.set(AFGEKAPT, ['1']);
  return berichten;
}

/**
 * Heeft een object in de ruwe tekst een sleutel twee keer (JSON.parse houdt dan alleen de laatste)?
 * Geldt voor elke sleutel, dus ook voor `From` en elke andere kopregel. Escapes (\uXXXX) in een
 * sleutel lezen we eerst uit, zodat `Authentication\u002dResults` als dezelfde sleutel telt. Kunnen
 * we de tekst niet lezen, dan gaan we ervan uit dat er iets mis is.
 */
export function dubbeleKopsleutels(ruw: string): boolean {
  if (ruw.length > 50_000_000) return true;
  const stapel: (Set<string> | null)[] = [];
  let i = 0;
  let verwachtSleutel = false;
  while (i < ruw.length) {
    const c = ruw[i]!;
    if (c === '"') {
      let j = i + 1;
      while (j < ruw.length && ruw[j] !== '"') j += ruw[j] === '\\' ? 2 : 1;
      if (j >= ruw.length) return true;
      const top = stapel[stapel.length - 1];
      if (verwachtSleutel && top) {
        let sleutel: string;
        try {
          sleutel = JSON.parse(ruw.slice(i, j + 1)) as string;
        } catch {
          return true;
        }
        if (top.has(sleutel)) return true;
        top.add(sleutel);
        verwachtSleutel = false;
      }
      i = j + 1;
      continue;
    }
    if (c === '{') {
      stapel.push(new Set());
      verwachtSleutel = true;
    } else if (c === '[') {
      stapel.push(null);
    } else if (c === '}' || c === ']') {
      stapel.pop();
      verwachtSleutel = false;
    } else if (c === ',') {
      verwachtSleutel = stapel[stapel.length - 1] instanceof Set;
    }
    i++;
  }
  return stapel.length !== 0;
}
