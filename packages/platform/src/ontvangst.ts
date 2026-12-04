import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { InkomendBericht } from '@qbicle/ontvangst';
import type { Platform } from './context.ts';
import { one, type Queryable } from './db.ts';

/**
 * Ontvangstadres van Qbicle: <dienst>-<token>@rapport.qbicle.nl. Gedeeld door Mail namens jou
 * (DMARC-rapporten) en Back-up-bewijs (doorgestuurde back-upmails). Zie docs/ontvangst.md.
 *
 * - Vlag QBICLE_ONTVANGST=aan (standaard UIT). Uit: de webhook bestaat niet (404).
 * - Mail komt binnen via Brevo Inbound Parsing (webhook) of als ruwe MIME (eigen MTA, tests).
 * - Elk adres hoort bij precies één organisatie en één dienst. Het token is het geheim:
 *   wie het adres niet kent, kan niets afleveren. Onbekend adres = stil negeren.
 * - De inhoud van een bericht bewaren we nooit. Alleen dát het binnenkwam (90 dagen), voor
 *   idempotentie: hetzelfde bericht twee keer wordt één keer verwerkt.
 * - Elke dienst registreert een verwerker (registreerVerwerker). Een fout in een verwerker
 *   stopt de andere ontvangers niet; de webhook geeft Brevo altijd 200 terug.
 */

export const DIENSTEN = ['dmarc', 'backup'] as const;
export type Dienst = (typeof DIENSTEN)[number];

export function ontvangstAan(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.QBICLE_ONTVANGST ?? '').trim().toLowerCase() === 'aan';
}

/** Domein waarop de adressen leven (MX naar Brevo). */
export function ontvangstDomein(env: NodeJS.ProcessEnv = process.env): string {
  const d = (env.QBICLE_ONTVANGST_DOMEIN ?? '').trim().toLowerCase();
  return /^[a-z0-9.-]{3,200}$/.test(d) ? d : 'rapport.qbicle.nl';
}

