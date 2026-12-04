import { Resolver } from 'node:dns/promises';
import {
  afzenderStatus,
  BEKENDE_AFZENDERS,
  DREMPEL_GESLAAGD,
  bekendeRapporteur,
  geslaagd,
  herkenAfzender,
  isForensisch,
  leesRapport,
  maakPlan,
  RapportFout,
  SOORT_LABEL,
  WACHTDAGEN,
  type AfzenderSoort,
  type AfzenderStand,
  type AfzenderStatus,
  type DmarcRapport,
  type Oordeel,
  type Plan,
} from '@qbicle/dmarc';
import { normaliseerSelector } from '@qbicle/scanner';
import { leesAuthenticatie, OntvangstFout, pakUit, type InkomendBericht } from '@qbicle/ontvangst';
import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { many, one, withTransaction } from './db.ts';
import { PlatformError } from './errors.ts';
import { ontvangstAan, ontvangstAdres, registreerVerwerker, type VerwerkerContext, type VerwerkResultaat } from './ontvangst.ts';
import { authorize } from './organizations.ts';
import { bewaarDkimSelectors, dkimNamenVan, type DkimNaam } from './dkimselector.ts';
import { dmarcKaart, MIN_RAPPORTEURS, type DmarcKaart } from './dmarckaart.ts';
import { rapportControle } from './rapportcontrole-slot.ts';

/**
 * Mail namens jou (DMARC). Zie docs/mail-namens-jou.md.
 *
 * - Vlag QBICLE_DMARC=aan (standaard UIT), samen met QBICLE_ONTVANGST=aan voor het adres.
 * - Alleen geaggregeerde rapporten (rua): IP-adressen van verzendende servers en aantallen.
 *   Forensische rapporten (ruf) bevatten mailinhoud en persoonsgegevens: direct weggooien.
 * - Afzenders herkennen via DKIM-domein, envelopdomein en reverse DNS. Alleen DNS, geen probes.
 * - Een rapport telt alleen voor een domein van deze organisatie (of een subdomein daarvan).
 * - Melding bij een nieuwe afzender die niet goed door DMARC komt, één keer per afzender, pas na
 *   de inleerperiode (anders is bij de start elke afzender "nieuw").
 */

export function dmarcAan(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.QBICLE_DMARC ?? '').trim().toLowerCase() === 'aan';
}

/** Na zoveel dagen sinds het eerste ontvangen rapport melden we nieuwe afzenders (daarvoor is alles nieuw). */
export const INLEERDAGEN = 7;
/** Rapportregels bewaren we zo lang; daarna tellen ze niet meer mee. */
export const DMARC_BEWAARDAGEN = 400;
const MAX_PTR = 200;

let systeemResolver: Resolver | null = null;
async function systeemPtr(ip: string): Promise<string[]> {
  systeemResolver ??= new Resolver({ timeout: 3000, tries: 1 });
  try {
    return await systeemResolver.reverse(ip);
  } catch {
    return [];
  }
}

async function ptrVoor(p: Platform, ips: string[]): Promise<Map<string, string | null>> {
  const uit = new Map<string, string | null>();
  const lijst = [...new Set(ips)].slice(0, MAX_PTR);
  const zoek = p.ptr ?? systeemPtr;
  for (let i = 0; i < lijst.length; i += 10) {
    await Promise.all(
      lijst.slice(i, i + 10).map(async (ip) => {
        const namen = await zoek(ip).catch(() => [] as string[]);
        const naam = namen[0]?.toLowerCase().replace(/\.$/, '') ?? null;
        uit.set(ip, naam && /^[a-z0-9._-]{1,253}$/.test(naam) ? naam : null);
      }),
    );
  }
  return uit;
}

/** Haal de rapporten (XML) uit de bijlagen: gzip, zip of los. */
async function rapportenUit(bericht: InkomendBericht): Promise<{ rapporten: DmarcRapport[]; fouten: string[] }> {
  const rapporten: DmarcRapport[] = [];
  const fouten: string[] = [];
  for (const b of bericht.bijlagen) {
    try {
      const inhoud = b.inhoud ?? (b.ophalen ? await b.ophalen() : null);
      if (!inhoud) continue;
      for (const f of pakUit(b.naam, inhoud)) {
        const tekst = f.inhoud.toString('utf8').replace(/^﻿/, '');
        if (!/^\s*</.test(tekst)) continue;
        rapporten.push(leesRapport(tekst));
      }
    } catch (err) {
      fouten.push(err instanceof RapportFout || err instanceof OntvangstFout ? err.message : 'bijlage onleesbaar');
    }
  }
  return { rapporten, fouten };
}

interface DomeinRij {
  id: string;
  name: string;
}

async function domeinVoor(p: Platform, organisatieId: string, domein: string): Promise<DomeinRij | undefined> {
  return one<DomeinRij>(
    p.pool,
    `SELECT id, name FROM domain WHERE organization_id = $1 AND ($2 = name OR $2 LIKE '%.' || name)
      ORDER BY length(name) DESC LIMIT 1`,
    [organisatieId, domein],
  );
}

export interface OpslagUitkomst {
  nieuw: boolean;
  domein: string;
  rijen: number;
  nieuweAfzenders: { sleutel: string; naam: string; aantal: number }[];
}

/** Langer dan dit beslaat een echt rapport niet (meestal 1 dag, soms een week). */
export const MAX_RAPPORTDAGEN = 10;

