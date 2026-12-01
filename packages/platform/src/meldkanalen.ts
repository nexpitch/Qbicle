import { createHash, createHmac, randomBytes } from 'node:crypto';
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import type { Ernst } from './bewaking-regels.ts';
import { many, one, type Queryable } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import type { Kluis } from './kluis.ts';
import type { Mailer } from './mailer.ts';
import { authorize, isUuid } from './organizations.ts';
import { can } from './roles.ts';
import { eisFunctie } from './pakketfuncties.ts';

/**
 * Meldkanalen: Qbicle laat het weten in Teams, Slack, per mail aan de IT-partner
 * of via een webhook (Zapier, Make, Power Automate, eigen systeem).
 *
 * Slimme standaard: mail aan eigenaren en beheerders staat altijd aan. Een kanaal
 * is een extra, voor teams en IT-partners die ergens anders leven.
 *
 * Wat we melden (geen spam):
 * - alleen nieuwe dingen (de bewaking en het dreigingsnieuws melden een signaal één keer);
 * - standaard alleen "Direct nakijken"; per kanaal kan "ook Aandacht" aan;
 * - dezelfde melding gaat binnen 24 uur niet nog eens naar hetzelfde kanaal;
 * - hooguit MAX_PER_DAG meldingen per kanaal per 24 uur; daarboven slaan we over en
 *   staat het in het logboek (de mail aan eigenaren gaat gewoon door).
 *
 * Veiligheid:
 * - Teams en Slack: alleen adressen van Slack en Microsoft zelf;
 * - webhook: alleen https op poort 443, en we weigeren elk adres dat (na DNS) naar een
 *   intern of privé IP-adres wijst, ook bij het versturen zelf (tegen DNS-trucs);
 * - e-mail: pas na bevestiging door de ontvanger, met afmeldlink in elke mail;
 * - adressen en sleutels staan versleuteld in de kluis; in de interface alleen de laatste tekens;
 * - in logboek en audit nooit een adres, sleutel of antwoord van de ontvanger;
 * - we sturen alleen titel, korte regels en een link, nooit technische details.
 */

export type KanaalSoort = 'teams' | 'slack' | 'webhook' | 'email';
export const KANAAL_SOORTEN: KanaalSoort[] = ['teams', 'slack', 'email', 'webhook'];
export const KANAAL_NAAM: Record<KanaalSoort, string> = { teams: 'Teams', slack: 'Slack', webhook: 'Webhook', email: 'E-mail' };

export type KanaalStatus = 'werkt' | 'nog_niet_gebruikt' | 'wacht_op_bevestiging' | 'gepauzeerd' | 'fout' | 'uit';

export interface KanaalBericht {
  at: Date;
  aard: 'test' | 'melding' | 'overgeslagen';
  ok: boolean;
  reden: string | null;
  titel: string;
}

export interface Meldkanaal {
  id: string;
  soort: KanaalSoort;
  naam: string;
  /** Alleen de laatste tekens van het adres (of "j…@partner.nl"), om te herkennen welk het is. */
  adresEind: string;
  drempel: 'crit' | 'warn';
  actief: boolean;
  gepauzeerd: boolean;
  bevestigd: boolean;
  status: KanaalStatus;
  laatstOkAt: Date | null;
  laatsteFout: string | null;
  /** De laatste berichten (nieuwste eerst), voor het logboek op de pagina. */
  berichten: KanaalBericht[];
}

export interface KanaalMelding {
  ernst: Ernst;
  titel: string;
  /** Hooguit vijf korte regels (titels van signalen). */
  regels: string[];
  link: string;
}

/** Maximaal aantal kanalen per klant. */
export const MAX_KANALEN = 5;
/** Na zoveel mislukte pogingen achter elkaar zetten we het kanaal uit (de klant ziet waarom). */
export const MAX_FOUTEN = 10;
/** Hooguit zoveel meldingen per kanaal per 24 uur. */
export const MAX_PER_DAG = 10;
/** Zo lang is de bevestigingslink voor een e-mailkanaal geldig. */
export const BEVESTIG_DAGEN = 7;

/** Staat de algemene webhook aan? Uit tot na de pentest (QBICLE_WEBHOOK_AAN=1). */
export const webhookAanUitEnv = (env: NodeJS.ProcessEnv = process.env): boolean => env.QBICLE_WEBHOOK_AAN === '1';