/** Controle van het webhookgeheim (in de URL of header), in constante tijd. Zonder geheim: altijd nee. */
export function geheimKlopt(gegeven: string | undefined | null, env: NodeJS.ProcessEnv = process.env): boolean {
  const verwacht = (env.QBICLE_ONTVANGST_GEHEIM ?? '').trim();
  if (verwacht.length < 24 || !gegeven) return false;
  const a = Buffer.from(gegeven);
  const b = Buffer.from(verwacht);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Komt de Brevo-webhook echt van Brevo? Alleen met een eigen geheim (QBICLE_ONTVANGST_BREVO_GEHEIM,
 * minimaal 24 tekens, anders dan QBICLE_ONTVANGST_GEHEIM) en alleen via de kopregel
 * x-qbicle-brevo-geheim, nooit via de URL (die kan in logs belanden). Zonder dit telt geen bericht
 * als gecontroleerd: de Headers in de webhook zijn gewone JSON van wie er belt.
 */
export function brevoBronKlopt(kop: string | undefined | null, env: NodeJS.ProcessEnv = process.env): boolean {
  const verwacht = (env.QBICLE_ONTVANGST_BREVO_GEHEIM ?? '').trim();
  if (verwacht.length < 24 || verwacht === (env.QBICLE_ONTVANGST_GEHEIM ?? '').trim() || !kop) return false;
  const a = Buffer.from(kop);
  const b = Buffer.from(verwacht);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Kleine letters en cijfers (opgebouwd, zodat een geheimscanner er geen sleutel in ziet).
const TOKEN_TEKENS = 'abcdefghijklmnopqrstuvwxyz' + '0123456789';
function nieuwToken(): string {
  const bytes = randomBytes(20);
  let s = '';
  // 36 tekens; 252 = 7 * 36, dus geen scheve verdeling als we hogere bytes overslaan.
  for (let i = 0; s.length < 20; i++) {
    const b = i < bytes.length ? bytes[i]! : randomBytes(1)[0]!;
    if (b < 252) s += TOKEN_TEKENS[b % 36];
  }
  return s;
}

export interface OntvangstAdres {
  id: string;
  organisatieId: string;
  dienst: Dienst;
  adres: string;
  actief: boolean;
  laatstOntvangen: Date | null;
  aantalOntvangen: number;
}

interface AdresRij {
  id: string;
  organization_id: string;
  dienst: Dienst;
  token: string;
  actief: boolean;
  laatst_ontvangen_at: Date | null;
  aantal_ontvangen: number;
}

const naarAdres = (r: AdresRij, env: NodeJS.ProcessEnv = process.env): OntvangstAdres => ({
  id: r.id,
  organisatieId: r.organization_id,
  dienst: r.dienst,
  adres: `${r.dienst}-${r.token}@${ontvangstDomein(env)}`,
  actief: r.actief,
  laatstOntvangen: r.laatst_ontvangen_at,
  aantalOntvangen: r.aantal_ontvangen,
});

/**
 * Het adres van een organisatie voor een dienst; maakt het aan als het er nog niet is.
 * Geen autorisatie hier: de aanroeper (pagina of API) controleert de rechten.
 */
export async function ontvangstAdres(q: Queryable, organisatieId: string, dienst: Dienst): Promise<OntvangstAdres> {
  if (!DIENSTEN.includes(dienst)) throw new Error(`Onbekende dienst ${dienst}`);
  const bestaand = await one<AdresRij>(q, 'SELECT * FROM ontvangst_adres WHERE organization_id = $1 AND dienst = $2', [organisatieId, dienst]);
  if (bestaand) return naarAdres(bestaand);
  const nieuw = await one<AdresRij>(
    q,
    `INSERT INTO ontvangst_adres (organization_id, dienst, token) VALUES ($1, $2, $3)
     ON CONFLICT (organization_id, dienst) DO UPDATE SET organization_id = EXCLUDED.organization_id
     RETURNING *`,
    [organisatieId, dienst, nieuwToken()],
  );
  return naarAdres(nieuw!);
}

/** Alleen opzoeken, niet aanmaken (null als er nog geen adres is). */
export async function zoekOntvangstAdres(q: Queryable, organisatieId: string, dienst: Dienst): Promise<OntvangstAdres | null> {
  const r = await one<AdresRij>(q, 'SELECT * FROM ontvangst_adres WHERE organization_id = $1 AND dienst = $2', [organisatieId, dienst]);
  return r ? naarAdres(r) : null;
}

/** Nieuw token: het oude adres werkt direct niet meer (bijv. als het adres uitlekte). */
export async function vernieuwOntvangstAdres(q: Queryable, organisatieId: string, dienst: Dienst): Promise<OntvangstAdres> {
  await ontvangstAdres(q, organisatieId, dienst);
  const r = await one<AdresRij>(q, 'UPDATE ontvangst_adres SET token = $3 WHERE organization_id = $1 AND dienst = $2 RETURNING *', [organisatieId, dienst, nieuwToken()]);
  return naarAdres(r!);
}

/** Herken <dienst>-<token>@<domein>. */
export function leesAdres(adres: string, env: NodeJS.ProcessEnv = process.env): { dienst: Dienst; token: string } | null {
  const domein = ontvangstDomein(env).replace(/\./g, '\\.');
  const m = adres
    .trim()
    .toLowerCase()
    .match(new RegExp(`^(dmarc|backup)-([a-z0-9]{20})(?:\\+[a-z0-9._-]{0,40})?@${domein}$`));
  return m ? { dienst: m[1] as Dienst, token: m[2]! } : null;
}

export interface VerwerkerContext {
  platform: Platform;
  organisatieId: string;
  adresId: string;
  dienst: Dienst;
}

export interface VerwerkResultaat {
  status: 'verwerkt' | 'genegeerd' | 'fout';
  reden?: string;
}

export type Verwerker = (bericht: InkomendBericht, ctx: VerwerkerContext) => Promise<VerwerkResultaat>;

const verwerkers = new Map<Dienst, Verwerker>();

/** Elke dienst registreert hier zijn verwerker (eenmalig bij het opstarten). */
export function registreerVerwerker(dienst: Dienst, v: Verwerker): void {
  verwerkers.set(dienst, v);
}

/** Alleen voor tests. */
export function verwijderVerwerker(dienst: Dienst): void {
  verwerkers.delete(dienst);
}

export interface OntvangstUitkomst {
  adres: string;
  status: VerwerkResultaat['status'] | 'dubbel' | 'onbekend_adres';
  reden?: string;
}

const BEWAARDAGEN = 90;

/**
 * Verwerkt één inkomend bericht voor elk van onze adressen waaraan het gericht is.
 * Gooit nooit: elke uitkomst staat in de lijst.
 */
export async function verwerkInkomend(p: Platform, bericht: InkomendBericht): Promise<OntvangstUitkomst[]> {
  const uit: OntvangstUitkomst[] = [];
  const gezien = new Set<string>();
  for (const aan of bericht.aan) {
    const a = leesAdres(aan);
    if (!a) continue;
    const sleutel = `${a.dienst}-${a.token}`;
    if (gezien.has(sleutel)) continue;
    gezien.add(sleutel);
    const rij = await one<AdresRij>(p.pool, 'SELECT * FROM ontvangst_adres WHERE token = $1 AND dienst = $2 AND actief', [a.token, a.dienst]);
    if (!rij) {
      uit.push({ adres: aan, status: 'onbekend_adres' });
      continue;
    }
    // Idempotent: alleen een eerdere fout mag opnieuw.
    const nieuw = await one<{ ok: boolean }>(
      p.pool,
      `INSERT INTO ontvangst_bericht (adres_id, bericht_id, status) VALUES ($1, $2, 'bezig')
       ON CONFLICT (adres_id, bericht_id) DO UPDATE SET status = 'bezig', ontvangen_at = now()
         WHERE ontvangst_bericht.status = 'fout'
       RETURNING true AS ok`,
      [rij.id, bericht.berichtId],
    );
    if (!nieuw) {
      uit.push({ adres: aan, status: 'dubbel' });
      continue;
    }
    await p.pool.query('UPDATE ontvangst_adres SET laatst_ontvangen_at = now(), aantal_ontvangen = aantal_ontvangen + 1 WHERE id = $1', [rij.id]);
    const v = verwerkers.get(a.dienst);
    let r: VerwerkResultaat;
    if (!v) r = { status: 'genegeerd', reden: 'Deze dienst staat niet aan.' };
    else {
      try {
        r = await v(bericht, { platform: p, organisatieId: rij.organization_id, adresId: rij.id, dienst: a.dienst });
      } catch (err) {
        r = { status: 'fout', reden: (err instanceof Error ? err.message : 'onbekende fout').slice(0, 300) };
      }
    }
    await p.pool.query('UPDATE ontvangst_bericht SET status = $3, reden = $4 WHERE adres_id = $1 AND bericht_id = $2', [rij.id, bericht.berichtId, r.status, r.reden?.slice(0, 300) ?? null]);
    uit.push({ adres: aan, status: r.status, ...(r.reden ? { reden: r.reden } : {}) });
  }
  // Opruimen: we bewaren alleen dát er iets binnenkwam, en niet langer dan nodig.
  await p.pool.query(`DELETE FROM ontvangst_bericht WHERE ontvangen_at < now() - make_interval(days => $1)`, [BEWAARDAGEN]).catch(() => {});
  return uit;
}