/** Sla één rapport op (idempotent op rapporteur + rapport-id). */
export async function slaRapportOp(p: Platform, organisatieId: string, r: DmarcRapport, gecontroleerdDoor: string | null = null): Promise<OpslagUitkomst | null> {
  const d = await domeinVoor(p, organisatieId, r.domein);
  if (!d) return null;
  // Periode in de toekomst, omgekeerd of onwaarschijnlijk lang: nagemaakt of kapot, niet opslaan
  // (zou anders nooit opgeruimd worden en voor altijd meetellen).
  const DAG_MS = 86_400_000;
  if (r.eind.getTime() > Date.now() + DAG_MS || r.begin.getTime() > r.eind.getTime() || r.eind.getTime() - r.begin.getTime() > MAX_RAPPORTDAGEN * DAG_MS) {
    return { nieuw: false, domein: d.name, rijen: 0, nieuweAfzenders: [] };
  }
  const ptr = await ptrVoor(
    p,
    r.rijen.map((x) => x.ip),
  );
  return withTransaction(p.pool, async (q) => {
    // Eén verwerking tegelijk per rapporteur en rapport-id (anders kan een gelijktijdig nagemaakt
    // rapport tussen de DELETE en de INSERT hieronder het echte verdringen).
    await q.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`dmarc:${organisatieId}:${r.rapporteur.toLowerCase()}:${r.rapportId}`]);
    // Een nagemaakt rapport mag een echt (gecontroleerd) rapport met dezelfde rapporteur en hetzelfde
    // id niet blokkeren: het ongecontroleerde maakt dan plaats (de rijen gaan mee via cascade).
    if (gecontroleerdDoor) {
      await q.query(`DELETE FROM dmarc_rapport WHERE organization_id = $1 AND rapporteur = $2 AND rapport_id = $3 AND gecontroleerd_door IS NULL`, [
        organisatieId,
        r.rapporteur.toLowerCase(),
        r.rapportId,
      ]);
    }
    const rapport = await one<{ id: string }>(
      q,
      `INSERT INTO dmarc_rapport (organization_id, domain_id, rapporteur, rapport_id, begin_at, eind_at, beleid_p, beleid_sp, beleid_pct, gecontroleerd_door)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (organization_id, rapporteur, rapport_id) DO NOTHING RETURNING id`,
      [organisatieId, d.id, r.rapporteur.toLowerCase(), r.rapportId, r.begin, r.eind, r.beleid.p, r.beleid.sp, r.beleid.pct, gecontroleerdDoor],
    );
    if (!rapport) return { nieuw: false, domein: d.name, rijen: 0, nieuweAfzenders: [] };
    const perAfzender = new Map<string, { naam: string; soort: AfzenderSoort; bekend: boolean; aantal: number; mis: number }>();
    for (const rij of r.rijen) {
      const h = herkenAfzender({ ip: rij.ip, ptr: ptr.get(rij.ip) ?? null, dkimDomeinen: rij.dkimHandtekeningen.map((x) => x.domein), envelopDomein: rij.envelopVan ?? rij.spfDomein }, d.name);
      const ok = geslaagd(rij);
      await q.query(
        `INSERT INTO dmarc_rij (rapport_id, organization_id, domain_id, bron_ip, ptr, afzender, aantal, geslaagd, dkim, spf, behandeling, van_domein, dkim_domeinen, envelop_domein, eind_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [rapport.id, organisatieId, d.id, rij.ip, ptr.get(rij.ip) ?? null, h.sleutel, rij.aantal, ok, rij.dkim, rij.spf, rij.behandeling, rij.vanDomein, rij.dkimHandtekeningen.map((x) => x.domein), rij.envelopVan, r.eind],
      );
      const a = perAfzender.get(h.sleutel) ?? { naam: h.naam, soort: h.soort, bekend: h.soort !== 'onbekend', aantal: 0, mis: 0 };
      a.aantal += rij.aantal;
      if (!ok) a.mis += rij.aantal;
      perAfzender.set(h.sleutel, a);
    }
    // DKIM-namen die we in de rapporten zien (geslaagde handtekening op precies dit domein):
    // daarmee vindt de scanner de sleutel ook als de naam niet in onze vaste lijst staat.
    const selectors = new Set(
      r.rijen.flatMap((rij) => rij.dkimHandtekeningen.filter((x) => x.uitslag === 'pass' && x.domein === d.name && x.selector).map((x) => normaliseerSelector(x.selector!))),
    );
    selectors.delete(null);
    if (selectors.size) await bewaarDkimSelectors(q, organisatieId, d.id, [...selectors] as string[], 'rapport', r.eind);
    const nieuweAfzenders: OpslagUitkomst['nieuweAfzenders'] = [];
    for (const [sleutel, a] of perAfzender) {
      const n = await one<{ nieuw: boolean }>(
        q,
        // "Nieuw" = voor het eerst in een gecontroleerd rapport (eerst_gecontroleerd_at net gezet). Een
        // nagemaakt rapport maakt hooguit de rij aan, maar kan de melding bij een echt rapport niet
        // onderdrukken, en overschrijft geen naam die uit een gecontroleerd rapport kwam.
        `INSERT INTO dmarc_afzender (domain_id, organization_id, sleutel, naam, soort, bekend, eerst_gezien, laatst_gezien, eerst_gecontroleerd_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7, CASE WHEN $8::boolean THEN now() END)
         ON CONFLICT (domain_id, sleutel) DO UPDATE SET laatst_gezien = GREATEST(dmarc_afzender.laatst_gezien, EXCLUDED.laatst_gezien),
           eerst_gezien = LEAST(dmarc_afzender.eerst_gezien, EXCLUDED.eerst_gezien),
           naam = CASE WHEN $8::boolean OR dmarc_afzender.eerst_gecontroleerd_at IS NULL THEN EXCLUDED.naam ELSE dmarc_afzender.naam END,
           eerst_gecontroleerd_at = COALESCE(dmarc_afzender.eerst_gecontroleerd_at, EXCLUDED.eerst_gecontroleerd_at)
         RETURNING ($8::boolean AND eerst_gecontroleerd_at = now()) AS nieuw`,
        [d.id, organisatieId, sleutel, a.naam.slice(0, 300), a.soort, a.bekend, r.eind, gecontroleerdDoor !== null],
      );
      if (n?.nieuw && a.mis > 0) nieuweAfzenders.push({ sleutel, naam: a.naam, aantal: a.mis });
    }
    return { nieuw: true, domein: d.name, rijen: r.rijen.length, nieuweAfzenders };
  });
}

/** Mail naar eigenaren en beheerders: een nieuwe afzender stuurt mail namens jullie die niet door de controle komt. */
async function meldNieuweAfzenders(p: Platform, organisatieId: string, domein: string, afzenders: OpslagUitkomst['nieuweAfzenders']): Promise<void> {
  if (!afzenders.length) return;
  const d = await one<{ id: string; sinds: Date | null }>(
    p.pool,
    `SELECT d.id, (SELECT min(ontvangen_at) FROM dmarc_rapport r WHERE r.domain_id = d.id) AS sinds FROM domain d WHERE d.organization_id = $1 AND d.name = $2`,
    [organisatieId, domein],
  );
  if (!d?.sinds || Date.now() - d.sinds.getTime() < INLEERDAGEN * 86_400_000) return;
  // Eén keer per afzender, ook als twee rapporten tegelijk binnenkomen.
  const teMelden = await many<{ sleutel: string; naam: string }>(
    p.pool,
    `UPDATE dmarc_afzender SET gemeld_at = now() WHERE domain_id = $1 AND sleutel = ANY($2::text[]) AND gemeld_at IS NULL AND oordeel IS NULL RETURNING sleutel, naam`,
    [d.id, afzenders.map((a) => a.sleutel)],
  );
  if (!teMelden.length) return;
  const to = await many<{ email: string }>(
    p.pool,
    `SELECT u.email FROM membership m JOIN app_user u ON u.id = m.user_id
      WHERE m.organization_id = $1 AND m.role IN ('eigenaar', 'beheerder') AND u.meldingen_mail ORDER BY u.email LIMIT 10`,
    [organisatieId],
  );
  const link = `${p.config.appOrigin}/o/${organisatieId}/mail-namens-jou`;
  const namen = teMelden.map((a) => `- ${a.naam}`).join('\n');
  const een = teMelden.length === 1;
  for (const { email } of to) {
    try {
      await p.mailer.send({
        to: email,
        subject: een ? `Nieuwe afzender verstuurt mail namens ${domein}` : `${teMelden.length} nieuwe afzenders versturen mail namens ${domein}`,
        text:
          `${een ? 'Een afzender die we nog niet kenden, verstuurde' : 'Afzenders die we nog niet kenden, verstuurden'} mail namens ${domein} die niet goed door de controle kwam:\n\n${namen}\n\n` +
          `Is dit van jullie (een nieuwe nieuwsbrief, boekhoudpakket of webwinkel)? Geef het aan, dan helpen we het goed in te stellen. Is het niet van jullie, dan doet iemand zich voor als jullie.\n\n` +
          `Bekijk het en geef antwoord:\n${link}`,
        tag: 'qbicle-dmarc',
      });
    } catch {
      // Een mislukte melding stopt de verwerking niet; de afzender staat ook op de pagina.
    }
  }
}

/** De verwerker voor het ontvangstadres (dienst 'dmarc'). */
export async function verwerkDmarcBericht(bericht: InkomendBericht, ctx: VerwerkerContext): Promise<VerwerkResultaat> {
  if (!dmarcAan()) return { status: 'genegeerd', reden: 'Mail namens jou staat uit (QBICLE_DMARC).' };
  if (isForensisch(bericht)) return { status: 'genegeerd', reden: 'Forensisch rapport: niet gelezen en niet bewaard.' };
  const { rapporten, fouten } = await rapportenUit(bericht);
  if (!rapporten.length) return fouten.length ? { status: 'fout', reden: fouten[0]! } : { status: 'genegeerd', reden: 'Geen DMARC-rapport gevonden.' };
  let opgeslagen = 0;
  let vreemd = 0;
  const gecontroleerdDoor = rapportGecontroleerdDoor(bericht);
  for (const r of rapporten) {
    const u = await slaRapportOp(ctx.platform, ctx.organisatieId, r, gecontroleerdDoor);
    if (!u) {
      vreemd++;
      continue;
    }
    if (u.nieuw) opgeslagen++;
    // Alleen een gecontroleerd rapport mag eigenaren mailen; een nagemaakt rapport staat alleen op de pagina.
    if (gecontroleerdDoor) await meldNieuweAfzenders(ctx.platform, ctx.organisatieId, u.domein, u.nieuweAfzenders);
  }
  await ctx.platform.pool.query(`DELETE FROM dmarc_rapport WHERE organization_id = $1 AND eind_at < now() - make_interval(days => $2)`, [ctx.organisatieId, DMARC_BEWAARDAGEN]);
  if (!opgeslagen && vreemd) return { status: 'genegeerd', reden: 'Rapport over een domein dat niet bij deze organisatie hoort.' };
  return { status: 'verwerkt', reden: `${opgeslagen} rapport(en) opgeslagen${fouten.length ? `, ${fouten.length} bijlage(n) onleesbaar` : ''}.` };
}

/** Registreer de verwerker; aanroepen bij het opstarten van de api. */
export function registreerDmarc(env: NodeJS.ProcessEnv = process.env): void {
  registreerVerwerker('dmarc', verwerkDmarcBericht);
  // Zolang de rapportcontrole dicht is, gaat er geen mail over nieuwe afzenders uit (alleen bij
  // gecontroleerde rapporten). Wie QBICLE_DMARC aanzet, ziet dat in het opstartlog.
  if (dmarcAan(env) && !rapportControle.liveGetest) {
    console.warn('QBICLE_DMARC staat aan, maar de rapportcontrole is nog dicht: er gaat geen mail over nieuwe afzenders uit (docs/mail-namens-jou.md, punt 4).');
  }
}

// ---------------------------------------------------------------------------------------------
// Overzicht voor de klant

export interface AfzenderRegel extends AfzenderStand {
  status: AfzenderStatus;
  soortLabel: string;
  /** Wat de ontvangers deden met de mail die niet door de controle kwam. */
  geweigerd: number;
  inSpam: number;
  ips: string[];
}

export interface DomeinDmarc {
  domainId: string;
  domein: string;
  bevestigd: boolean;
  plan: Plan;
  afzenders: AfzenderRegel[];
  /** Afgelopen 7 dagen: onbekende afzenders met mail die niet door de controle kwam. */
  onbekendDezeWeek: number;
  berichten: number;
  rapporten: number;
  rapporteurs: string[];
  /** Zoveel verschillende partijen stuurden rapporten (voor "kan veilig" minstens twee). */
  aantalRapporteurs: number;
  /**
   * Alleen bij de kaart: een eigen of onbekende afzender haalt de drempel niet als we álle rapporten
   * meetellen (ook niet-gecontroleerde). Dan geen "kan veilig" en geen "wij kijken mee": zulke
   * rapporten kunnen een stap tegenhouden, nooit aanzetten.
   */
  probleemOngecontroleerd: boolean;
  /** Wanneer ons ontvangstadres is aangemaakt (null = er is er geen). */
  adresSinds: Date | null;
  laatsteRapport: Date | null;
  /**
   * Handtekening (DKIM): uitkomst van de laatste controle en de extra namen die we kennen
   * (uit de rapporten of door jullie opgegeven). 'onbekend' = we vonden geen sleutel.
   */
  dkim: { stand: 'gevonden' | 'onbekend' | 'niet_gecontroleerd'; namen: DkimNaam[] };
}

export interface MailNamensJou {
  adres: string | null;
  laatstOntvangen: Date | null;
  domeinen: DomeinDmarc[];
  /** Het ene getal: onbekende afzenders deze week, over alle bevestigde domeinen. */
  onbekendDezeWeek: number;
  meetdagen: number;
}

/** Wanneer het ontvangstadres van de organisatie van domein $1 is aangemaakt (SQL-deel). */
const ADRES_SINDS = `(SELECT oa.aangemaakt_at FROM ontvangst_adres oa JOIN domain dd ON dd.organization_id = oa.organization_id WHERE dd.id = $1 AND oa.dienst = 'dmarc')`;
/** Rapporten over een periode in de toekomst zijn nagemaakt of kapot: die tellen nergens mee. */
const GELDIG = `r.begin_at <= now() AND r.eind_at <= now() + interval '1 day'`;
/**
 * Een begindatum, maar nooit vóór ons adres bestond en nooit meer dan 2 dagen vóór we het eerste
 * rapport echt ontvingen (de begindatum kiest de afzender zelf, het ontvangstmoment niet). Geen rapporten = NULL (niet de aanmaakdatum:
 * dan zouden we "al weken meegekeken" zeggen zonder iets gemeten te hebben).
 */
const begrensd = (minimum: string) =>
  `CASE WHEN ${minimum} IS NULL THEN NULL ELSE greatest(${minimum}, min(r.ontvangen_at) - interval '2 days', ${ADRES_SINDS}) END`;

/**
 * De DMARC-kaart van één domein voor dashboard en assetpagina (zie dmarckaart.ts). De DNS wordt
 * live gelezen, dus: kort bewaard, en na `timeoutMs` geven we op (null = de gewone tekst; niet
 * gecontroleerd is nooit "in orde"). Een antwoord op "is dit van jullie?" wist de bewaarde kaart.
 */
const kaartCache = new Map<string, { at: number; kaart: DmarcKaart | null }>();
const KAART_CACHE_MS = 60_000;
const lopend = new Map<string, { gen: string; bezig: Promise<DmarcKaart | null> }>();
const MAX_LOPEND = 4;
/** Eén organisatie (met trage nameservers) houdt nooit alle plekken bezet. */
const MAX_LOPEND_PER_ORG = 1;
/** Verhoogd bij elk antwoord van de klant: een opvraging die al liep, schrijft dan niets meer terug. */
const generatie = new Map<string, number>();
let generatieAlles = 0;
const generatieVan = (domainId: string) => `${generatieAlles}.${generatie.get(domainId) ?? 0}`;
/**
 * Per proces: bij meerdere processen ziet een ander proces een antwoord pas na hooguit een minuut.
 * Verlopen regels ruimen we op zodra de lijst groot wordt.
 */
function bewaar(sleutel: string, kaart: DmarcKaart | null): void {
  if (kaartCache.size >= 2000) {
    const grens = Date.now() - KAART_CACHE_MS;
    for (const [k, v] of kaartCache) if (v.at < grens) kaartCache.delete(k);
    if (kaartCache.size >= 2000) kaartCache.clear();
  }
  kaartCache.set(sleutel, { at: Date.now(), kaart });
}


/**
 * De authserv-id van onze eigen ontvangende mailserver (Brevo): alleen haar Authentication-Results
 * vertrouwen we. Niet ingesteld = we controleren de afzender van rapportmail niet.
 */
export function rapportControleId(env: NodeJS.ProcessEnv = process.env): string | null {
  if (!rapportControle.liveGetest) return null;
  const id = (env.QBICLE_ONTVANGST_AUTHSERV ?? '').trim().toLowerCase();
  // Met een punt (een hostnaam): een kort, algemeen woord kan ook in kopregels van aanvallers staan.
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(id) && id.length <= 253 ? id : null;
}

/**
 * Van welke bekende ontvanger kwam deze rapportmail aantoonbaar (geldige DKIM volgens onze eigen
 * mailserver)? null = niet bewezen; het rapport staat dan wel op de pagina, maar telt niet voor
 * "kan veilig" of "wij kijken mee".
 */
export function rapportGecontroleerdDoor(bericht: InkomendBericht, env: NodeJS.ProcessEnv = process.env): string | null {
  const id = rapportControleId(env);
  if (!id) return null;
  // Alleen de route die live getest is (Brevo). Een eigen mailserver via /ontvangst/mime krijgt pas
  // vertrouwen na een eigen aanvalstest (die strip of hernoemt meegestuurde Authentication-Results misschien niet).
  if (bericht.route !== 'brevo') return null;
  // Precies één From-kopregel, en die moet hetzelfde adres hebben als `van`. Zonder kopregels of
  // zonder From weten we niet waar DKIM over ging: niet bewezen.
  const froms = bericht.koppen?.get('from');
  if (!froms || froms.length !== 1 || strengAdres(froms[0]!) !== bericht.van) return null;
  const van = bericht.van || null;
  return bekendeRapporteur(leesAuthenticatie(bericht.koppen, id), van);
}

/**
 * Het adres uit een From-kopregel, streng: alleen `adres`, `<adres>`, `Naam <adres>` of
 * `"Naam" <adres>`, zonder een tweede `<`, `@`, komma of commentaar in de naam. Zo telt een adres
 * in een weergavenaam die de gebruiker zelf kiest (bijv. een melding van Google Drive) niet.
 * Anders null.
 */
export function strengAdres(kop: string): string | null {
  const v = kop.replace(/\r?\n[ \t]+/g, ' ').trim();
  if (/[\r\n]/.test(v) || v.length > 400) return null;
  const adres = '([a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,253})';
  const m =
    new RegExp(`^${adres}$`, 'i').exec(v) ??
    new RegExp(`^(?:[^<>"@,;()\\\\]*|"[^"<>@\\\\]*")\\s*<${adres}>$`, 'i').exec(v);
  return m ? m[m.length - 1]!.toLowerCase() : null;
}

/**
 * "Deze stap kan nu veilig" (en "wij kijken mee") alleen met QBICLE_DMARC_VOLGENDE_STAP=aan én
 * een ingestelde afzendercontrole (QBICLE_ONTVANGST_AUTHSERV). Zonder die controle kan iedereen
 * rapporten namaken (securityreview PR 205); dan blijft het uit, wat de vlag ook zegt.
 */
export function dmarcVolgendeStapAan(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!rapportControleId(env)) return false;
  return (env.QBICLE_DMARC_VOLGENDE_STAP ?? '').trim().toLowerCase() === 'aan';
}
export async function dmarcKaartVanDomein(
  p: Pick<Platform, 'pool' | 'dns'>,
  organizationId: string,
  domainId: string,
  onsAdres: string,
  timeoutMs = 2000,
): Promise<DmarcKaart | null> {
  const sleutel = `${organizationId}:${domainId}:${onsAdres}`;
  const hit = kaartCache.get(sleutel);
  if (hit && Date.now() - hit.at < KAART_CACHE_MS) return hit.kaart;
  // Lopende opvraging voor hetzelfde domein: daarop wachten in plaats van een tweede te starten.
  // Zo hoopt werk bij een trage nameserver zich niet op per paginaweergave.
  const loopt = lopend.get(sleutel);
  // Een opvraging van vóór een antwoord van de klant loopt nog: niet erop wachten (oud resultaat) en
  // ook geen tweede starten (anders omzeilt om-en-om antwoorden en verversen de grenzen hieronder).
  if (loopt && loopt.gen !== generatieVan(domainId)) return null;
  let bezig = loopt?.bezig;
  // Over alle organisaties heen hooguit zoveel opvragingen tegelijk: daarboven de gewone tekst.
  if (!bezig && (lopend.size >= MAX_LOPEND || [...lopend.keys()].filter((k) => k.startsWith(`${organizationId}:`)).length >= MAX_LOPEND_PER_ORG)) return null;
  if (!bezig) {
    const gen = generatieVan(domainId);
    const bewaarAls = (kaart: DmarcKaart | null) => {
      if (generatieVan(domainId) === gen) bewaar(sleutel, kaart);
    };
    // Het domein altijd binnen de eigen organisatie opzoeken: deze functie is exporteerbaar.
    bezig = one<{ id: string; name: string; bevestigd: boolean }>(
      p.pool,
      'SELECT id, name::text AS name, verified_at IS NOT NULL AS bevestigd FROM domain WHERE id = $1 AND organization_id = $2',
      [domainId, organizationId],
    )
      // De kaart (ook "vraag" en "instellen", die bovenaan Overzicht kunnen staan) leunt alleen op
      // rapporten die aantoonbaar van een bekende ontvanger komen. Zonder afzendercontrole zijn dat er
      // nul, en blijft alleen "Laat Qbicle meekijken" over (die komt uit onze eigen DNS-meting).
      .then((d) => (d ? domeinDmarc(p, d, onsAdres, true) : null))
      .then((uit) => {
        if (!uit) return null;
        let kaart = dmarcKaart({ ...uit, volgendeStapAan: dmarcVolgendeStapAan() });
        // Niet-gecontroleerde rapporten zien een probleem: nooit "kan veilig" of "alles goed".
        if (kaart && uit.probleemOngecontroleerd && (kaart.soort === 'kan' || kaart.soort === 'wacht')) kaart = null;
        // "Ter info" (lager in de lijst) pas als we de rapporten vertrouwen: zolang de afzender van
        // rapportmail niet gecontroleerd wordt, houdt de actie haar niveau (alleen de tekst verandert).
        if (kaart && !dmarcVolgendeStapAan()) kaart.info = false;
        // Ook "niet gecontroleerd" bewaren we (kort): anders vraagt elke weergave de DNS opnieuw.
        bewaarAls(kaart);
        return kaart;
      })
      .catch(() => {
        bewaarAls(null);
        return null;
      })
      .finally(() => {
        if (lopend.get(sleutel)?.bezig === bezig) lopend.delete(sleutel);
      });
    lopend.set(sleutel, { gen, bezig });
  }
  let timer: NodeJS.Timeout | undefined;
  const opgegeven = new Promise<null>((klaar) => {
    timer = setTimeout(() => {
      // Te traag: tot de opvraging klaar is, en daarna een minuut, de gewone tekst.
      if (!kaartCache.has(sleutel) || Date.now() - kaartCache.get(sleutel)!.at >= KAART_CACHE_MS) bewaar(sleutel, null);
      klaar(null);
    }, timeoutMs);
  });
  try {
    return await Promise.race([bezig, opgegeven]);
  } finally {
    clearTimeout(timer);
  }
}

async function probleemInAlleRapporten(p: Pick<Platform, 'pool'>, domainId: string): Promise<boolean> {
  const r = await one<{ probleem: boolean }>(
    p.pool,
    `SELECT EXISTS (
        SELECT 1 FROM dmarc_afzender a
          JOIN dmarc_rij x ON x.domain_id = a.domain_id AND x.afzender = a.sleutel
                          AND x.eind_at > now() - make_interval(days => $2) AND x.eind_at <= now() + interval '1 day'
          JOIN dmarc_rapport r ON r.id = x.rapport_id AND ${GELDIG}
                              AND r.begin_at >= coalesce(${ADRES_SINDS}, '-infinity')
         WHERE a.domain_id = $1 AND a.oordeel IS DISTINCT FROM 'niet_van_ons'
         GROUP BY a.sleutel
        HAVING sum(x.aantal) > 0 AND (coalesce(sum(x.aantal) FILTER (WHERE x.geslaagd), 0))::float / sum(x.aantal) < $3
      ) AS probleem`,
    [domainId, WACHTDAGEN, DREMPEL_GESLAAGD],
  );
  return r?.probleem ?? false;
}

/** Voor tests en na een antwoord van de klant. */
export function vergeetDmarcKaart(domainId?: string): void {
  if (!domainId) {
    kaartCache.clear();
    generatieAlles++;
    return;
  }
  generatie.set(domainId, (generatie.get(domainId) ?? 0) + 1);
  for (const k of kaartCache.keys()) if (k.split(':')[1] === domainId) kaartCache.delete(k);
}

async function dmarcRecords(p: Pick<Platform, 'dns'>, domein: string): Promise<{ status: 'ok'; records: string[] } | { status: 'mislukt' }> {
  try {
    return { status: 'ok', records: await p.dns.resolveTxt(`_dmarc.${domein}`, domein) };
  } catch {
    return { status: 'mislukt' };
  }
}

export async function getMailNamensJou(p: Platform, userId: string, organisatieId: string): Promise<MailNamensJou> {
  await authorize(p.pool, userId, organisatieId, 'bevindingen:lezen');
  const adres = ontvangstAan() ? await ontvangstAdres(p.pool, organisatieId, 'dmarc') : null;
  const domeinen = await many<{ id: string; name: string; bevestigd: boolean }>(p.pool, 'SELECT id, name, verified_at IS NOT NULL AS bevestigd FROM domain WHERE organization_id = $1 ORDER BY verified_at IS NULL, name', [organisatieId]);
  const uit: DomeinDmarc[] = [];
  const stapAan = dmarcVolgendeStapAan();
  for (const d of domeinen) {
    const dd = await domeinDmarc(p, d, adres?.adres ?? null);
    // Een stap op basis van rapporten (stap 1 of 2) alleen met gecontroleerde rapporten, net als de
    // kaart: anders kan een nagemaakt rapport hier een strenger record laten kopiëren.
    if (dd.plan.klaar && dd.plan.stap !== null && dd.plan.stap >= 1) {
      const g = stapAan && adres ? await domeinDmarc(p, d, adres.adres, true) : null;
      if (!g || !g.plan.klaar || g.probleemOngecontroleerd || g.aantalRapporteurs < MIN_RAPPORTEURS) {
        dd.plan = { ...dd.plan, klaar: false, zin: `We kijken mee met de mail van ${d.name}. Of de volgende stap veilig kan, laten we zien zodra we dat met gecontroleerde rapporten kunnen bevestigen.` };
      }
    }
    uit.push(dd);
  }
  return {
    adres: adres?.adres ?? null,
    laatstOntvangen: adres?.laatstOntvangen ?? null,
    domeinen: uit,
    onbekendDezeWeek: uit.filter((d) => d.bevestigd).reduce((s, d) => s + d.onbekendDezeWeek, 0),
    meetdagen: WACHTDAGEN,
  };
}

/**
 * De stand van één domein: DNS nu, de rapporten van de afgelopen weken en het stappenplan.
 * Geen autorisatie hier: de aanroeper controleert de rechten. `onsAdres` null = het
 * ontvangstadres staat uit; dan rekenen we zonder rapporten.
 */
async function domeinDmarc(
  p: Pick<Platform, 'pool' | 'dns'>,
  d: { id: string; name: string; bevestigd: boolean },
  onsAdres: string | null,
  /** Voor de kaart met "kan veilig": alleen rapporten die aantoonbaar van een bekende ontvanger komen. */
  alleenGecontroleerd = false,
): Promise<DomeinDmarc> {
  const geldig = alleenGecontroleerd ? `${GELDIG} AND r.gecontroleerd_door IS NOT NULL` : GELDIG;
  const rapporteur = alleenGecontroleerd ? 'r.gecontroleerd_door' : 'r.rapporteur';
  const [dns, stats, afz, dkimNamen, dkimRun] = await Promise.all([
    dmarcRecords(p, d.name),
    // Rapporten komen van buiten en kunnen nagemaakt zijn: een begindatum vóór ons adres bestond,
    // of in de toekomst, telt niet mee voor hoe lang we al meekijken.
    one<{ eerste: Date | null; laatste: Date | null; rapporten: number; rapporteurs: string[] | null; aantal_rapporteurs: number; adres_sinds: Date | null }>(
      p.pool,
      `SELECT ${begrensd('min(r.begin_at)')} AS eerste,
              max(r.eind_at) AS laatste, count(*)::int AS rapporten,
              (array_agg(DISTINCT r.rapporteur))[1:5] AS rapporteurs,
              count(DISTINCT ${rapporteur})::int AS aantal_rapporteurs,
              ${ADRES_SINDS} AS adres_sinds
         FROM dmarc_rapport r WHERE r.domain_id = $1 AND ${geldig}`,
      [d.id],
    ),
    many<{ sleutel: string; naam: string; soort: AfzenderSoort; bekend: boolean; oordeel: Oordeel | null; eerst_gezien: Date; aantal: number; geslaagd: number; geweigerd: number; in_spam: number; week_mis: number; ips: string[] }>(
      p.pool,
      `SELECT a.sleutel, a.naam, a.soort, a.bekend, a.oordeel, a.eerst_gezien,
              coalesce(sum(r.aantal), 0)::int AS aantal,
              coalesce(sum(r.aantal) FILTER (WHERE r.geslaagd), 0)::int AS geslaagd,
              coalesce(sum(r.aantal) FILTER (WHERE NOT r.geslaagd AND r.behandeling = 'reject'), 0)::int AS geweigerd,
              coalesce(sum(r.aantal) FILTER (WHERE NOT r.geslaagd AND r.behandeling = 'quarantine'), 0)::int AS in_spam,
              coalesce(sum(r.aantal) FILTER (WHERE NOT r.geslaagd AND r.eind_at > now() - interval '7 days'), 0)::int AS week_mis,
              coalesce((array_agg(DISTINCT host(r.bron_ip)))[1:5], '{}') AS ips
         FROM dmarc_afzender a
         LEFT JOIN dmarc_rij r ON r.domain_id = a.domain_id AND r.afzender = a.sleutel AND r.eind_at > now() - make_interval(days => $2) AND r.eind_at <= now() + interval '1 day'${
           alleenGecontroleerd ? ' AND EXISTS (SELECT 1 FROM dmarc_rapport rr WHERE rr.id = r.rapport_id AND rr.gecontroleerd_door IS NOT NULL)' : ''
         }
        WHERE a.domain_id = $1
        GROUP BY a.sleutel, a.naam, a.soort, a.bekend, a.oordeel, a.eerst_gezien
       HAVING coalesce(sum(r.aantal), 0) > 0${alleenGecontroleerd ? '' : ' OR a.oordeel IS NOT NULL'}
        ORDER BY coalesce(sum(r.aantal), 0) DESC LIMIT 100`,
      [d.id, WACHTDAGEN],
    ),
    dkimNamenVan(p.pool, d.id),
    one<{ outcome: string }>(
      p.pool,
      `SELECT c.outcome FROM check_run c JOIN scan s ON s.id = c.scan_id
        WHERE s.domain_id = $1 AND c.check_key = 'mail.dkim' AND s.status = 'klaar'
        ORDER BY s.created_at DESC LIMIT 1`,
      [d.id],
    ),
  ]);
  // Sinds wanneer zien de rapporten het beleid dat nu in DNS staat? (voor de wachttijd tussen stappen)
  const p_nu = dns.status === 'ok' ? (dns.records.map((r) => r.match(/(?:^|;)\s*p\s*=\s*(none|quarantine|reject)/i)?.[1]?.toLowerCase()).find(Boolean) ?? null) : null;
  const sinds = p_nu
    ? await one<{ sinds: Date | null }>(
        p.pool,
        `SELECT ${begrensd('min(r.begin_at)')} AS sinds FROM dmarc_rapport r WHERE r.domain_id = $1 AND r.beleid_p = $2 AND ${geldig}
            AND r.begin_at > coalesce((SELECT max(x.eind_at) FROM dmarc_rapport x WHERE x.domain_id = $1 AND x.beleid_p IS DISTINCT FROM $2 AND x.eind_at <= now() + interval '1 day'${
              alleenGecontroleerd ? ' AND x.gecontroleerd_door IS NOT NULL' : ''
            }), '-infinity')`,
        [d.id, p_nu],
      )
    : undefined;
  const afzenders: AfzenderRegel[] = afz.map((a) => {
    const stand: AfzenderStand = { sleutel: a.sleutel, naam: a.naam, soort: a.soort, bekend: a.bekend, aantal: a.aantal, geslaagd: a.geslaagd, oordeel: a.oordeel, eerstGezien: a.eerst_gezien, instellen: null };
    return { ...stand, instellen: instellenVoor(a.sleutel), status: afzenderStatus(stand), soortLabel: SOORT_LABEL[a.soort] ?? 'onbekend', geweigerd: a.geweigerd, inSpam: a.in_spam, ips: a.ips };
  });
  const plan = onsAdres
    ? maakPlan({ domein: d.name, dns, onsAdres, eersteRapport: stats?.eerste ?? null, beleidSinds: sinds?.sinds ?? null, afzenders })
    : maakPlan({ domein: d.name, dns, onsAdres: 'rapport-adres-staat-uit@invalid', eersteRapport: null, beleidSinds: null, afzenders: [] });
  return {
    domainId: d.id,
    domein: d.name,
    bevestigd: d.bevestigd,
    plan,
    afzenders,
    onbekendDezeWeek: afz.filter((a) => a.week_mis > 0 && a.oordeel !== 'van_ons' && a.oordeel !== 'niet_van_ons').length,
    berichten: afz.reduce((s, a) => s + a.aantal, 0),
    rapporten: stats?.rapporten ?? 0,
    rapporteurs: stats?.rapporteurs ?? [],
    aantalRapporteurs: stats?.aantal_rapporteurs ?? 0,
    probleemOngecontroleerd: alleenGecontroleerd ? await probleemInAlleRapporten(p, d.id) : false,
    adresSinds: stats?.adres_sinds ?? null,
    laatsteRapport: stats?.laatste ?? null,
    dkim: {
      stand: dkimRun?.outcome === 'ok' || dkimRun?.outcome === 'finding' ? 'gevonden' : dkimRun?.outcome === 'unknown' ? 'onbekend' : 'niet_gecontroleerd',
      namen: dkimNamen,
    },
  };
}

function instellenVoor(sleutel: string): string | null {
  return BEKENDE_AFZENDERS.find((a) => a.sleutel === sleutel)?.instellen ?? null;
}

/** De klant zegt: deze afzender is van ons / niet van ons. Leeg oordeel = terugdraaien. */
export async function beoordeelAfzender(p: Platform, actor: Actor & { userId: string }, organisatieId: string, domainId: string, sleutel: string, oordeel: Oordeel | null): Promise<void> {
  await authorize(p.pool, actor.userId, organisatieId, 'bevindingen:accepteren');
  const r = await p.pool.query(
    `UPDATE dmarc_afzender SET oordeel = $4, oordeel_at = CASE WHEN $4::text IS NULL THEN NULL ELSE now() END, oordeel_door = CASE WHEN $4::text IS NULL THEN NULL ELSE $5::uuid END
      WHERE organization_id = $1 AND domain_id = $2 AND sleutel = $3`,
    [organisatieId, domainId, sleutel, oordeel, actor.userId],
  );
  if (!r.rowCount) throw new PlatformError('niet_gevonden', 'Deze afzender kennen we niet.');
  vergeetDmarcKaart(domainId);
  await audit(p.pool, actor, { organizationId: organisatieId, action: 'dmarc.afzender_beoordeeld', subject: domainId, detail: { sleutel, oordeel } });
}

export type { Plan as DmarcPlan, AfzenderStatus as DmarcAfzenderStatus, Oordeel as DmarcOordeel };