// Adressen controleren ---------------------------------------------------------------------

const SLACK = /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9]+$/;
const TEAMS_HOSTS = [/\.webhook\.office\.com$/i, /\.logic\.azure\.com$/i, /\.api\.powerplatform\.com$/i, /\.environment\.api\.powerplatform\.com$/i];
const EMAIL = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

/** Is dit IP-adres intern, privé of anders niet bedoeld voor internet? */
export function isPriveAdres(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b, c] = ip.split('.').map(Number) as [number, number, number, number];
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || // CGNAT
      (a === 169 && b === 254) || // link-local, cloud-metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPriveAdres(mapped[1]!);
    return x === '::' || x === '::1' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || /^ff/.test(x) || x.startsWith('64:ff9b:') || x.startsWith('2001:db8');
  }
  return true;
}

function controleerWebhookAdres(a: string): string | null {
  let u: URL;
  try {
    u = new URL(a);
  } catch {
    return 'Dit is geen geldig adres.';
  }
  if (u.protocol !== 'https:') return 'Gebruik een adres dat begint met https://.';
  if ((u.port && u.port !== '443') || u.username || u.password) return 'Gebruik het adres zonder poortnummer of inlognaam.';
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (isIP(host)) return 'Gebruik een adres met een naam (zoals hooks.zapier.com), geen IP-adres.';
  if (!host.includes('.') || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain)$/.test(host)) {
    return 'Dit adres is niet bereikbaar vanaf internet.';
  }
  return null;
}

/** Mag dit adres voor deze soort? Geeft de reden in gewone taal als het niet mag. */
export function controleerAdres(soort: KanaalSoort, adres: string): string | null {
  const a = adres.trim();
  if (soort === 'slack') return SLACK.test(a) ? null : 'Dit is geen Slack-webhookadres. Het begint met https://hooks.slack.com/services/.';
  if (soort === 'email') return EMAIL.test(a) && a.length <= 254 ? null : 'Dit is geen geldig e-mailadres.';
  if (soort === 'webhook') return controleerWebhookAdres(a);
  let u: URL;
  try {
    u = new URL(a);
  } catch {
    return 'Dit is geen geldig adres.';
  }
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return 'Gebruik het https-adres dat Teams je gaf, zonder wijzigingen.';
  if (!TEAMS_HOSTS.some((h) => h.test(u.hostname))) return 'Dit is geen Teams-webhookadres. Maak in Teams een workflow "Post to a channel when a webhook request is received" en plak het adres dat je krijgt.';
  return null;
}

/** Wat we in de interface tonen om een kanaal te herkennen. Nooit het hele adres. */
export function adresHerkenning(soort: KanaalSoort, adres: string): string {
  if (soort === 'email') {
    const [lokaal, domein] = adres.trim().split('@');
    return `${(lokaal ?? '').slice(0, 1)}…@${domein ?? ''}`.slice(0, 80);
  }
  if (soort === 'webhook') {
    try {
      return `${new URL(adres).hostname} …${adres.trim().slice(-4)}`.slice(0, 80);
    } catch {
      return `…${adres.trim().slice(-6)}`;
    }
  }
  return `…${adres.trim().slice(-6)}`;
}

// Berichten ----------------------------------------------------------------------------------

/** Het bericht in het formaat van het kanaal. Pure functie. */
export function berichtVoor(soort: KanaalSoort, m: KanaalMelding, extra: { aard?: 'test' | 'melding'; tijd?: Date } = {}): unknown {
  const kop = m.ernst === 'crit' ? `Direct nakijken: ${m.titel}` : m.titel;
  const regels = m.regels.slice(0, 5);
  if (soort === 'slack') {
    const tekst = `*${kop}*\n${regels.map((r) => `• ${r}`).join('\n')}\n<${m.link}|Bekijk in Qbicle>`;
    return { text: tekst };
  }
  if (soort === 'webhook') {
    // Vaste velden, versie 1. Zapier en Make tonen ze als losse velden.
    return {
      versie: 1,
      bron: 'qbicle',
      aard: extra.aard ?? 'melding',
      ernst: m.ernst === 'crit' ? 'direct_nakijken' : m.ernst === 'warn' ? 'aandacht' : 'info',
      titel: m.titel,
      regels,
      link: m.link,
      tijd: (extra.tijd ?? new Date()).toISOString(),
    };
  }
  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body: [
            { type: 'TextBlock', text: kop, weight: 'Bolder', size: 'Medium', wrap: true, color: m.ernst === 'crit' ? 'Attention' : 'Default' },
            ...regels.map((r) => ({ type: 'TextBlock', text: `• ${r}`, wrap: true, spacing: 'Small' })),
          ],
          actions: [{ type: 'Action.OpenUrl', title: 'Bekijk in Qbicle', url: m.link }],
        },
      },
    ],
  };
}

