import { many, one, PlatformError, withTransaction, type Queryable } from '@qbicle/platform';
import { opsAudit } from './audit.ts';
import type { OpsActor, OpsContext } from './context.ts';
import { mailHealth, scanHealth } from './health.ts';

/**
 * Systeemstatus van Qbicle zelf, voor klanten en voor de openbare statuspagina.
 *
 * Regel: alleen tonen wat we echt meten. Weten we iets niet, dan zeggen we "niet gemeten"
 * en nooit "werkt". Er staan nooit klantgegevens in (geen namen, domeinen of aantallen per klant).
 *
 * Bronnen:
 * - Scans: hartslag van de scan-worker, wachtrij en mislukte scans (zelfde metingen als de cockpit, Gezondheid).
 * - E-mail: verzonden mail en bezorgproblemen uit mail_event (Brevo-webhook) van de laatste 24 uur.
 * - Klantomgeving en API: recente fouten uit system_error (bron web/api). Beschikbaarheid van buitenaf meten we nog niet.
 * - Koppelingen: draaien in testmodus; er is nog niets om te meten.
 * - Storingen en onderhoud: wat een medewerker in de cockpit meldt (status_incident).
 */

export const ONDERDELEN = ['scans', 'mail', 'app', 'koppelingen'] as const;
export type Onderdeel = (typeof ONDERDELEN)[number];
export type Stand = 'werkt' | 'verstoord' | 'storing' | 'onbekend';

export const ONDERDEEL_NAAM: Record<Onderdeel, string> = {
  scans: 'Scans en bewaking',
  mail: 'E-mail en meldingen',
  app: 'Klantomgeving en API',
  koppelingen: 'Koppelingen',
};

export const STAND_LABEL: Record<Stand, string> = {
  werkt: 'Werkt',
  verstoord: 'Verstoord',
  storing: 'Storing',
  onbekend: 'Niet gemeten',
};

export const INCIDENT_ERNST = ['verstoord', 'storing', 'onderhoud'] as const;
export type IncidentErnst = (typeof INCIDENT_ERNST)[number];
export const INCIDENT_STATUS = ['onderzoek', 'oorzaak_bekend', 'hersteld_bewaken', 'opgelost', 'gepland'] as const;
export type IncidentStatus = (typeof INCIDENT_STATUS)[number];
export const INCIDENT_STATUS_LABEL: Record<IncidentStatus, string> = {
  onderzoek: 'We zoeken het uit',
  oorzaak_bekend: 'Oorzaak gevonden',
  hersteld_bewaken: 'Hersteld, we houden het in de gaten',
  opgelost: 'Opgelost',
  gepland: 'Gepland onderhoud',
};

export interface OnderdeelStatus {
  onderdeel: Onderdeel;
  naam: string;
  stand: Stand;
  /** Eén zin in gewone taal. */
  zin: string;
  /** Waarop het oordeel gebaseerd is (eerlijk: wat meten we wel en niet). */
  gemeten: string;
}

export interface IncidentUpdate {
  status: IncidentStatus;
  tekst: string;
  op: Date;
}

export interface Incident {
  id: string;
  titel: string;
  onderdelen: Onderdeel[];
  ernst: IncidentErnst;
  status: IncidentStatus;
  begonOp: Date;
  opgelostOp: Date | null;
  updates: IncidentUpdate[];
}

export interface DagStand {
  dag: string;
  stand: Stand | 'niet_gemeten';
}

export interface SysteemStatus {
  /** Het ene oordeel bovenaan. */
  stand: Stand;
  zin: string;
  onderdelen: OnderdeelStatus[];
  actief: Incident[];
  recent: Incident[];
  /** Per onderdeel de afgelopen dagen (oudste eerst). */
  historie: Record<Onderdeel, DagStand[]>;
  gemetenOp: Date;
}

const ERG: Record<Stand, number> = { onbekend: 0, werkt: 1, verstoord: 2, storing: 3 };
const ernger = (a: Stand, b: Stand): Stand => (ERG[b] > ERG[a] ? b : a);

type Ctx = Pick<OpsContext, 'pool' | 'config'>;

