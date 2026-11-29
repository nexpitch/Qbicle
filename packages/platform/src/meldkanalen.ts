import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import type { Ernst } from './bewaking-regels.ts';
import { many, one, type Queryable } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import type { Kluis } from './kluis.ts';
import { authorize, isUuid } from './organizations.ts';
import { can } from './roles.ts';

/**
 * Meldingen in Teams of Slack, naast de mail.
 *
 * Slimme standaard: mail aan eigenaren en beheerders staat altijd aan. Een kanaal
 * is een extra, voor teams en IT-partners die in Teams of Slack leven.
 *
 * Veiligheid:
 * - alleen adressen van Slack en Microsoft zelf (geen willekeurige URL's: anders kan
 *   iemand onze servers laten praten met interne adressen);
 * - het adres is een geheim en staat versleuteld in de database;
 * - we sturen alleen de titel en een link, nooit technische details.
 */

export type KanaalSoort = 'teams' | 'slack';

export interface Meldkanaal {
  id: string;
  soort: KanaalSoort;
  naam: string;
  /** Alleen de laatste tekens van het adres, om te herkennen welk het is. */
  adresEind: string;
  drempel: 'crit' | 'warn';
  actief: boolean;
  laatstOkAt: Date | null;
  laatsteFout: string | null;
}

export interface KanaalMelding {
  ernst: Ernst;
  titel: string;
  /** Hooguit vijf korte regels (titels van signalen). */
  regels: string[];
  link: string;
}

const SLACK = /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9]+$/;
const TEAMS_HOSTS = [/\.webhook\.office\.com$/i, /\.logic\.azure\.com$/i, /\.api\.powerplatform\.com$/i, /\.environment\.api\.powerplatform\.com$/i];