/**
 * Handtekening voor de webhook: HMAC-SHA256 over "<tijd>.<body>" met de sleutel van het kanaal.
 * De ontvanger rekent hetzelfde na en weigert berichten ouder dan 5 minuten.
 */
export function onderteken(sleutel: string, tijd: number, body: string): string {
  return 'sha256=' + createHmac('sha256', sleutel).update(`${tijd}.${body}`, 'utf8').digest('hex');
}

const inhoudHash = (m: KanaalMelding) => createHash('sha256').update(JSON.stringify([m.ernst, m.titel, m.regels.slice(0, 5)]), 'utf8').digest('hex');
const tokenHash = (token: string) => createHash('sha256').update('qbicle-meldkanaal:' + token, 'utf8').digest();
const nieuwToken = () => randomBytes(24).toString('base64url');

// Versturen ----------------------------------------------------------------------------------

/** Minimaal wat we van een HTTP-client nodig hebben (fetch of de veilige client hieronder). */
export type Poster = (url: string, init: { method: 'POST'; headers: Record<string, string>; body: string; redirect: 'error'; signal: AbortSignal }) => Promise<{ ok: boolean; status: number }>;

/**
 * DNS-opzoeking die privé-adressen weigert. Wordt gebruikt bij het verbinden zelf, zodat een
 * naam die na de controle ineens naar een intern adres wijst (DNS-rebinding) toch geweigerd wordt.
 */
export function veiligeLookup(resolve: typeof dnsLookup = dnsLookup): LookupFunction {
  return ((hostname: string, options: { all?: boolean; family?: number }, cb: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void) => {
    resolve(hostname, { all: true, family: options?.family ?? 0 }, (err, adressen) => {
      if (err) return cb(err, '', 0);
      const lijst = adressen as LookupAddress[];
      if (!lijst.length || lijst.some((a) => isPriveAdres(a.address))) {
        const e: NodeJS.ErrnoException = new Error('Adres wijst naar een intern netwerk');
        e.code = 'QBICLE_PRIVE_ADRES';
        return cb(e, '', 0);
      }
      if (options?.all) return cb(null, lijst);
      cb(null, lijst[0]!.address, lijst[0]!.family);
    });
  }) as LookupFunction;
}

/** POST via https met de veilige DNS-opzoeking, zonder redirects te volgen. */
export const veiligePost: Poster = (url, init) =>
  new Promise((resolve, reject) => {
    const req = httpsRequest(url, { method: 'POST', headers: { ...init.headers, 'content-length': String(Buffer.byteLength(init.body)) }, lookup: veiligeLookup(), signal: init.signal }, (res) => {
      res.resume(); // antwoord van de ontvanger lezen we niet
      const status = res.statusCode ?? 0;
      resolve({ ok: status >= 200 && status < 300, status });
    });
    req.on('error', reject);
    req.end(init.body);
  });

interface Verzendopties {
  fetch?: Poster | typeof fetch;
  mailer?: Mailer;
}

/** Geheimen die bij een kanaal horen, alleen in het geheugen tijdens het versturen. */
interface Geheimen {
  adres: string;
  sleutel?: string;
}