/** De gemeten stand per onderdeel, zonder incidenten. */
export async function meetOnderdelen(ctx: Ctx): Promise<OnderdeelStatus[]> {
  const [scans, mail, fouten] = await Promise.all([
    scanHealth(ctx),
    mailHealth(ctx.pool, 1),
    many<{ source: string; n: string }>(
      ctx.pool,
      `SELECT source, count(*) AS n FROM system_error
        WHERE resolved_at IS NULL AND last_seen > now() - interval '15 minutes' AND source IN ('web', 'api', 'mail')
        GROUP BY source`,
    ),
  ]);
  const fout = (s: string) => Number(fouten.find((f) => f.source === s)?.n ?? 0);
  const out: OnderdeelStatus[] = [];

  // Scans
  {
    const gemeten = 'Hartslag van de scan-worker, de wachtrij en mislukte scans van de laatste 24 uur.';
    let stand: Stand;
    let zin: string;
    if (scans.workerLaatstGezienMinuten === null) {
      stand = 'onbekend';
      zin = 'We hebben nog geen scan-worker gezien, dus we kunnen niets zeggen.';
    } else if (scans.wachtrij > 0 && scans.workersActief === 0) {
      stand = 'storing';
      zin = 'Scans wachten, omdat de scan-worker niet draait. Je scan gaat vanzelf verder zodra hij weer draait.';
    } else if ((scans.oudsteWachtrijMinuten ?? 0) > ctx.config.signalen.scanWachtrijTeLangNaMinuten) {
      stand = 'verstoord';
      zin = 'Scans duren langer dan normaal.';
    } else if ((scans.foutPercentage24u ?? 0) >= 25 && scans.mislukt24u >= 3) {
      stand = 'verstoord';
      zin = 'Een deel van de scans mislukt. We proberen ze opnieuw.';
    } else if (scans.workersActief === 0) {
      stand = 'onbekend';
      zin = `De scan-worker gaf ${scans.workerLaatstGezienMinuten} minuten geen teken van leven. Er wacht niets, dus we merken het pas bij de volgende scan.`;
    } else {
      stand = 'werkt';
      zin = 'Scans draaien normaal.';
    }
    out.push({ onderdeel: 'scans', naam: ONDERDEEL_NAAM.scans, stand, zin, gemeten });
  }

  // E-mail
  {
    const gemeten = 'Verzonden mail en bezorgmeldingen van onze maildienst over de laatste 24 uur.';
    let stand: Stand;
    let zin: string;
    if (mail.totaal === 0 && fout('mail') === 0) {
      stand = 'onbekend';
      zin = 'Er ging de laatste 24 uur geen mail uit, dus er was niets te meten.';
    } else if ((mail.probleemPercentage ?? 0) >= 20) {
      stand = 'storing';
      zin = 'Veel mail komt niet aan. Meldingen in Qbicle zelf werken wel.';
    } else if ((mail.probleemPercentage ?? 0) >= 5 || fout('mail') > 0) {
      stand = 'verstoord';
      zin = 'Een deel van de mail komt later of niet aan. Meldingen in Qbicle zelf werken wel.';
    } else {
      stand = 'werkt';
      zin = 'Mail wordt normaal verstuurd en afgeleverd.';
    }
    out.push({ onderdeel: 'mail', naam: ONDERDEEL_NAAM.mail, stand, zin, gemeten });
  }

  // Klantomgeving en API
  {
    const n = fout('web') + fout('api');
    out.push({
      onderdeel: 'app',
      naam: ONDERDEEL_NAAM.app,
      stand: n > 0 ? 'verstoord' : 'werkt',
      zin: n > 0 ? 'Sommige pagina’s geven een foutmelding. We kijken ernaar.' : 'Deze pagina komt van de klantomgeving zelf, en die geeft geen fouten.',
      gemeten: 'Fouten in de klantomgeving en API van het afgelopen kwartier. Beschikbaarheid van buitenaf meten we nog niet.',
    });
  }

  // Koppelingen
  out.push({
    onderdeel: 'koppelingen',
    naam: ONDERDEEL_NAAM.koppelingen,
    stand: 'onbekend',
    zin: 'Koppelingen staan nog in testmodus. Er is nog niets om te meten.',
    gemeten: 'Nog niets: koppelingen met Microsoft 365, Google en andere diensten zijn nog niet live.',
  });
  return out;
}

interface IncidentRow {
  id: string;
  titel: string;
  onderdelen: Onderdeel[];
  ernst: IncidentErnst;
  status: IncidentStatus;
  begon_op: Date;
  opgelost_op: Date | null;
}

async function laadIncidenten(q: Queryable, where: string, params: unknown[], limit: number): Promise<Incident[]> {
  const rows = await many<IncidentRow>(
    q,
    `SELECT id, titel, onderdelen, ernst, status, begon_op, opgelost_op FROM status_incident WHERE ${where} ORDER BY begon_op DESC LIMIT ${limit}`,
    params,
  );
  if (!rows.length) return [];
  const ups = await many<{ incident_id: string; status: IncidentStatus; tekst: string; op: Date }>(
    q,
    'SELECT incident_id, status, tekst, op FROM status_incident_update WHERE incident_id = ANY($1::uuid[]) ORDER BY op DESC',
    [rows.map((r) => r.id)],
  );
  return rows.map((r) => ({
    id: r.id,
    titel: r.titel,
    onderdelen: r.onderdelen,
    ernst: r.ernst,
    status: r.status,
    begonOp: r.begon_op,
    opgelostOp: r.opgelost_op,
    updates: ups.filter((u) => u.incident_id === r.id).map((u) => ({ status: u.status, tekst: u.tekst, op: u.op })),
  }));
}

