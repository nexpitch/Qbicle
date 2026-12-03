import { randomBytes, randomInt } from 'node:crypto';
import type { WpInventaris, WpOnderdeelIn, WpSignalenIn } from '@qbicle/scanner';
import { beoordeelInventaris, bewaartermijnBericht, WP_BEHEERDE_HOSTING, PG_MAX_MAANDEN, PG_SOORTEN, schoonPersoonsgegevens, schoonTermijnen, wpInventarisUit, type PgSoort, type PgTermijnen } from '@qbicle/scanner';
import { audit, SYSTEM_ACTOR, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { one, withTransaction } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import { authorize, isUuid } from './organizations.ts';
import { hashToken } from './tokens.ts';
import { hit, LIMITS } from './ratelimit.ts';
import { eisFunctie } from './pakketfuncties.ts';

/**
 * Koppeling met de Qbicle-plug-in voor WordPress (alleen-lezen, bèta in 1.0).
 *
 * 1. De klant (of zijn webbouwer via de deellink) maakt in Qbicle een koppelcode voor één website.
 * 2. De plug-in stuurt die code één keer naar /api/v1/wp/koppelen en krijgt een eigen sleutel terug.
 * 3. Daarna stuurt de plug-in één keer per dag het overzicht (WpInventaris) naar /api/v1/wp/overzicht.
 *
 * Alleen hashes van code en sleutel staan in de database. Een code werkt alleen voor de website
 * waarvoor hij gemaakt is. Intrekken in Qbicle zet de sleutel direct buiten werking.
 */

type UserActor = Actor & { userId: string };
const DAG = 86_400_000;
export const CODE_GELDIG_DAGEN = 7;
/** De plug-in stuurt één keer per dag; vaker dan eens per 10 minuten nemen we niet aan. */
const MIN_TUSSENTIJD_MS = 10 * 60_000;
const MAX_ONDERDELEN = 500;

const ALFABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // geen 0/O, 1/I: makkelijk over te typen

/** "QB-7K3MD-X9PQ2": 10 willekeurige tekens (50 bits). */
export function nieuweKoppelcode(): string {
  let s = '';
  for (let i = 0; i < 10; i++) s += ALFABET[randomInt(ALFABET.length)];
  return `QB-${s.slice(0, 5)}-${s.slice(5)}`;
}

/** Hoofdletters, zonder streepjes en spaties; null als het geen koppelcode kan zijn. */
export function normaliseerCode(code: unknown): string | null {
  if (typeof code !== 'string') return null;
  const c = code.toUpperCase().replace(/[\s-]/g, '').replace(/^QB/, '');
  return c.length === 10 && [...c].every((ch) => ALFABET.includes(ch)) ? c : null;
}

const codeHash = (genormaliseerd: string) => hashToken(`qbicle-wp-code:${genormaliseerd}`);

export function looksLikeWpSleutel(s: unknown): s is string {
  return typeof s === 'string' && /^qbw_[A-Za-z0-9_-]{43}$/.test(s);
}

export type WpKoppelStatus = 'geen' | 'wacht' | 'gekoppeld' | 'ingetrokken';

export interface WpKoppeling {
  status: WpKoppelStatus;
  codeVerlooptOp: Date | null;
  gekoppeldOp: Date | null;
  laatstGezien: Date | null;
  pluginVersie: string | null;
}

interface Row {
  id: string;
  code_hash: Buffer | null;
  code_verloopt_op: Date | null;
  sleutel_hash: Buffer | null;
  gekoppeld_op: Date | null;
  laatst_gezien: Date | null;
  plugin_versie: string | null;
  ingetrokken_op: Date | null;
}

function naarKoppeling(r: Row | undefined, now: Date): WpKoppeling {
  if (!r) return { status: 'geen', codeVerlooptOp: null, gekoppeldOp: null, laatstGezien: null, pluginVersie: null };
  const codeGeldig = r.code_hash && r.code_verloopt_op && r.code_verloopt_op.getTime() > now.getTime();
  const status: WpKoppelStatus = r.sleutel_hash && !r.ingetrokken_op ? 'gekoppeld' : codeGeldig ? 'wacht' : r.ingetrokken_op ? 'ingetrokken' : 'geen';
  return {
    status,
    codeVerlooptOp: codeGeldig ? r.code_verloopt_op : null,
    gekoppeldOp: r.gekoppeld_op,
    laatstGezien: r.laatst_gezien,
    pluginVersie: r.plugin_versie,
  };
}

async function websiteVan(p: Platform, organizationId: string, assetId: string): Promise<{ id: string; value: string }> {
  if (!isUuid(assetId)) throw notFound('Deze website');
  const a = await one<{ id: string; value: string }>(p.pool, `SELECT id, value FROM asset WHERE id = $1 AND organization_id = $2 AND type = 'website'`, [
    assetId,
    organizationId,
  ]);
  if (!a) throw notFound('Deze website');
  return a;
}

const COLS = 'id, code_hash, code_verloopt_op, sleutel_hash, gekoppeld_op, laatst_gezien, plugin_versie, ingetrokken_op';

export async function wpKoppeling(p: Platform, userId: string, organizationId: string, assetId: string, now = new Date()): Promise<WpKoppeling> {
  await authorize(p.pool, userId, organizationId, 'org:lezen');
  await websiteVan(p, organizationId, assetId);
  return naarKoppeling(await one<Row>(p.pool, `SELECT ${COLS} FROM wp_koppeling WHERE asset_id = $1`, [assetId]), now);
}

/** Ids van de websites in deze organisatie waarop de plug-in nu gekoppeld is (voor de startgids). */
export async function wpGekoppeldeWebsites(p: Platform, userId: string, organizationId: string): Promise<Set<string>> {
  await authorize(p.pool, userId, organizationId, 'org:lezen');
  const r = await p.pool.query<{ asset_id: string }>(
    'SELECT asset_id FROM wp_koppeling WHERE organization_id = $1 AND sleutel_hash IS NOT NULL AND ingetrokken_op IS NULL',
    [organizationId],
  );
  return new Set(r.rows.map((x) => x.asset_id));
}

/**
 * Nieuwe koppelcode voor deze website (7 dagen geldig). Een eerdere, nog niet gebruikte code vervalt.
 * Een al gekoppelde plug-in blijft werken tot de nieuwe code gebruikt wordt (bijv. bij verhuizing).
 */
export async function maakWpKoppelcode(p: Platform, actor: UserActor, organizationId: string, assetId: string, now = new Date()): Promise<{ code: string; verlooptOp: Date }> {
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  await eisFunctie(p, organizationId, 'wordpress');
  const site = await websiteVan(p, organizationId, assetId);
  await hit(p.pool, LIMITS.wpKoppelcodePerOrg, organizationId);
  const code = nieuweKoppelcode();
  const verlooptOp = new Date(now.getTime() + CODE_GELDIG_DAGEN * DAG);
  await withTransaction(p.pool, async (q) => {
    await q.query(
      `INSERT INTO wp_koppeling (organization_id, asset_id, code_hash, code_verloopt_op, created_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (asset_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, code_verloopt_op = EXCLUDED.code_verloopt_op`,
      [organizationId, site.id, codeHash(normaliseerCode(code)!), verlooptOp, actor.userId],
    );
    await audit(q, actor, { organizationId, action: 'wordpress.koppelcode_gemaakt', subject: site.id, detail: { website: site.value } });
  });
  return { code, verlooptOp };
}

export async function trekWpKoppelingIn(p: Platform, actor: UserActor, organizationId: string, assetId: string, now = new Date()): Promise<void> {
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const site = await websiteVan(p, organizationId, assetId);
  await withTransaction(p.pool, async (q) => {
    const r = await q.query(
      `UPDATE wp_koppeling SET sleutel_hash = NULL, code_hash = NULL, code_verloopt_op = NULL, ingetrokken_op = $2 WHERE asset_id = $1`,
      [site.id, now],
    );
    if (!r.rowCount) throw notFound('Deze koppeling');
    // Het laatste overzicht blijft niet staan: zonder koppeling is het niet meer actueel.
    await q.query(`DELETE FROM asset_attribute WHERE asset_id = $1 AND key = 'wp.inventaris'`, [site.id]);
    await audit(q, actor, { organizationId, action: 'wordpress.ingetrokken', subject: site.id, detail: { website: site.value } });
  });
}

/**
 * Bewaartermijnen per sectie (soort gegevens) uit het formulier op de websitepagina: per soort een aantal met eenheid
 * (maanden of jaar), of "bewaren" (niet opschonen). Velden: aantal_<soort>, eenheid_<soort>, bewaren_<soort>.
 */
export function termijnenUitFormulier(raw: Record<string, unknown>): { termijnen: PgTermijnen; weg: string[] } {
  const uit: PgTermijnen = {};
  const weg: string[] = [];
  for (const soort of Object.keys(PG_SOORTEN) as PgSoort[]) {
    if (!(`aantal_${soort}` in raw) && !(`bewaren_${soort}` in raw)) continue;
    if (raw[`bewaren_${soort}`]) {
      if (PG_SOORTEN[soort].standaard === null) weg.push(soort);
      else uit[soort] = null;
      continue;
    }
    const n = Number(String(raw[`aantal_${soort}`] ?? '').replace(',', '.'));
    const maanden = Math.round(raw[`eenheid_${soort}`] === 'jaar' ? n * 12 : n);
    if (!Number.isFinite(n) || maanden < 1 || maanden > PG_MAX_MAANDEN) {
      throw new PlatformError('ongeldige_invoer', `Vul bij ${PG_SOORTEN[soort].label} een termijn in van 1 maand tot ${PG_MAX_MAANDEN / 12} jaar, of kies "Niet opschonen".`);
    }
    // Gelijk aan de standaard: niets vastleggen, dan volgt de site later een betere standaard vanzelf.
    if (maanden === PG_SOORTEN[soort].standaard) weg.push(soort);
    else uit[soort] = maanden;
  }
  // Per formulier: form_<bron>__<id> = "sectie" (termijn van de sectie), "bewaren" of een aantal maanden.
  for (const [k, v] of Object.entries(raw)) {
    const m = /^form_([a-z0-9]+)__([A-Za-z0-9_-]{1,64})$/.exec(k);
    if (!m) continue;
    const sleutel = `form:${m[1]}:${m[2]}`;
    if (v === 'sectie') weg.push(sleutel);
    else if (v === 'bewaren') uit[sleutel] = null;
    else {
      const maanden = Number(v);
      if (!Number.isInteger(maanden) || maanden < 1 || maanden > PG_MAX_MAANDEN) throw new PlatformError('ongeldige_invoer', 'Kies per formulier een geldige bewaartermijn.');
      uit[sleutel] = maanden;
    }
  }
  if (!schoonTermijnen(uit)) throw new PlatformError('ongeldige_invoer', 'Onbekend formulier of onderdeel.');
  return { termijnen: uit, weg };
}

/** Slaat de bewaartermijnen voor deze website op; met maakBericht ook het verzoek aan de webbouwer (mailto-link). */
export async function zetWpBewaartermijnen(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  assetId: string,
  raw: Record<string, unknown>,
  now = new Date(),
): Promise<{ termijnen: PgTermijnen; mailto: string | null }> {
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const site = await websiteVan(p, organizationId, assetId);
  const { termijnen: nieuw, weg } = termijnenUitFormulier(raw);
  return withTransaction(p.pool, async (q) => {
    const oud = await one<{ value: { termijnen?: unknown } }>(q, `SELECT value FROM asset_attribute WHERE asset_id = $1 AND key = 'wp.bewaartermijnen' FOR UPDATE`, [site.id]);
    const termijnen: PgTermijnen = { ...(schoonTermijnen(oud?.value?.termijnen) ?? {}), ...nieuw };
    for (const k of weg) delete termijnen[k];
    await q.query(
      `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty)
       VALUES ($1, 'wp.bewaartermijnen', $2, $3, 'opgegeven')
       ON CONFLICT (asset_id, key) DO UPDATE SET value = EXCLUDED.value, observed_at = EXCLUDED.observed_at, certainty = EXCLUDED.certainty`,
      [site.id, JSON.stringify({ versie: 1, termijnen }), now],
    );
    await audit(q, actor, { organizationId, action: 'wordpress.bewaartermijnen_gewijzigd', subject: site.id, detail: { website: site.value, termijnen } });
    let mailto: string | null = null;
    if (raw.actie === 'webbouwer') {
      const inv = await one<{ value: unknown }>(q, `SELECT value FROM asset_attribute WHERE asset_id = $1 AND key = 'wp.inventaris'`, [site.id]);
      const pg = inv ? beoordeelInventaris(wpInventarisUit(inv.value)!, now, undefined, termijnen).persoonsgegevens : null;
      const bericht = pg ? bewaartermijnBericht(kaleHost(site.value) ?? site.value, pg) : null;
      if (bericht) mailto = `mailto:?subject=${encodeURIComponent(bericht.onderwerp)}&body=${encodeURIComponent(bericht.tekst)}`;
    }
    return { termijnen, mailto };
  });
}

/** Hostnaam zonder www., om de site van de plug-in met de website in Qbicle te vergelijken. */
export function kaleHost(url: string): string | null {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** Stap 2: de plug-in ruilt de koppelcode voor een eigen sleutel. Geen inlog; de code is het bewijs. */
export async function koppelWpPlugin(
  p: Platform,
  input: { code: unknown; site: unknown; pluginVersie?: unknown },
  ip: string | null,
  now = new Date(),
): Promise<{ sleutel: string; website: string }> {
  await hit(p.pool, LIMITS.wpKoppelenPerIp, ip ?? 'onbekend');
  const c = normaliseerCode(input.code);
  const fout = new PlatformError('niet_gevonden', 'Deze koppelcode klopt niet of is verlopen. Maak in Qbicle een nieuwe code.');
  if (!c || typeof input.site !== 'string') throw fout;
  return withTransaction(p.pool, async (q) => {
    const r = await one<Row & { organization_id: string; asset_id: string; value: string }>(
      q,
      `SELECT k.${COLS.split(', ').join(', k.')}, k.organization_id, k.asset_id, a.value
       FROM wp_koppeling k JOIN asset a ON a.id = k.asset_id WHERE k.code_hash = $1 FOR UPDATE OF k`,
      [codeHash(c)],
    );
    if (!r || !r.code_verloopt_op || r.code_verloopt_op.getTime() <= now.getTime()) throw fout;
    if (kaleHost(input.site as string) !== kaleHost(r.value)) {
      throw new PlatformError('ongeldige_invoer', `Deze koppelcode hoort bij ${kaleHost(r.value)}, niet bij ${kaleHost(input.site as string) ?? 'deze website'}.`);
    }
    const sleutel = 'qbw_' + randomBytes(32).toString('base64url');
    const versie = typeof input.pluginVersie === 'string' ? input.pluginVersie.slice(0, 40) : null;
    await q.query(
      `UPDATE wp_koppeling SET sleutel_hash = $2, code_hash = NULL, code_verloopt_op = NULL, gekoppeld_op = $3, ingetrokken_op = NULL,
         plugin_versie = $4, site = $5 WHERE id = $1`,
      [r.id, hashToken(sleutel), now, versie, (input.site as string).slice(0, 300)],
    );
    await audit(q, SYSTEM_ACTOR, { organizationId: r.organization_id, action: 'wordpress.gekoppeld', subject: r.asset_id, detail: { website: r.value, pluginVersie: versie } });
    return { sleutel, website: r.value };
  });
}

const tekst = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const versie = (v: unknown): string | undefined => {
  const t = tekst(v, 40);
  return t && /^[0-9A-Za-z.+_~-]+$/.test(t) ? t : undefined;
};

function onderdelen(v: unknown): WpOnderdeelIn[] {
  if (!Array.isArray(v)) return [];
  const out: WpOnderdeelIn[] = [];
  for (const x of v.slice(0, MAX_ONDERDELEN)) {
    const o = x as Record<string, unknown>;
    const slug = tekst(o?.slug, 120)?.toLowerCase();
    const v2 = versie(o?.versie);
    if (!slug || !/^[a-z0-9_.-]+$/.test(slug) || !v2) continue;
    const upd = versie(o.update);
    out.push({
      slug,
      naam: tekst(o.naam, 150) ?? slug,
      versie: v2,
      actief: o.actief === true,
      ...(upd ? { update: upd } : {}),
      ...(typeof o.autoUpdate === 'boolean' ? { autoUpdate: o.autoUpdate } : {}),
    });
  }
  return out;
}

const bool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);
const aantal = (v: unknown, max = 100_000): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? Math.min(v, max) : undefined);
const iso = (v: unknown): string | undefined => {
  if (typeof v !== 'string' || v.length > 40) return undefined;
  const t = Date.parse(v);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
};
const slugje = (v: unknown, max = 60): string | undefined => {
  const t = tekst(v, max)?.toLowerCase();
  return t && /^[a-z0-9_.-]+$/.test(t) ? t : undefined;
};
const obj = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);