/** Verstuurt één bericht; geeft null bij succes, anders een korte reden. Nooit een antwoord van de ontvanger. */
async function verstuur(soort: KanaalSoort, g: Geheimen, m: KanaalMelding, aard: 'test' | 'melding', opts: Verzendopties): Promise<string | null> {
  if (soort === 'email') {
    if (!opts.mailer) return 'mail staat uit';
    try {
      await opts.mailer.send(mailVoor(g.adres, m, aard, g.sleutel));
      return null;
    } catch {
      return 'mail kon niet worden verstuurd';
    }
  }
  const body = JSON.stringify(berichtVoor(soort, m, { aard }));
  const headers: Record<string, string> = { 'content-type': 'application/json', 'user-agent': 'Qbicle-meldingen/1' };
  if (soort === 'webhook' && g.sleutel) {
    const tijd = Math.floor(Date.now() / 1000);
    headers['qbicle-tijd'] = String(tijd);
    headers['qbicle-handtekening'] = onderteken(g.sleutel, tijd, body);
  }
  const post = (opts.fetch ?? (soort === 'webhook' ? veiligePost : fetch)) as Poster;
  try {
    const res = await post(g.adres, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(10_000) });
    return res.ok ? null : `HTTP ${res.status}`;
  } catch (err) {
    if (err instanceof Error && (err as NodeJS.ErrnoException).code === 'QBICLE_PRIVE_ADRES') return 'adres wijst naar een intern netwerk';
    return err instanceof Error && err.name === 'TimeoutError' ? 'geen antwoord' : 'niet bereikbaar';
  }
}

function mailVoor(adres: string, m: KanaalMelding, aard: 'test' | 'melding', afmeldcode: string | undefined) {
  const origin = new URL(m.link).origin;
  const afmelden = afmeldcode ? `\n\nGeen meldingen meer ontvangen? ${origin}/meldingen/afmelden/${afmeldcode}` : '';
  const kop = m.ernst === 'crit' ? `Direct nakijken: ${m.titel}` : m.titel;
  return {
    to: adres,
    subject: aard === 'test' ? 'Testbericht van Qbicle' : `Qbicle: ${kop}`,
    text: `${kop}\n\n${m.regels.slice(0, 5).map((r) => `- ${r}`).join('\n')}\n\nBekijk in Qbicle: ${m.link}${afmelden}`,
  };
}

// Database -----------------------------------------------------------------------------------

interface KanaalRow {
  id: string;
  soort: KanaalSoort;
  naam: string;
  url_eind: string;
  drempel: 'crit' | 'warn';
  actief: boolean;
  gepauzeerd: boolean;
  bevestigd_at: Date | null;
  laatst_ok_at: Date | null;
  laatste_fout: string | null;
}
const KOLOMMEN = 'id, soort, naam, url_eind, drempel, actief, gepauzeerd, bevestigd_at, laatst_ok_at, laatste_fout';

export function kanaalStatus(r: Pick<Meldkanaal, 'bevestigd' | 'actief' | 'gepauzeerd' | 'laatsteFout' | 'laatstOkAt'>): KanaalStatus {
  if (!r.bevestigd) return 'wacht_op_bevestiging';
  if (!r.actief) return 'uit';
  if (r.gepauzeerd) return 'gepauzeerd';
  if (r.laatsteFout) return 'fout';
  return r.laatstOkAt ? 'werkt' : 'nog_niet_gebruikt';
}

const toKanaal = (r: KanaalRow, berichten: KanaalBericht[] = []): Meldkanaal => {
  const k = {
    id: r.id,
    soort: r.soort,
    naam: r.naam,
    adresEind: r.url_eind,
    drempel: r.drempel,
    actief: r.actief,
    gepauzeerd: r.gepauzeerd,
    bevestigd: r.bevestigd_at !== null,
    laatstOkAt: r.laatst_ok_at,
    laatsteFout: r.laatste_fout,
    berichten,
  };
  return { ...k, status: kanaalStatus(k) };
};
const geheimCtx = (organizationId: string, id: string) => ({ organizationId, sourceId: `meldkanaal:${id}` });
const sleutelCtx = (organizationId: string, id: string) => ({ organizationId, sourceId: `meldkanaal-sleutel:${id}` });