export const HISTORIE_DAGEN = 30;

/** Puur, voor tests: één oordeel uit de gemeten stand en de lopende incidenten. */
export function combineer(gemeten: OnderdeelStatus[], actief: Incident[]): { onderdelen: OnderdeelStatus[]; stand: Stand; zin: string } {
  const onderdelen = gemeten.map((o) => {
    let stand = o.stand;
    let zin = o.zin;
    for (const i of actief) {
      if (!i.onderdelen.includes(o.onderdeel) || i.status === 'gepland') continue;
      const s: Stand = i.ernst === 'storing' ? 'storing' : 'verstoord';
      if (ERG[s] > ERG[stand]) {
        stand = s;
        zin = i.titel;
      }
    }
    return { ...o, stand, zin };
  });
  const slechtst = onderdelen.reduce<Stand>((m, o) => ernger(m, o.stand), 'onbekend');
  const gemetenAantal = onderdelen.filter((o) => o.stand !== 'onbekend').length;
  let stand: Stand = slechtst;
  let zin: string;
  if (slechtst === 'storing') zin = 'Er is een storing. We werken eraan.';
  else if (slechtst === 'verstoord') zin = 'Een deel van Qbicle werkt minder goed dan normaal.';
  else if (gemetenAantal === 0) {
    stand = 'onbekend';
    zin = 'We hebben nu geen metingen, dus we kunnen niets zeggen.';
  } else zin = 'Alles wat we meten werkt normaal.';
  return { onderdelen, stand, zin };
}

export async function systeemStatus(ctx: Ctx): Promise<SysteemStatus> {
  const [gemeten, actief, recent, metingen] = await Promise.all([
    meetOnderdelen(ctx),
    laadIncidenten(ctx.pool, `opgelost_op IS NULL AND (status <> 'gepland' OR begon_op <= now() + interval '7 days')`, [], 20),
    laadIncidenten(ctx.pool, `opgelost_op IS NOT NULL AND opgelost_op > now() - interval '30 days'`, [], 10),
    many<{ onderdeel: Onderdeel; dag: string; slechtste: Stand }>(
      ctx.pool,
      `SELECT onderdeel, to_char(dag, 'YYYY-MM-DD') AS dag, slechtste FROM status_meting WHERE dag > current_date - $1::int`,
      [HISTORIE_DAGEN],
    ),
  ]);
  const { onderdelen, stand, zin } = combineer(gemeten, actief);
  return { stand, zin, onderdelen, actief, recent, historie: bouwHistorie(metingen), gemetenOp: new Date() };
}