/** De extra controles (plug-in 0.3+): alleen booleans, aantallen, datums en slugs. Tekst van de plug-in nemen we niet over. */
export function schoonSignalen(v: unknown): WpSignalenIn | undefined {
  const s = obj(v);
  if (!s || s.versie !== 1) return undefined;
  const uit: WpSignalenIn = { versie: 1 };
  const i = obj(s.instellingen);
  if (i) {
    const [r, d, e, b, a] = [bool(i.registratieOpen), bool(i.debugZichtbaar), bool(i.bestandseditor), aantal(i.beheerders), bool(i.gebruikerAdmin)];
    if (r !== undefined && d !== undefined && e !== undefined && b !== undefined && a !== undefined) {
      uit.instellingen = { registratieOpen: r, standaardRol: slugje(i.standaardRol, 40) ?? 'onbekend', debugZichtbaar: d, bestandseditor: e, beheerders: b, gebruikerAdmin: a };
    }
  }
  const t = obj(s.tweestap);
  if (t && aantal(t.beheerders) !== undefined) {
    const met = aantal(t.beheerdersMet);
    uit.tweestap = {
      plugins: (Array.isArray(t.plugins) ? t.plugins : []).slice(0, 20).map((x) => slugje(x)).filter((x): x is string => !!x),
      beheerders: aantal(t.beheerders)!,
      ...(met !== undefined ? { beheerdersMet: met } : {}),
    };
  }
  const a = obj(s.avg);
  if (a && aantal(a.open) !== undefined && aantal(a.ouderDan30Dagen) !== undefined) {
    const oudste = iso(a.oudste);
    uit.avg = { open: aantal(a.open)!, ouderDan30Dagen: aantal(a.ouderDan30Dagen)!, ...(oudste ? { oudste } : {}) };
  }
  const p = obj(s.privacy);
  if (p && typeof p.ingesteld === 'boolean') {
    const g = bool(p.gepubliceerd);
    const bw = iso(p.bijgewerkt);
    uit.privacy = { ingesteld: p.ingesteld, ...(g !== undefined ? { gepubliceerd: g } : {}), ...(bw ? { bijgewerkt: bw } : {}) };
  }
  const vb = obj(s.vindbaarheid);
  if (vb && typeof vb.zoekmachinesToegestaan === 'boolean') {
    const bezoeken: NonNullable<WpSignalenIn['vindbaarheid']>['botBezoeken'] = {};
    const ruw = obj(vb.botBezoeken) ?? {};
    for (const bot of ['Googlebot', 'Bingbot', 'Applebot'] as const) {
      const d = iso(ruw[bot]);
      if (d) bezoeken[bot] = d;
    }
    uit.vindbaarheid = { zoekmachinesToegestaan: vb.zoekmachinesToegestaan, botBezoeken: bezoeken, paginacache: vb.paginacache === true };
  }
  const bk = obj(s.backup);
  if (bk && Array.isArray(bk.bronnen) && Array.isArray(bk.bestanden)) {
    const nb = (x: unknown) => (typeof x === 'boolean' ? x : null);
    uit.backup = {
      bronnen: bk.bronnen.slice(0, 20).flatMap((x) => {
        const o = obj(x);
        const plugin = slugje(o?.plugin);
        return o && plugin ? [{ plugin, laatste: iso(o.laatste) ?? null, gelukt: nb(o.gelukt), extern: nb(o.extern) }] : [];
      }),
      bestanden: bk.bestanden.slice(0, 20).flatMap((x) => {
        const o = obj(x);
        const plek = slugje(o?.plek, 30);
        const n = aantal(o?.aantal, 1000);
        return o && plek && n !== undefined ? [{ plek, aantal: n, openbaar: nb(o.openbaar) }] : [];
      }),
    };
  }
  return uit;
}