async function logBericht(q: Queryable, kanaalId: string, organizationId: string, aard: KanaalBericht['aard'], ok: boolean, reden: string | null, m: KanaalMelding): Promise<void> {
  await q.query(
    `INSERT INTO meldkanaal_bericht (kanaal_id, organization_id, aard, ok, reden, titel, inhoud_hash) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [kanaalId, organizationId, aard, ok, reden?.slice(0, 200) ?? null, m.titel.slice(0, 200), inhoudHash(m)],
  );
  // Logboek klein houden: 90 dagen.
  await q.query(`DELETE FROM meldkanaal_bericht WHERE kanaal_id = $1 AND at < now() - interval '90 days'`, [kanaalId]);
}

export interface MeldkanalenInfo {
  kanalen: Meldkanaal[];
  kanMaken: boolean;
  /** Teams, Slack en webhook kunnen alleen met een kluis (versleutelde opslag). */
  kluis: boolean;
  /** Algemene webhook (feature-vlag). */
  webhookAan: boolean;
}

export async function listMeldkanalen(p: Platform, userId: string, organizationId: string): Promise<MeldkanalenInfo> {
  const access = await authorize(p.pool, userId, organizationId, 'org:lezen');
  const rows = await many<KanaalRow>(p.pool, `SELECT ${KOLOMMEN} FROM meldkanaal WHERE organization_id = $1 ORDER BY created_at`, [organizationId]);
  const berichten = await many<KanaalBericht & { kanaal_id: string }>(
    p.pool,
    `SELECT kanaal_id, at, aard, ok, reden, titel FROM (
       SELECT b.*, row_number() OVER (PARTITION BY kanaal_id ORDER BY at DESC, id DESC) AS nr FROM meldkanaal_bericht b WHERE organization_id = $1
     ) x WHERE nr <= 5 ORDER BY at DESC, id DESC`,
    [organizationId],
  );
  const perKanaal = new Map<string, KanaalBericht[]>();
  for (const { kanaal_id, ...b } of berichten) perKanaal.set(kanaal_id, [...(perKanaal.get(kanaal_id) ?? []), b]);
  return {
    kanalen: rows.map((r) => toKanaal(r, perKanaal.get(r.id))),
    kanMaken: can(access, 'org:wijzigen'),
    kluis: Boolean(p.kluis),
    webhookAan: Boolean(p.webhookAan),
  };
}

async function laadKanaal(p: Platform, organizationId: string, id: string): Promise<KanaalRow & { url_versleuteld: string; sleutel_versleuteld: string | null }> {
  if (!isUuid(id)) throw notFound('Dit kanaal');
  const r = await one<KanaalRow & { url_versleuteld: string; sleutel_versleuteld: string | null }>(
    p.pool,
    `SELECT ${KOLOMMEN}, url_versleuteld, sleutel_versleuteld FROM meldkanaal WHERE id = $1 AND organization_id = $2`,
    [id, organizationId],
  );
  if (!r) throw notFound('Dit kanaal');
  return r;
}

const testMelding = (p: Platform, organizationId: string, drempel: 'crit' | 'warn'): KanaalMelding => ({
  ernst: 'info',
  titel: 'Testbericht: Qbicle is gekoppeld',
  regels: [drempel === 'crit' ? 'Je krijgt hier alleen nieuwe meldingen die direct aandacht vragen.' : 'Je krijgt hier nieuwe meldingen die aandacht of directe actie vragen.'],
  link: `${p.config.appOrigin}/o/${organizationId}/koppelingen/meldingen`,
});

export async function addMeldkanaal(
  p: Platform,
  actor: Actor & { userId: string },
  organizationId: string,
  input: { soort: KanaalSoort; naam?: string; adres: string; drempel?: 'crit' | 'warn' },
  opts: { fetch?: Poster | typeof fetch } = {},
): Promise<Meldkanaal & { tekensleutel?: string }> {
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  if (!KANAAL_SOORTEN.includes(input.soort)) throw new PlatformError('ongeldige_invoer', 'Kies Teams, Slack, e-mail of webhook.');
  // Qbicle Start: meldingen per e-mail wel, Teams/Slack/webhook niet (Erik 1-12-2026).
  if (input.soort !== 'email') await eisFunctie(p, organizationId, 'meldkanalen');
  if (!p.kluis) throw new PlatformError('conflict', 'Meldkanalen zijn nog niet ingeschakeld op deze server.');
  if (input.soort === 'webhook' && !p.webhookAan) throw new PlatformError('conflict', 'De webhook komt binnenkort beschikbaar.');
  const fout = controleerAdres(input.soort, input.adres);
  if (fout) throw new PlatformError('ongeldige_invoer', fout);
  const n = await one<{ n: number }>(p.pool, `SELECT count(*)::int AS n FROM meldkanaal WHERE organization_id = $1`, [organizationId]);
  if ((n?.n ?? 0) >= MAX_KANALEN) throw new PlatformError('conflict', `Je kunt hooguit ${MAX_KANALEN} kanalen koppelen.`);
  const adres = input.soort === 'email' ? input.adres.trim().toLowerCase() : input.adres.trim();
  const naam = (input.naam?.trim() || (input.soort === 'email' ? `E-mail ${adres.split('@')[1]}` : KANAAL_NAAM[input.soort])).slice(0, 80);
  // Standaard alleen "Direct nakijken": weinig berichten, en dan ook echt belangrijk.
  const drempel = input.drempel === 'warn' ? 'warn' : 'crit';
  const id = (await one<{ id: string }>(p.pool, 'SELECT gen_random_uuid() AS id'))!.id;

  // Webhook: eigen ondertekensleutel; e-mail: afmeldcode en bevestigingslink.
  const sleutel = input.soort === 'webhook' ? `qwh_${randomBytes(24).toString('base64url')}` : input.soort === 'email' ? nieuwToken() : undefined;
  const bevestig = input.soort === 'email' ? nieuwToken() : undefined;

  if (input.soort !== 'email') {
    // Eerst een testbericht: zo weet de klant meteen dat het werkt. Komt het niet aan, dan slaan we niets op.
    const proef = await verstuur(input.soort, { adres, sleutel }, testMelding(p, organizationId, drempel), 'test', opts);
    if (proef) throw new PlatformError('ongeldige_invoer', `Het testbericht kwam niet aan (${proef}). Controleer het adres en probeer het opnieuw.`);
  }

  const r = await one<KanaalRow>(
    p.pool,
    `INSERT INTO meldkanaal (id, organization_id, soort, naam, url_versleuteld, url_eind, drempel, created_by, laatst_ok_at,
                             sleutel_versleuteld, bevestigd_at, bevestig_hash, bevestig_verloopt, afmeld_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now() + make_interval(days => $13), $14) RETURNING ${KOLOMMEN}`,
    [
      id,
      organizationId,
      input.soort,
      naam,
      p.kluis.seal(adres, geheimCtx(organizationId, id)),
      adresHerkenning(input.soort, adres),
      drempel,
      actor.userId,
      input.soort === 'email' ? null : new Date(),
      sleutel ? p.kluis.seal(sleutel, sleutelCtx(organizationId, id)) : null,
      input.soort === 'email' ? null : new Date(),
      bevestig ? tokenHash(bevestig) : null,
      BEVESTIG_DAGEN,
      input.soort === 'email' && sleutel ? tokenHash(sleutel) : null,
    ],
  );
  if (input.soort === 'email' && bevestig) {
    const org = await one<{ name: string }>(p.pool, 'SELECT name FROM organization WHERE id = $1', [organizationId]);
    await p.mailer.send({
      to: adres,
      subject: `Wil je meldingen van Qbicle ontvangen voor ${org?.name ?? 'een klant'}?`,
      text:
        `${actor.email ?? 'Iemand'} van ${org?.name ?? 'een organisatie'} wil dat je meldingen van Qbicle ontvangt ` +
        `als er iets nieuws is aan hun internetsystemen dat direct aandacht vraagt. Hooguit ${MAX_PER_DAG} per dag.\n\n` +
        `Ja, stuur mij de meldingen: ${p.config.appOrigin}/meldingen/bevestigen/${bevestig}\n\n` +
        `Ken je deze organisatie niet of wil je dit niet? Doe dan niets: zonder klik sturen we niets. De link werkt ${BEVESTIG_DAGEN} dagen.`,
    });
  } else {
    await logBericht(p.pool, id, organizationId, 'test', true, null, testMelding(p, organizationId, drempel));
  }
  await audit(p.pool, actor, { organizationId, action: 'meldkanaal.toegevoegd', subject: id, detail: { soort: input.soort, naam, drempel } });
  const kanaal = toKanaal(r!);
  return input.soort === 'webhook' ? { ...kanaal, tekensleutel: sleutel } : kanaal;
}

export async function removeMeldkanaal(p: Platform, actor: Actor & { userId: string }, organizationId: string, id: string): Promise<void> {
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  if (!isUuid(id)) throw notFound('Dit kanaal');
  const r = await one<{ soort: string }>(p.pool, `DELETE FROM meldkanaal WHERE id = $1 AND organization_id = $2 RETURNING soort`, [id, organizationId]);
  if (!r) throw notFound('Dit kanaal');
  await audit(p.pool, actor, { organizationId, action: 'meldkanaal.verwijderd', subject: id, detail: { soort: r.soort } });
}

/** Pauzeren, hervatten of de drempel wijzigen. Hervatten zet een uitgezet kanaal ook weer aan. */
export async function wijzigMeldkanaal(
  p: Platform,
  actor: Actor & { userId: string },
  organizationId: string,
  id: string,
  input: { gepauzeerd?: boolean; drempel?: 'crit' | 'warn' },
): Promise<Meldkanaal> {
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  await laadKanaal(p, organizationId, id);
  const r = await one<KanaalRow>(
    p.pool,
    `UPDATE meldkanaal SET
        gepauzeerd = COALESCE($3, gepauzeerd),
        drempel = COALESCE($4, drempel),
        actief = CASE WHEN $3 = false THEN true ELSE actief END,
        fouten_op_rij = CASE WHEN $3 = false THEN 0 ELSE fouten_op_rij END
      WHERE id = $1 AND organization_id = $2 RETURNING ${KOLOMMEN}`,
    [id, organizationId, input.gepauzeerd ?? null, input.drempel ?? null],
  );
  await audit(p.pool, actor, { organizationId, action: 'meldkanaal.gewijzigd', subject: id, detail: { ...input } });
  return toKanaal(r!);
}

/** Testknop: stuurt een testbericht en zet het kanaal weer aan als het lukt. */
export async function testMeldkanaal(
  p: Platform,
  actor: Actor & { userId: string },
  organizationId: string,
  id: string,
  opts: { fetch?: Poster | typeof fetch } = {},
): Promise<{ ok: boolean; reden: string | null }> {
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  if (!p.kluis) throw new PlatformError('conflict', 'Meldkanalen zijn nog niet ingeschakeld op deze server.');
  const k = await laadKanaal(p, organizationId, id);
  if (!k.bevestigd_at) throw new PlatformError('conflict', 'De ontvanger heeft dit adres nog niet bevestigd. Vraag om op de link in de mail te klikken.');
  const m = testMelding(p, organizationId, k.drempel);
  let reden: string | null;
  try {
    reden = await verstuur(k.soort, geheimenVan(p.kluis, organizationId, k), m, 'test', { fetch: opts.fetch, mailer: p.mailer });
  } catch {
    reden = 'adres kon niet worden gelezen';
  }
  await logBericht(p.pool, id, organizationId, 'test', !reden, reden, m);
  if (reden) await p.pool.query(`UPDATE meldkanaal SET laatste_fout = $2 WHERE id = $1`, [id, reden]);
  else await p.pool.query(`UPDATE meldkanaal SET fouten_op_rij = 0, laatste_fout = NULL, actief = true, laatst_ok_at = now() WHERE id = $1`, [id]);
  await audit(p.pool, actor, { organizationId, action: 'meldkanaal.getest', subject: id, detail: { soort: k.soort, ok: !reden } });
  return { ok: !reden, reden };
}

function geheimenVan(kluis: Kluis, organizationId: string, k: { id: string; url_versleuteld: string; sleutel_versleuteld: string | null }): Geheimen {
  return {
    adres: kluis.open(k.url_versleuteld, geheimCtx(organizationId, k.id)),
    sleutel: k.sleutel_versleuteld ? kluis.open(k.sleutel_versleuteld, sleutelCtx(organizationId, k.id)) : undefined,
  };
}

/** De ontvanger van een e-mailkanaal bevestigt met de link uit de mail. Openbaar, zonder inlog. */
export async function bevestigEmailKanaal(p: Platform, token: string): Promise<{ organisatie: string } | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const r = await one<{ id: string; organization_id: string; name: string }>(
    p.pool,
    `UPDATE meldkanaal k SET bevestigd_at = now(), bevestig_hash = NULL, bevestig_verloopt = NULL
       FROM organization o
      WHERE k.bevestig_hash = $1 AND k.bevestig_verloopt > now() AND o.id = k.organization_id
      RETURNING k.id, k.organization_id, o.name`,
    [tokenHash(token)],
  );
  if (!r) return null;
  await audit(p.pool, { userId: null }, { organizationId: r.organization_id, action: 'meldkanaal.bevestigd', subject: r.id });
  return { organisatie: r.name };
}

/** Afmelden via de link onder elke mail. Openbaar; verwijdert het kanaal. */
export async function afmeldenEmailKanaal(p: Platform, token: string): Promise<{ organisatie: string } | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const r = await one<{ id: string; organization_id: string; name: string }>(
    p.pool,
    `DELETE FROM meldkanaal k USING organization o
      WHERE k.afmeld_hash = $1 AND o.id = k.organization_id
      RETURNING k.id, k.organization_id, o.name`,
    [tokenHash(token)],
  );
  if (!r) return null;
  await audit(p.pool, { userId: null }, { organizationId: r.organization_id, action: 'meldkanaal.afgemeld', subject: r.id });
  return { organisatie: r.name };
}

const ERNST_ORDE: Record<Ernst, number> = { crit: 0, warn: 1, info: 2 };

/**
 * Stuurt een melding naar alle actieve kanalen van een klant die bij deze ernst
 * horen, met de regels tegen spam. Fouten komen bij het kanaal te staan; ze stoppen de worker nooit.
 */
export async function meldViaKanalen(
  q: Queryable,
  kluis: Kluis | undefined,
  organizationId: string,
  m: KanaalMelding,
  opts: Verzendopties = {},
): Promise<{ verstuurd: number; mislukt: number; overgeslagen: number }> {
  const res = { verstuurd: 0, mislukt: 0, overgeslagen: 0 };
  if (!kluis || m.ernst === 'info') return res;
  const hash = inhoudHash(m);
  const rows = await many<{ id: string; soort: KanaalSoort; url_versleuteld: string; sleutel_versleuteld: string | null; drempel: 'crit' | 'warn'; vandaag: number; al: boolean }>(
    q,
    `SELECT k.id, k.soort, k.url_versleuteld, k.sleutel_versleuteld, k.drempel,
            (SELECT count(*)::int FROM meldkanaal_bericht b WHERE b.kanaal_id = k.id AND b.aard = 'melding' AND b.ok AND b.at > now() - interval '24 hours') AS vandaag,
            EXISTS (SELECT 1 FROM meldkanaal_bericht b WHERE b.kanaal_id = k.id AND b.aard = 'melding' AND b.ok AND b.inhoud_hash = $2 AND b.at > now() - interval '24 hours') AS al
       FROM meldkanaal k
      WHERE k.organization_id = $1 AND k.actief AND NOT k.gepauzeerd AND k.bevestigd_at IS NOT NULL`,
    [organizationId, hash],
  );
  for (const k of rows) {
    if (ERNST_ORDE[m.ernst] > ERNST_ORDE[k.drempel]) continue;
    if (k.al) continue; // precies deze melding ging vandaag al; niet nog eens loggen
    if (k.vandaag >= MAX_PER_DAG) {
      res.overgeslagen++;
      await logBericht(q, k.id, organizationId, 'overgeslagen', false, `dagmaximum van ${MAX_PER_DAG} bereikt`, m);
      continue;
    }
    let fout: string | null;
    try {
      fout = await verstuur(k.soort, geheimenVan(kluis, organizationId, k), m, 'melding', opts);
    } catch {
      fout = 'adres kon niet worden gelezen';
    }
    await logBericht(q, k.id, organizationId, 'melding', !fout, fout, m);
    if (fout) {
      res.mislukt++;
      await q.query(
        `UPDATE meldkanaal SET fouten_op_rij = fouten_op_rij + 1, laatste_fout = $2, actief = fouten_op_rij + 1 < $3 WHERE id = $1`,
        [k.id, fout, MAX_FOUTEN],
      );
    } else {
      res.verstuurd++;
      await q.query(`UPDATE meldkanaal SET fouten_op_rij = 0, laatste_fout = NULL, laatst_ok_at = now() WHERE id = $1`, [k.id]);
    }
  }
  return res;
}