/** Per onderdeel de laatste 30 dagen; een dag zonder meting is "niet gemeten". */
export function bouwHistorie(metingen: { onderdeel: Onderdeel; dag: string; slechtste: Stand }[], vandaag = new Date()): Record<Onderdeel, DagStand[]> {
  const out = {} as Record<Onderdeel, DagStand[]>;
  for (const o of ONDERDELEN) {
    const lijst: DagStand[] = [];
    for (let i = HISTORIE_DAGEN - 1; i >= 0; i--) {
      const d = new Date(vandaag.getTime() - i * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
      const m = metingen.find((x) => x.onderdeel === o && x.dag === d);
      lijst.push({ dag: d, stand: m ? m.slechtste : 'niet_gemeten' });
    }
    out[o] = lijst;
  }
  return out;
}

/** De bewaker legt elke ronde de gemeten stand vast (slechtste van de dag). */
export async function legStatusVast(ctx: Ctx): Promise<OnderdeelStatus[]> {
  const gemeten = await meetOnderdelen(ctx);
  for (const o of gemeten) {
    await ctx.pool.query(
      `INSERT INTO status_meting AS m (onderdeel, dag, slechtste, metingen, verstoord)
       VALUES ($1, (now() AT TIME ZONE 'Europe/Amsterdam')::date, $2, 1, $3)
       ON CONFLICT (onderdeel, dag) DO UPDATE SET
         metingen = m.metingen + 1,
         verstoord = m.verstoord + EXCLUDED.verstoord,
         laatst_op = now(),
         slechtste = CASE
           WHEN m.slechtste = 'storing' OR EXCLUDED.slechtste = 'storing' THEN 'storing'
           WHEN m.slechtste = 'verstoord' OR EXCLUDED.slechtste = 'verstoord' THEN 'verstoord'
           WHEN m.slechtste = 'werkt' OR EXCLUDED.slechtste = 'werkt' THEN 'werkt'
           ELSE 'onbekend' END`,
      [o.onderdeel, o.stand, o.stand === 'verstoord' || o.stand === 'storing' ? 1 : 0],
    );
  }
  return gemeten;
}

/** Statuspagina in eenvoudige vorm voor andere sites en het belletje (geen klantgegevens). */
export function statusJson(s: SysteemStatus) {
  return {
    stand: s.stand,
    zin: s.zin,
    onderdelen: s.onderdelen.map((o) => ({ onderdeel: o.onderdeel, naam: o.naam, stand: o.stand, zin: o.zin })),
    storingen: s.actief.map((i) => ({ titel: i.titel, ernst: i.ernst, status: i.status, begonOp: i.begonOp })),
    gemetenOp: s.gemetenOp,
  };
}

// Beheer (cockpit) --------------------------------------------------------------------

const KLANTDATA = /@|\b[a-z0-9-]+\.(nl|com|be|de|eu|org|net|io)\b/i;

function controleerTekst(t: string, min: number, max: number, wat: string): string {
  const s = t.replace(/\s+/g, ' ').trim();
  if (s.length < min || s.length > max) throw new PlatformError('ongeldige_invoer', `${wat} moet ${min} tot ${max} tekens zijn.`);
  // De statuspagina is openbaar: geen e-mailadressen of domeinnamen (klantgegevens) erin.
  if (KLANTDATA.test(s)) throw new PlatformError('ongeldige_invoer', `${wat} lijkt een e-mailadres of domeinnaam te bevatten. De statuspagina is openbaar: noem geen klanten of domeinen.`);
  return s;
}

export async function meldIncident(
  ctx: Pick<OpsContext, 'pool'>,
  actor: Extract<OpsActor, { kind: 'medewerker' }>,
  input: { titel: string; onderdelen: string[]; ernst: string; tekst: string; gepland?: boolean },
): Promise<string> {
  const titel = controleerTekst(input.titel, 3, 140, 'De titel');
  const tekst = controleerTekst(input.tekst, 3, 2000, 'De uitleg');
  const onderdelen = [...new Set(input.onderdelen)].filter((o): o is Onderdeel => (ONDERDELEN as readonly string[]).includes(o));
  if (!onderdelen.length) throw new PlatformError('ongeldige_invoer', 'Kies minstens één onderdeel.');
  if (!(INCIDENT_ERNST as readonly string[]).includes(input.ernst)) throw new PlatformError('ongeldige_invoer', 'Onbekende ernst.');
  const status: IncidentStatus = input.ernst === 'onderhoud' && input.gepland ? 'gepland' : 'onderzoek';
  return withTransaction(ctx.pool, async (q) => {
    const r = await one<{ id: string }>(
      q,
      `INSERT INTO status_incident (titel, onderdelen, ernst, status, gemaakt_door) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [titel, onderdelen, input.ernst, status, actor.userId],
    );
    await q.query('INSERT INTO status_incident_update (incident_id, status, tekst, door) VALUES ($1, $2, $3, $4)', [r!.id, status, tekst, actor.userId]);
    await opsAudit(q, actor, { action: 'ops.status_incident', subject: r!.id, detail: { titel, ernst: input.ernst, onderdelen } });
    return r!.id;
  });
}

export async function werkIncidentBij(
  ctx: Pick<OpsContext, 'pool'>,
  actor: Extract<OpsActor, { kind: 'medewerker' }>,
  id: string,
  input: { status: string; tekst: string },
): Promise<void> {
  const tekst = controleerTekst(input.tekst, 3, 2000, 'De uitleg');
  if (!(INCIDENT_STATUS as readonly string[]).includes(input.status)) throw new PlatformError('ongeldige_invoer', 'Onbekende status.');
  await withTransaction(ctx.pool, async (q) => {
    const cur = await one<{ opgelost_op: Date | null }>(q, 'SELECT opgelost_op FROM status_incident WHERE id = $1 FOR UPDATE', [id]);
    if (!cur) throw new PlatformError('niet_gevonden', 'Deze melding bestaat niet.');
    if (cur.opgelost_op) throw new PlatformError('conflict', 'Deze melding is al opgelost.');
    await q.query(
      `UPDATE status_incident SET status = $2, opgelost_op = CASE WHEN $2 = 'opgelost' THEN now() END,
              begon_op = CASE WHEN status = 'gepland' AND $2 <> 'gepland' THEN now() ELSE begon_op END
        WHERE id = $1`,
      [id, input.status],
    );
    await q.query('INSERT INTO status_incident_update (incident_id, status, tekst, door) VALUES ($1, $2, $3, $4)', [id, input.status, tekst, actor.userId]);
    await opsAudit(q, actor, { action: 'ops.status_incident', subject: id, detail: { status: input.status } });
  });
}

export async function lijstIncidenten(q: Queryable, limit = 30): Promise<Incident[]> {
  return laadIncidenten(q, 'true', [], Math.min(Math.max(limit, 1), 200));
}