/**
 * Alleen wat we verwachten, met grenzen aan lengte en aantal. Lekken en "voorbeeld" nemen we nooit
 * van de plug-in aan: lekken komen uit onze eigen lekbron.
 */
export function schoonInventaris(body: unknown, site: string): WpInventaris | null {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return null;
  const wp = versie(b.wordpress);
  const php = versie(b.php);
  if (!wp || !php) return null;
  const db = b.database as Record<string, unknown> | undefined;
  const srv = b.server as Record<string, unknown> | undefined;
  const server = srv && typeof srv === 'object'
    ? Object.fromEntries(
        Object.entries({
          webserver: tekst(srv.webserver, 40)?.replace(/[^A-Za-z0-9 ._-]/g, ''),
          webserverVersie: versie(srv.webserverVersie),
          os: tekst(srv.os, 40)?.replace(/[^A-Za-z0-9 ._-]/g, ''),
          osVersie: versie(srv.osVersie),
          openssl: versie(srv.openssl),
          osFamilie: slugje(srv.osFamilie, 20),
          kernel: versie(srv.kernel),
          hosting: typeof srv.hosting === 'string' && Object.hasOwn(WP_BEHEERDE_HOSTING, srv.hosting) ? srv.hosting : undefined,
        }).filter(([, v]) => v),
      )
    : undefined;
  const pg = schoonPersoonsgegevens(b.persoonsgegevens);
  const dbSoort = tekst(db?.soort, 30);
  const dbVersie = versie(db?.versie);
  return {
    versie: 1,
    site,
    wordpress: wp,
    php,
    ...(dbSoort && dbVersie ? { database: { soort: dbSoort, versie: dbVersie } } : {}),
    ...(server && Object.keys(server).length ? { server } : {}),
    ...(typeof b.autoUpdatesKern === 'boolean' ? { autoUpdatesKern: b.autoUpdatesKern } : {}),
    plugins: onderdelen(b.plugins),
    themas: onderdelen(b.themas),
    ...(schoonSignalen(b.signalen) ? { signalen: schoonSignalen(b.signalen)! } : {}),
    ...(pg ? { persoonsgegevens: pg } : {}),
  };
}