/** Is dit een webhook-adres van Slack of Microsoft? Geeft de reden in gewone taal als het niet mag. */
export function controleerAdres(soort: KanaalSoort, adres: string): string | null {
  const a = adres.trim();
  if (soort === 'slack') return SLACK.test(a) ? null : 'Dit is geen Slack-webhookadres. Het begint met https://hooks.slack.com/services/.';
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

/** Het bericht in het formaat van het kanaal. Pure functie. */
export function berichtVoor(soort: KanaalSoort, m: KanaalMelding): unknown {
  const kop = m.ernst === 'crit' ? `Direct nakijken: ${m.titel}` : m.titel;
  const regels = m.regels.slice(0, 5);
  if (soort === 'slack') {
    const tekst = `*${kop}*\n${regels.map((r) => `• ${r}`).join('\n')}\n<${m.link}|Bekijk in Qbicle>`;
    return { text: tekst };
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

interface KanaalRow {
  id: string;
  soort: KanaalSoort;
  naam: string;
  url_eind: string;
  drempel: 'crit' | 'warn';
  actief: boolean;
  laatst_ok_at: Date | null;
  laatste_fout: string | null;
}
const toKanaal = (r: KanaalRow): Meldkanaal => ({
  id: r.id,
  soort: r.soort,
  naam: r.naam,
  adresEind: r.url_eind,
  drempel: r.drempel,
  actief: r.actief,
  laatstOkAt: r.laatst_ok_at,
  laatsteFout: r.laatste_fout,
});
const KOLOMMEN = 'id, soort, naam, url_eind, drempel, actief, laatst_ok_at, laatste_fout';
const geheimCtx = (organizationId: string, id: string) => ({ organizationId, sourceId: `meldkanaal:${id}` });

export async function listMeldkanalen(p: Platform, userId: string, organizationId: string): Promise<{ kanalen: Meldkanaal[]; kanMaken: boolean; kluis: boolean }> {
  const access = await authorize(p.pool, userId, organizationId, 'org:lezen');
  const rows = await many<KanaalRow>(p.pool, `SELECT ${KOLOMMEN} FROM meldkanaal WHERE organization_id = $1 ORDER BY created_at`, [organizationId]);
  return { kanalen: rows.map(toKanaal), kanMaken: can(access, 'org:wijzigen'), kluis: Boolean(p.kluis) };
}

/** Maximaal aantal kanalen per klant. */
export const MAX_KANALEN = 5;

export async function addMeldkanaal(
  p: Platform,
  actor: Actor & { userId: string },
  organizationId: string,
  input: { soort: KanaalSoort; naam?: string; adres: string; drempel?: 'crit' | 'warn' },
  opts: { fetch?: typeof fetch } = {},
): Promise<Meldkanaal> {
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  if (!p.kluis) throw new PlatformError('conflict', 'Meldingen in Teams of Slack zijn nog niet ingeschakeld op deze server.');
  if (input.soort !== 'teams' && input.soort !== 'slack') throw new PlatformError('ongeldige_invoer', 'Kies Teams of Slack.');
  const fout = controleerAdres(input.soort, input.adres);
  if (fout) throw new PlatformError('ongeldige_invoer', fout);
  const n = await one<{ n: number }>(p.pool, `SELECT count(*)::int AS n FROM meldkanaal WHERE organization_id = $1`, [organizationId]);
  if ((n?.n ?? 0) >= MAX_KANALEN) throw new PlatformError('conflict', `Je kunt hooguit ${MAX_KANALEN} kanalen koppelen.`);
  const adres = input.adres.trim();
  const naam = (input.naam?.trim() || (input.soort === 'teams' ? 'Teams' : 'Slack')).slice(0, 80);
  const drempel = input.drempel === 'crit' ? 'crit' : 'warn';

  // Eerst een testbericht: zo weet de klant meteen dat het werkt.
  const proef = await verstuur(opts.fetch ?? fetch, input.soort, adres, {
    ernst: 'info',
    titel: 'Qbicle is gekoppeld aan dit kanaal',
    regels: [drempel === 'crit' ? 'Je krijgt hier alleen meldingen die direct aandacht vragen.' : 'Je krijgt hier meldingen die aandacht of directe actie vragen.'],
    link: `${p.config.appOrigin}/o/${organizationId}/bewaking`,
  });
  if (proef) throw new PlatformError('ongeldige_invoer', `Het testbericht kwam niet aan (${proef}). Controleer het adres en probeer het opnieuw.`);

  const id = (await one<{ id: string }>(p.pool, 'SELECT gen_random_uuid() AS id'))!.id;
  const r = await one<KanaalRow>(
    p.pool,
    `INSERT INTO meldkanaal (id, organization_id, soort, naam, url_versleuteld, url_eind, drempel, created_by, laatst_ok_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now()) RETURNING ${KOLOMMEN}`,
    [id, organizationId, input.soort, naam, p.kluis.seal(adres, geheimCtx(organizationId, id)), adres.slice(-6), drempel, actor.userId],
  );
  await audit(p.pool, actor, { organizationId, action: 'meldkanaal.toegevoegd', subject: id, detail: { soort: input.soort, naam, drempel } });
  return toKanaal(r!);
}

export async function removeMeldkanaal(p: Platform, actor: Actor & { userId: string }, organizationId: string, id: string): Promise<void> {
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  if (!isUuid(id)) throw notFound('Dit kanaal');
  const r = await one<{ soort: string }>(p.pool, `DELETE FROM meldkanaal WHERE id = $1 AND organization_id = $2 RETURNING soort`, [id, organizationId]);
  if (!r) throw notFound('Dit kanaal');
  await audit(p.pool, actor, { organizationId, action: 'meldkanaal.verwijderd', subject: id, detail: { soort: r.soort } });
}

/** POST naar het kanaal; geeft null bij succes, anders een korte reden. */
async function verstuur(f: typeof fetch, soort: KanaalSoort, adres: string, m: KanaalMelding): Promise<string | null> {
  try {
    const res = await f(adres, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(berichtVoor(soort, m)),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok ? null : `HTTP ${res.status}`;
  } catch (err) {
    return err instanceof Error && err.name === 'TimeoutError' ? 'geen antwoord' : 'niet bereikbaar';
  }
}

const ERNST_ORDE: Record<Ernst, number> = { crit: 0, warn: 1, info: 2 };
/** Na zoveel mislukte pogingen achter elkaar zetten we het kanaal uit (de klant ziet waarom). */
export const MAX_FOUTEN = 10;

/**
 * Stuurt een melding naar alle actieve kanalen van een klant die bij deze ernst
 * horen. Fouten komen bij het kanaal te staan; ze stoppen de worker nooit.
 */
export async function meldViaKanalen(
  q: Queryable,
  kluis: Kluis | undefined,
  organizationId: string,
  m: KanaalMelding,
  opts: { fetch?: typeof fetch } = {},
): Promise<{ verstuurd: number; mislukt: number }> {
  const res = { verstuurd: 0, mislukt: 0 };
  if (!kluis || m.ernst === 'info') return res;
  const rows = await many<{ id: string; soort: KanaalSoort; url_versleuteld: string; drempel: 'crit' | 'warn' }>(
    q,
    `SELECT id, soort, url_versleuteld, drempel FROM meldkanaal WHERE organization_id = $1 AND actief`,
    [organizationId],
  );
  for (const k of rows) {
    if (ERNST_ORDE[m.ernst] > ERNST_ORDE[k.drempel]) continue;
    let fout: string | null;
    try {
      fout = await verstuur(opts.fetch ?? fetch, k.soort, kluis.open(k.url_versleuteld, geheimCtx(organizationId, k.id)), m);
    } catch {
      fout = 'adres kon niet worden gelezen';
    }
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