/** Stap 3: het dagelijkse overzicht van de plug-in. */
export async function ontvangWpOverzicht(p: Platform, sleutel: unknown, body: unknown, now = new Date()): Promise<{ ok: true; volgende: Date }> {
  if (!looksLikeWpSleutel(sleutel)) throw new PlatformError('niet_ingelogd', 'Deze plug-in is niet (meer) gekoppeld. Koppel hem opnieuw met een code uit Qbicle.');
  return withTransaction(p.pool, async (q) => {
    const r = await one<{ id: string; asset_id: string; laatst_gezien: Date | null; value: string }>(
      q,
      `SELECT k.id, k.asset_id, k.laatst_gezien, a.value FROM wp_koppeling k JOIN asset a ON a.id = k.asset_id
       WHERE k.sleutel_hash = $1 AND k.ingetrokken_op IS NULL FOR UPDATE OF k`,
      [hashToken(sleutel)],
    );
    if (!r) throw new PlatformError('niet_ingelogd', 'Deze plug-in is niet (meer) gekoppeld. Koppel hem opnieuw met een code uit Qbicle.');
    if (r.laatst_gezien && now.getTime() - r.laatst_gezien.getTime() < MIN_TUSSENTIJD_MS) {
      throw new PlatformError('te_veel_verzoeken', 'Het overzicht is net al ontvangen. De plug-in stuurt één keer per dag.');
    }
    const inv = schoonInventaris(body, r.value);
    if (!inv) throw new PlatformError('ongeldige_invoer', 'Het overzicht mist de WordPress- of PHP-versie.');
    await q.query(
      `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty)
       VALUES ($1, 'wp.inventaris', $2, $3, 'vastgesteld')
       ON CONFLICT (asset_id, key) DO UPDATE SET value = EXCLUDED.value, observed_at = EXCLUDED.observed_at, certainty = EXCLUDED.certainty`,
      [r.asset_id, JSON.stringify(inv), now],
    );
    await q.query('UPDATE wp_koppeling SET laatst_gezien = $2 WHERE id = $1', [r.id, now]);
    return { ok: true as const, volgende: new Date(now.getTime() + DAG) };
  });
}
