import { ACTIONS, FALLBACK_WEIGHT, PLATFORM_TELT_MEE, WEIGHTS, type ForWho } from '@qbicle/score';
import type { Actor } from './audit.ts';
import { audit } from './audit.ts';
import type { Platform } from './context.ts';
import { getDashboard, type DashboardAction, type DashboardAssetRef, type Level } from './dashboard.ts';
import { many, one, withTransaction, type Queryable } from './db.ts';
import { PlatformError } from './errors.ts';
import { authorize } from './organizations.ts';
import { partnerportaalAan } from './partnerportaal-vlag.ts';
import { can } from './roles.ts';

/**
 * Afvinkbare acties ("checklist"). De acties zelf komen uit het scoremodel (zie
 * dashboard.ts); hier staat wat de klant ermee deed: opgepakt, afgevinkt, bewust
 * niet, toegewezen aan zijn IT-partner. De scan heeft het laatste woord:
 * - afgevinkt en de volgende scan ziet het niet meer  -> "Bevestigd door scan"
 * - afgevinkt maar de volgende scan ziet het nog       -> "Nog niet opgelost"
 * - bevestigd en het komt later terug                   -> weer open
 * Elke wijziging komt in action_task_log, zodat je later kunt laten zien wie wat
 * wanneer deed (rapportage, verzekeraar).
 */

type UserActor = Actor & { userId: string };

export const TASK_STATUSES = ['open', 'bezig', 'gedaan', 'bevestigd', 'genegeerd'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
/** Wat een gebruiker zelf mag kiezen; "bevestigd" zet alleen de scan. */
export const USER_TASK_STATUSES = ['open', 'bezig', 'gedaan', 'genegeerd'] as const;
export type UserTaskStatus = (typeof USER_TASK_STATUSES)[number];

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  open: 'Nog niet opgepakt',
  bezig: 'Opgepakt',
  gedaan: 'Afgevinkt, wacht op controle',
  bevestigd: 'Bevestigd door scan',
  genegeerd: 'Uitgesteld',
};

/**
 * Uitstellen kan alleen met een soort reden en een looptijd. Daarna komt de actie
 * vanzelf terug (zie verifyChecklistAfterScan). "Voor altijd" bestaat bewust niet:
 * een klant zonder securitykennis mag de score niet stilletjes laten liegen.
 */
export const UITSTEL_REDENEN = ['geaccepteerd', 'vals', 'afgedekt', 'later'] as const;
export type UitstelReden = (typeof UITSTEL_REDENEN)[number];
export const UITSTEL_REDEN_LABELS: Record<UitstelReden, string> = {
  geaccepteerd: 'Risico bewust geaccepteerd',
  vals: 'Klopt niet voor ons (valse melding)',
  afgedekt: 'Op een andere manier afgedekt',
  later: 'Later oplossen',
};
/** Kort label voor op de lijst: "Uitgesteld: valse melding". */
export const UITSTEL_REDEN_KORT: Record<UitstelReden, string> = {
  geaccepteerd: 'risico geaccepteerd',
  vals: 'valse melding',
  afgedekt: 'anders afgedekt',
  later: 'later oplossen',
};
export const UITSTEL_DAGEN = [30, 90, 180] as const;
export type UitstelDagen = (typeof UITSTEL_DAGEN)[number];
export const UITSTEL_STANDAARD_DAGEN: UitstelDagen = 90;
/** Zoveel dagen voor de einddatum sturen we een herinnering (zelfde vaste regel als vervaldatums). */
export const UITSTEL_HERINNERING_DAGEN = 14;

const ASSIGNEES = ['zelf', 'it-partner', 'webbouwer', 'hosting'] as const;

/** Bij welke actie hoort een bevinding (zelfde regel als het scoremodel). */
export function actionKeyFor(findingKey: string): string {
  return (WEIGHTS[findingKey] ?? FALLBACK_WEIGHT).action;
}

/** Bevindingen met gewicht 0 zijn alleen ter informatie en horen bij geen enkele actie. */
function countsForAction(findingKey: string, owner: string | null = null): boolean {
  // Wat alleen het platform kan veranderen (Wix, Shopify ...) is geen taak, behalve
  // certificaat en https (PLATFORM_TELT_MEE). Zo houdt het "Bevestigd door scan" niet tegen.
  if (owner === 'platform' && !PLATFORM_TELT_MEE.has(findingKey)) return false;
  return (WEIGHTS[findingKey] ?? FALLBACK_WEIGHT).b > 0;
}

export interface TaskLogEntry {
  at: Date;
  /** E-mailadres van wie het deed, of null als het de scan was. */
  who: string | null;
  /** Naam van de IT-partner als het via een IT-partner liep. */
  via: string | null;
  kind: 'status' | 'notitie' | 'toewijzing' | 'scan';
  fromStatus: TaskStatus | null;
  toStatus: TaskStatus | null;
  text: string | null;
}

export interface ChecklistItem {
  key: string;
  title: string;
  why: string;
  forWho: ForWho;
  /** Ernst volgens het dashboard; "ok" als de scan hem niet meer ziet. */
  level: Level;
  /** Open bevindingen die bij deze actie horen. */
  findingCount: number;
  assets: DashboardAssetRef[];
  status: TaskStatus;
  /** Afgevinkt maar de laatste scan zag het nog. */
  nogNietOpgelost: boolean;
  /** Status in gewone taal, met "Nog niet opgelost" als de scan het nog zag. */
  statusLabel: string;
  note: string | null;
  reason: string | null;
  assignedTo: ForWho | null;
  assigneeName: string | null;
  updatedAt: Date | null;
  updatedBy: string | null;
  /** Naam van de IT-partner als de laatste wijziging via een IT-partner liep. */
  updatedVia: string | null;
  doneAt: Date | null;
  doneBy: string | null;
  /** Naam van de IT-partner die afvinkte (als het via een IT-partner liep). */
  doneVia: string | null;
  stillSeenAt: Date | null;
  confirmedAt: Date | null;
  /** Uitgesteld: waarom, tot wanneer, binnen 14 dagen afgelopen, en of de einddatum al voorbij is. */
  reasonKind: UitstelReden | null;
  reviewAt: Date | null;
  reviewSoon: boolean;
  reviewDue: boolean;
  log: TaskLogEntry[];
}

export interface ChecklistSummary {
  /** Alle acties op de lijst behalve "bewust niet". */
  total: number;
  /** Afgevinkt of bevestigd (en niet "nog niet opgelost"). */
  done: number;
  bevestigd: number;
  wachtOpScan: number;
  nogNietOpgelost: number;
  bezig: number;
  open: number;
  /** Geaccepteerde risico's: tellen niet mee in de urgentie, maar verdwijnen niet. */
  genegeerd: number;
  /** Geaccepteerde risico's waarvan de herbeoordeling verlopen is. */
  herbeoordelen: number;
}

export interface Checklist {
  items: ChecklistItem[];
  summary: ChecklistSummary;
  /** Mag deze gebruiker afvinken (beheerder of eigenaar, ook via een IT-partner)? */
  magBijwerken: boolean;
}

interface TaskRow {
  action_key: string;
  status: TaskStatus;
  note: string | null;
  reason: string | null;
  assigned_to: ForWho | null;
  assignee_name: string | null;
  updated_at: Date;
  updated_by_email: string | null;
  updated_via_name?: string | null;
  done_at: Date | null;
  done_by_email: string | null;
  done_via_name?: string | null;
  still_seen_at: Date | null;
  confirmed_at: Date | null;
  review_at?: Date | null;
  reason_kind?: UitstelReden | null;
}

/** Open bevindingen die bij een geaccepteerd risico horen (finding.accepted_at gezet). */
export type AcceptedByAction = Map<string, { count: number; assets: DashboardAssetRef[] }>;

interface LogRow {
  action_key: string;
  at: Date;
  who: string | null;
  via?: string | null;
  kind: TaskLogEntry['kind'];
  from_status: TaskStatus | null;
  to_status: TaskStatus | null;
  text: string | null;
}

/** Bevestigde acties blijven zo lang op de lijst staan, als bewijs van wat je oploste. */
export const CONFIRMED_VISIBLE_DAYS = 90;
const DAY = 24 * 60 * 60 * 1000;

const ORDER: Record<TaskStatus, number> = { open: 0, bezig: 0, gedaan: 1, genegeerd: 2, bevestigd: 3 };

/** Zet de acties van het dashboard en wat de klant vastlegde samen tot één lijst. Puur, voor tests. */
export function buildChecklist(
  actions: DashboardAction[],
  tasks: TaskRow[],
  logs: LogRow[],
  now = new Date(),
  accepted: AcceptedByAction = new Map(),
): Omit<Checklist, 'magBijwerken'> {
  const byKey = new Map(tasks.map((t) => [t.action_key, t]));
  const logsByKey = new Map<string, TaskLogEntry[]>();
  for (const l of logs) {
    const list = logsByKey.get(l.action_key) ?? [];
    list.push({ at: l.at, who: l.who, via: l.via ?? null, kind: l.kind, fromStatus: l.from_status, toStatus: l.to_status, text: l.text });
    logsByKey.set(l.action_key, list);
  }
  const item = (a: Omit<DashboardAction, 'weight'>, t: TaskRow | undefined, fallback: TaskStatus): ChecklistItem => {
    let status = t?.status ?? fallback;
    // Staat de actie (weer) op het dashboard maar was hij bevestigd, dan is hij open; de scan zet dit ook zelf recht.
    if (status === 'bevestigd' && a.findingCount > 0) status = 'open';
    const nogNietOpgelost = status === 'gedaan' && Boolean(t?.still_seen_at);
    const reasonKind = status === 'genegeerd' ? (t?.reason_kind ?? 'geaccepteerd') : null;
    const reviewAt = status === 'genegeerd' ? (t?.review_at ?? null) : null;
    return {
      key: a.key,
      title: a.title,
      why: a.why,
      forWho: a.forWho,
      level: a.level,
      findingCount: a.findingCount,
      assets: a.assets,
      status,
      nogNietOpgelost,
      statusLabel: nogNietOpgelost
        ? 'Nog niet opgelost'
        : reasonKind
          ? `${TASK_STATUS_LABELS.genegeerd}: ${UITSTEL_REDEN_KORT[reasonKind]}`
          : TASK_STATUS_LABELS[status],
      note: t?.note ?? null,
      reason: t?.reason ?? null,
      assignedTo: t?.assigned_to ?? null,
      assigneeName: t?.assignee_name ?? null,
      updatedAt: t?.updated_at ?? null,
      updatedBy: t?.updated_by_email ?? null,
      updatedVia: t?.updated_via_name ?? null,
      doneAt: t?.done_at ?? null,
      doneBy: t?.done_by_email ?? null,
      doneVia: t?.done_via_name ?? null,
      stillSeenAt: nogNietOpgelost ? t!.still_seen_at : null,
      confirmedAt: status === 'bevestigd' ? (t?.confirmed_at ?? null) : null,
      reasonKind,
      reviewAt,
      reviewSoon: Boolean(reviewAt && reviewAt > now && reviewAt.getTime() - now.getTime() <= UITSTEL_HERINNERING_DAGEN * DAY),
      reviewDue: Boolean(reviewAt && reviewAt <= now),
      log: logsByKey.get(a.key) ?? [],
    };
  };

  const items: ChecklistItem[] = actions.map((a) => item(a, byKey.get(a.key), 'open'));
  const onList = new Set(actions.map((a) => a.key));
  // Wat de scan niet meer ziet en bevestigd is: blijft een tijd zichtbaar als "opgelost".
  for (const t of tasks) {
    if (onList.has(t.action_key)) continue;
    const def = ACTIONS[t.action_key] ?? { title: 'Bevinding laten beoordelen', why: '', forWho: 'it-partner' as const };
    if (t.status === 'bevestigd') {
      if (t.confirmed_at && now.getTime() - t.confirmed_at.getTime() > CONFIRMED_VISIBLE_DAYS * DAY) continue;
      items.push(item({ key: t.action_key, title: def.title, why: def.why, forWho: def.forWho, level: 'ok', findingCount: 0, assets: [] }, t, 'bevestigd'));
    } else if (t.status === 'genegeerd') {
      // Geaccepteerd risico: staat niet meer in de acties van het dashboard (telt niet mee), maar blijft hier staan.
      const a = accepted.get(t.action_key);
      if (!a?.count) continue; // niets meer open: de scan zet hem op bevestigd
      items.push(item({ key: t.action_key, title: def.title, why: def.why, forWho: def.forWho, level: 'unk', findingCount: a.count, assets: a.assets }, t, 'genegeerd'));
    }
  }
  // Stabiel sorteren: eerst wat nog moet (in de volgorde van het dashboard), dan afgevinkt, dan de rest.
  const idx = new Map(items.map((x, i) => [x, i]));
  items.sort((x, y) => ORDER[x.status] - (x.nogNietOpgelost ? 1 : 0) - (ORDER[y.status] - (y.nogNietOpgelost ? 1 : 0)) || idx.get(x)! - idx.get(y)!);

  const count = (f: (x: ChecklistItem) => boolean) => items.filter(f).length;
  const summary: ChecklistSummary = {
    total: count((x) => x.status !== 'genegeerd'),
    done: count((x) => x.status === 'bevestigd' || (x.status === 'gedaan' && !x.nogNietOpgelost)),
    bevestigd: count((x) => x.status === 'bevestigd'),
    wachtOpScan: count((x) => x.status === 'gedaan' && !x.nogNietOpgelost),
    nogNietOpgelost: count((x) => x.nogNietOpgelost),
    bezig: count((x) => x.status === 'bezig'),
    open: count((x) => x.status === 'open'),
    genegeerd: count((x) => x.status === 'genegeerd'),
    herbeoordelen: count((x) => x.reviewDue),
  };
  return { items, summary };
}

async function loadTasks(q: Queryable, organizationId: string): Promise<{ tasks: TaskRow[]; logs: LogRow[]; accepted: AcceptedByAction }> {
  const [tasks, logs, acc] = await Promise.all([
    many<TaskRow>(
      q,
      `SELECT t.action_key, t.status, t.note, t.reason, t.assigned_to, t.assignee_name, t.updated_at,
              ub.email::text AS updated_by_email, t.done_at, db.email::text AS done_by_email, t.still_seen_at, t.confirmed_at,
              t.review_at, t.reason_kind, uv.name AS updated_via_name, dv.name AS done_via_name
         FROM action_task t
         LEFT JOIN app_user ub ON ub.id = t.updated_by
         LEFT JOIN app_user db ON db.id = t.done_by
         LEFT JOIN organization uv ON uv.id = t.updated_via
         LEFT JOIN organization dv ON dv.id = t.done_via
        WHERE t.organization_id = $1`,
      [organizationId],
    ),
    many<LogRow>(
      q,
      `SELECT l.action_key, l.at, u.email::text AS who, vo.name AS via, l.kind, l.from_status, l.to_status, l.text
         FROM action_task_log l LEFT JOIN app_user u ON u.id = l.actor_user_id
         LEFT JOIN organization vo ON vo.id = l.via_partner_org
        WHERE l.organization_id = $1 ORDER BY l.at DESC, l.seq DESC LIMIT 500`,
      [organizationId],
    ),
    many<{ finding_key: string; owner: string | null; asset_id: string; type: string; value: string }>(
      q,
      `SELECT f.finding_key, f.owner, a.id AS asset_id, a.type, a.value FROM finding f JOIN asset a ON a.id = f.asset_id
        WHERE a.organization_id = $1 AND a.status = 'actief' AND f.resolved_at IS NULL AND f.accepted_at IS NOT NULL`,
      [organizationId],
    ),
  ]);
  const accepted: AcceptedByAction = new Map();
  for (const f of acc) {
    if (!countsForAction(f.finding_key, f.owner)) continue;
    const k = actionKeyFor(f.finding_key);
    const x = accepted.get(k) ?? { count: 0, assets: [] };
    x.count++;
    const label = f.type === 'website' ? f.value.replace(/^https?:\/\//, '').replace(/\/$/, '') : f.value;
    if (!x.assets.some((r) => r.id === f.asset_id)) x.assets.push({ id: f.asset_id, label });
    accepted.set(k, x);
  }
  return { tasks, logs, accepted };
}

/**
 * De checklist van een organisatie. Geef `actions` mee als je het dashboard al
 * hebt opgehaald (scheelt een tweede berekening).
 */
export async function getChecklist(p: Platform, userId: string, organizationId: string, actions?: DashboardAction[], opties: { metDmarcKaart?: boolean } = {}): Promise<Checklist> {
  const access = await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  const acts = actions ?? (await getDashboard(p, userId, organizationId, undefined, opties)).actions;
  const { tasks, logs, accepted } = await loadTasks(p.pool, organizationId);
  return { ...buildChecklist(acts, tasks, logs, new Date(), accepted), magBijwerken: can(access, 'bevindingen:accepteren') };
}

export interface TaskInput {
  status?: UserTaskStatus;
  note?: string | null;
  reason?: string | null;
  /** Bij uitstellen: soort reden en looptijd in dagen. Opnieuw meegeven bij "genegeerd" = verlengen. */
  reasonKind?: UitstelReden;
  days?: UitstelDagen;
  assignedTo?: ForWho | null;
  assigneeName?: string | null;
  /** Verplicht bij terugzetten van afgevinkt naar open of opgepakt (Erik 1-12-2026: je kunt je vergissen); komt in het logboek. */
  terugReden?: string | null;
}

const ACTION_KEY = /^[a-z0-9][a-z0-9-]{0,99}$/;

function clean(s: string | null | undefined, max: number): string | null {
  if (s === undefined || s === null) return null;
  const t = s.replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
}

/** Status, notitie of toewijzing van één actie bijwerken. Beheerder of eigenaar. */
export async function updateTask(p: Platform, actor: UserActor, organizationId: string, actionKey: string, input: TaskInput): Promise<void> {
  const access = await authorize(p.pool, actor.userId, organizationId, 'bevindingen:accepteren');
  // Via een IT-partner: vastleggen welk bedrijf het deed, zodat de klant het ziet (Erik 1-12-2026).
  const via = access.via === 'partner' && access.partnerOrgId ? access.partnerOrgId : null;
  // Uitstellen (risico accepteren) is een keuze van de klant zelf, niet van zijn IT-partner.
  if (via && input.status === 'genegeerd' && partnerportaalAan(via)) {
    throw new PlatformError('geen_toegang', 'Uitstellen beslist de klant zelf. Zet een notitie bij de actie met je advies.');
  }
  if (!ACTION_KEY.test(actionKey) || !(actionKey in ACTIONS || actionKey === FALLBACK_WEIGHT.action)) {
    throw new PlatformError('niet_gevonden', 'Deze actie bestaat niet.');
  }
  if (input.status !== undefined && !(USER_TASK_STATUSES as readonly string[]).includes(input.status)) {
    throw new PlatformError('ongeldige_invoer', 'Onbekende status.');
  }
  if (input.assignedTo !== undefined && input.assignedTo !== null && !(ASSIGNEES as readonly string[]).includes(input.assignedTo)) {
    throw new PlatformError('ongeldige_invoer', 'Onbekend aan wie je de actie toewijst.');
  }
  if (input.reasonKind !== undefined && !(UITSTEL_REDENEN as readonly string[]).includes(input.reasonKind)) {
    throw new PlatformError('ongeldige_invoer', 'Kies waarom je dit uitstelt.');
  }
  if (input.days !== undefined && !(UITSTEL_DAGEN as readonly number[]).includes(input.days)) {
    throw new PlatformError('ongeldige_invoer', `Kies hoe lang: ${UITSTEL_DAGEN.join(', ')} dagen.`);
  }
  await withTransaction(p.pool, async (q) => {
    const cur = await one<{
      status: TaskStatus;
      note: string | null;
      reason: string | null;
      reason_kind: UitstelReden | null;
      assigned_to: ForWho | null;
      assignee_name: string | null;
    }>(
      q,
      'SELECT status, note, reason, reason_kind, assigned_to, assignee_name FROM action_task WHERE organization_id = $1 AND action_key = $2 FOR UPDATE',
      [organizationId, actionKey],
    );
    const from: TaskStatus = cur?.status ?? 'open';
    const to: TaskStatus = input.status ?? from;
    const note = input.note === undefined ? (cur?.note ?? null) : clean(input.note, 2000);
    const reasonIn = input.reason === undefined ? (cur?.reason ?? null) : clean(input.reason, 2000);
    if (to === 'genegeerd' && (!reasonIn || reasonIn.length < 3)) {
      throw new PlatformError('ongeldige_invoer', 'Schrijf kort op waarom je dit uitstelt.');
    }
    const reason = to === 'genegeerd' ? reasonIn : null;
    const reasonKind: UitstelReden | null = to === 'genegeerd' ? (input.reasonKind ?? cur?.reason_kind ?? 'geaccepteerd') : null;
    // Nieuw uitstel krijgt altijd een einddatum; een bestaand uitstel alleen een nieuwe als je een looptijd kiest (verlengen).
    const days: number | null = to === 'genegeerd' && (from !== 'genegeerd' || input.days !== undefined) ? (input.days ?? UITSTEL_STANDAARD_DAGEN) : null;
    const assignedTo = input.assignedTo === undefined ? (cur?.assigned_to ?? null) : input.assignedTo;
    const assigneeName = input.assigneeName === undefined ? (cur?.assignee_name ?? null) : clean(input.assigneeName, 200);
    const statusChanged = to !== from;
    const terug = statusChanged && from === 'gedaan' && (to === 'open' || to === 'bezig');
    const terugReden = clean(input.terugReden, 500);
    if (terug && (!terugReden || terugReden.length < 3)) {
      throw new PlatformError('ongeldige_invoer', 'Schrijf kort op waarom het toch niet gedaan is. Dat komt in het logboek.');
    }

    await q.query(
      `INSERT INTO action_task AS t (organization_id, action_key, status, note, reason, assigned_to, assignee_name, updated_by, updated_at,
                                     done_at, done_by, updated_via, done_via)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), CASE WHEN $3 = 'gedaan' THEN now() END, CASE WHEN $3 = 'gedaan' THEN $8::uuid END,
               $10::uuid, CASE WHEN $3 = 'gedaan' THEN $10::uuid END)
       ON CONFLICT (organization_id, action_key) DO UPDATE SET
         status = EXCLUDED.status, note = EXCLUDED.note, reason = EXCLUDED.reason, assigned_to = EXCLUDED.assigned_to,
         assignee_name = EXCLUDED.assignee_name, updated_by = EXCLUDED.updated_by, updated_at = now(), updated_via = EXCLUDED.updated_via,
         done_at = CASE WHEN $9 THEN EXCLUDED.done_at ELSE t.done_at END,
         done_by = CASE WHEN $9 THEN EXCLUDED.done_by ELSE t.done_by END,
         done_via = CASE WHEN $9 THEN EXCLUDED.done_via ELSE t.done_via END,
         still_seen_at = CASE WHEN $9 THEN NULL ELSE t.still_seen_at END,
         still_seen_scan = CASE WHEN $9 THEN NULL ELSE t.still_seen_scan END,
         confirmed_at = CASE WHEN $9 THEN NULL ELSE t.confirmed_at END,
         confirmed_scan = CASE WHEN $9 THEN NULL ELSE t.confirmed_scan END,
         review_at = CASE WHEN $9 THEN EXCLUDED.review_at ELSE t.review_at END`,
      [organizationId, actionKey, to, note, reason, assignedTo, assigneeName, actor.userId, statusChanged, via],
    );
    let reviewAt: Date | null = null;
    if (days !== null) {
      const r = await one<{ review_at: Date }>(
        q,
        `UPDATE action_task SET review_at = now() + make_interval(days => $3), reason_kind = $4, reminded_at = NULL
          WHERE organization_id = $1 AND action_key = $2 RETURNING review_at`,
        [organizationId, actionKey, days, reasonKind],
      );
      reviewAt = r?.review_at ?? null;
    } else if (to === 'genegeerd' && reasonKind !== (cur?.reason_kind ?? null)) {
      await q.query('UPDATE action_task SET reason_kind = $3 WHERE organization_id = $1 AND action_key = $2', [organizationId, actionKey, reasonKind]);
    } else if (statusChanged && from === 'genegeerd') {
      await q.query(
        'UPDATE action_task SET review_at = NULL, reason_kind = NULL, reminded_at = NULL WHERE organization_id = $1 AND action_key = $2',
        [organizationId, actionKey],
      );
    }
    if (statusChanged && (to === 'genegeerd' || from === 'genegeerd')) {
      await setAccepted(q, organizationId, actionKey, to === 'genegeerd' ? actor.userId : null, to === 'genegeerd');
    }
    const log = (kind: TaskLogEntry['kind'], text: string | null, f: TaskStatus | null = null, t: TaskStatus | null = null) =>
      q.query(
        `INSERT INTO action_task_log (organization_id, action_key, actor_user_id, kind, from_status, to_status, text, at, via_partner_org)
         VALUES ($1, $2, $3, $4, $5, $6, $7, clock_timestamp(), $8)`,
        [organizationId, actionKey, actor.userId, kind, f, t, text, via],
      );
    const uitstelTekst = () =>
      `${UITSTEL_REDEN_LABELS[reasonKind!]}, tot ${datumKort(reviewAt!)}. ${reason}`;
    if (statusChanged) await log('status', to === 'genegeerd' && reviewAt ? uitstelTekst() : terug ? `Teruggezet: ${terugReden}` : null, from, to);
    else if (to === 'genegeerd' && reviewAt) await log('status', `Verlengd. ${uitstelTekst()}`, from, to);
    if (note !== (cur?.note ?? null) && note) await log('notitie', note);
    if (assignedTo !== (cur?.assigned_to ?? null) || assigneeName !== (cur?.assignee_name ?? null)) {
      const wie = assignedTo ? ({ zelf: 'Zelf', 'it-partner': 'IT-partner', webbouwer: 'Webbouwer', hosting: 'Hostingpartij', platform: 'Platform' } as const)[assignedTo] : 'niemand';
      await log('toewijzing', assigneeName ? `${wie}: ${assigneeName}` : wie);
    }
    await audit(q, actor, {
      organizationId,
      action: 'actie.bijgewerkt',
      subject: actionKey,
      detail: {
        van: from,
        naar: to,
        toegewezen: assignedTo,
        ...(assigneeName ? { aan: assigneeName } : {}),
        ...(reviewAt ? { reden: reasonKind, tot: reviewAt.toISOString() } : {}),
        ...(via ? { viaPartner: via } : {}),
      },
    });
    // Ook in het logboek van de partner, zodat die ziet wie van zijn mensen wat deed.
    if (via && statusChanged) {
      await audit(q, actor, { organizationId: via, action: 'partner.actie_bijgewerkt', subject: organizationId, detail: { klant: organizationId, actie: actionKey, van: from, naar: to } });
    }
  });
}

/**
 * Geaccepteerd risico: de open bevindingen van deze actie krijgen accepted_at (dan
 * tellen ze niet mee in de urgentie, zie dashboard.ts), of verliezen het weer.
 * Gekoppeld via de sleutel van de bevinding (finding_key -> actie), nooit via tekst.
 */
async function setAccepted(q: Queryable, organizationId: string, actionKey: string, userId: string | null, accept: boolean): Promise<number> {
  const rows = await many<{ id: string; finding_key: string; owner: string | null }>(
    q,
    `SELECT f.id, f.finding_key, f.owner FROM finding f JOIN asset a ON a.id = f.asset_id
      WHERE a.organization_id = $1 AND f.resolved_at IS NULL AND (f.accepted_at IS ${accept ? '' : 'NOT '}NULL)`,
    [organizationId],
  );
  const ids = rows.filter((r) => countsForAction(r.finding_key, r.owner) && actionKeyFor(r.finding_key) === actionKey).map((r) => r.id);
  if (!ids.length) return 0;
  await q.query(
    accept
      ? 'UPDATE finding SET accepted_at = now(), accepted_by = $2 WHERE id = ANY($1::uuid[])'
      : 'UPDATE finding SET accepted_at = NULL, accepted_by = NULL WHERE id = ANY($1::uuid[])',
    accept ? [ids, userId] : [ids],
  );
  return ids.length;
}

export interface VerifyResult {
  bevestigd: string[];
  nogNietOpgelost: string[];
  terug: string[];
  /** Uitstel voorbij de einddatum: weer open, telt weer mee. */
  uitstelVerlopen: string[];
  /** Uitstel loopt binnen 14 dagen af: één keer een herinnering. */
  uitstelBijnaVerlopen: { key: string; title: string; tot: Date }[];
}

const NL_MAANDEN = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
/** "28 februari 2027", in Nederlandse tijd. */
export function datumKort(d: Date): string {
  const [y, m, day] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(d)
    .split('-')
    .map(Number);
  return `${day} ${NL_MAANDEN[m! - 1]} ${y}`;
}

/**
 * Uitstel met een einddatum die voorbij is: terug op open, bevindingen tellen weer mee.
 * Uitstel dat binnen 14 dagen afloopt: één keer melden (reminded_at).
 */
async function checkUitstel(q: Queryable, organizationId: string, scanId: string | null): Promise<Pick<VerifyResult, 'uitstelVerlopen' | 'uitstelBijnaVerlopen'>> {
  const rows = await many<{ action_key: string; review_at: Date; reminded_at: Date | null; verlopen: boolean; bijna: boolean }>(
    q,
    `SELECT action_key, review_at, reminded_at, review_at <= now() AS verlopen,
            review_at <= now() + make_interval(days => $2) AS bijna
       FROM action_task WHERE organization_id = $1 AND status = 'genegeerd' AND review_at IS NOT NULL FOR UPDATE`,
    [organizationId, UITSTEL_HERINNERING_DAGEN],
  );
  const out: Pick<VerifyResult, 'uitstelVerlopen' | 'uitstelBijnaVerlopen'> = { uitstelVerlopen: [], uitstelBijnaVerlopen: [] };
  for (const r of rows) {
    if (r.verlopen) {
      await q.query(
        `UPDATE action_task SET status = 'open', reason = NULL, reason_kind = NULL, review_at = NULL, reminded_at = NULL, updated_at = now()
          WHERE organization_id = $1 AND action_key = $2`,
        [organizationId, r.action_key],
      );
      await setAccepted(q, organizationId, r.action_key, null, false);
      await q.query(
        `INSERT INTO action_task_log (organization_id, action_key, kind, from_status, to_status, text, scan_id, at)
         VALUES ($1, $2, 'scan', 'genegeerd', 'open', $3, $4, clock_timestamp())`,
        [organizationId, r.action_key, 'Het uitstel is voorbij. Dit telt weer mee in de urgentie. Los het op of stel het opnieuw uit met een reden.', scanId],
      );
      out.uitstelVerlopen.push(r.action_key);
    } else if (r.bijna && !r.reminded_at) {
      await q.query('UPDATE action_task SET reminded_at = now() WHERE organization_id = $1 AND action_key = $2', [organizationId, r.action_key]);
      out.uitstelBijnaVerlopen.push({ key: r.action_key, title: ACTIONS[r.action_key]?.title ?? 'Bevinding laten beoordelen', tot: r.review_at });
    }
  }
  return out;
}

/**
 * Na elke scan (in dezelfde transactie als het opslaan): wat zegt de scan over de
 * afgevinkte acties? We oordelen alleen over wat deze scan echt zag:
 * - "nog niet opgelost" alleen als deze scan de bevinding opnieuw zag en de scan
 *   begon nadat er werd afgevinkt (anders was het werk misschien nog niet gedaan);
 * - "bevestigd" alleen als er bij de hele organisatie geen open bevinding meer is
 *   voor die actie (een actie kan over meerdere domeinen gaan).
 */
export async function verifyChecklistAfterScan(q: Queryable, organizationId: string, scanId: string): Promise<VerifyResult> {
  const scan = await one<{ started_at: Date | null }>(q, 'SELECT started_at FROM scan WHERE id = $1', [scanId]);
  // Eerst: uitstel dat voorbij is komt terug, zodat deze scan er gewoon over oordeelt.
  const uitstel = await checkUitstel(q, organizationId, scanId);
  // Nieuwe bevindingen bij een geaccepteerd risico vallen onder dezelfde acceptatie.
  const geaccepteerd = await many<{ action_key: string }>(
    q,
    "SELECT action_key FROM action_task WHERE organization_id = $1 AND status = 'genegeerd'",
    [organizationId],
  );
  for (const g of geaccepteerd) await setAccepted(q, organizationId, g.action_key, null, true);
  const startedAt = scan?.started_at ?? new Date(0);
  const findings = await many<{ finding_key: string; owner: string | null; open: boolean; unresolved: boolean; seen_now: boolean; resolved_now: boolean }>(
    q,
    `SELECT f.finding_key, f.owner,
            (f.resolved_at IS NULL AND f.accepted_at IS NULL AND a.status = 'actief') AS open,
            (f.resolved_at IS NULL AND a.status = 'actief') AS unresolved,
            (f.resolved_at IS NULL AND f.last_scan_id = $2) AS seen_now,
            (f.resolved_scan_id = $2) AS resolved_now
       FROM finding f JOIN asset a ON a.id = f.asset_id
      WHERE a.organization_id = $1 AND (f.resolved_at IS NULL OR f.resolved_scan_id = $2)`,
    [organizationId, scanId],
  );
  const per = new Map<string, { open: number; unresolved: number; seenNow: boolean; resolvedNow: boolean }>();
  for (const f of findings) {
    if (!countsForAction(f.finding_key, f.owner)) continue;
    const k = actionKeyFor(f.finding_key);
    const x = per.get(k) ?? { open: 0, unresolved: 0, seenNow: false, resolvedNow: false };
    if (f.open) x.open++;
    if (f.unresolved) x.unresolved++;
    x.seenNow ||= f.open && f.seen_now;
    x.resolvedNow ||= f.resolved_now;
    per.set(k, x);
  }
  const tasks = await many<{ action_key: string; status: TaskStatus; done_at: Date | null }>(
    q,
    'SELECT action_key, status, done_at FROM action_task WHERE organization_id = $1 FOR UPDATE',
    [organizationId],
  );
  const byKey = new Map(tasks.map((t) => [t.action_key, t]));
  const keys = new Set([...byKey.keys(), ...[...per.entries()].filter(([, v]) => v.resolvedNow).map(([k]) => k)]);
  const out: VerifyResult = { bevestigd: [], nogNietOpgelost: [], terug: [], ...uitstel };
  const log = (key: string, from: TaskStatus | null, to: TaskStatus | null, text: string) =>
    q.query(
      `INSERT INTO action_task_log (organization_id, action_key, kind, from_status, to_status, text, scan_id, at)
       VALUES ($1, $2, 'scan', $3, $4, $5, $6, clock_timestamp())`,
      [organizationId, key, from, to, text, scanId],
    );

  for (const key of keys) {
    const t = byKey.get(key);
    const s = per.get(key) ?? { open: 0, unresolved: 0, seenNow: false, resolvedNow: false };
    // Een geaccepteerd risico is pas opgelost als ook de geaccepteerde bevindingen weg zijn.
    if (s.unresolved === 0) {
      if (t?.status === 'bevestigd') continue;
      // Open of opgepakt zonder afvinken: alleen bevestigen als deze scan het oplossen zag.
      const confirm = t?.status === 'gedaan' || s.resolvedNow;
      if (!confirm) continue;
      await q.query(
        `INSERT INTO action_task AS t (organization_id, action_key, status, confirmed_at, confirmed_scan, updated_at)
         VALUES ($1, $2, 'bevestigd', now(), $3, now())
         ON CONFLICT (organization_id, action_key) DO UPDATE SET status = 'bevestigd', reason = NULL, confirmed_at = now(),
           confirmed_scan = $3, still_seen_at = NULL, still_seen_scan = NULL, review_at = NULL, reason_kind = NULL, reminded_at = NULL,
           updated_at = now()`,
        [organizationId, key, scanId],
      );
      await log(key, t?.status ?? 'open', 'bevestigd', 'De scan ziet dit niet meer. Opgelost.');
      out.bevestigd.push(key);
    } else if (s.open === 0) {
      continue; // alleen geaccepteerde bevindingen over: niets te beoordelen
    } else if (t?.status === 'gedaan' && s.seenNow && t.done_at && t.done_at < startedAt) {
      await q.query(
        'UPDATE action_task SET still_seen_at = now(), still_seen_scan = $3 WHERE organization_id = $1 AND action_key = $2',
        [organizationId, key, scanId],
      );
      await log(key, 'gedaan', 'gedaan', 'Afgevinkt, maar de scan ziet het nog. Vraag wie het deed om het na te kijken.');
      out.nogNietOpgelost.push(key);
    } else if (t?.status === 'bevestigd' && s.seenNow) {
      await q.query(
        `UPDATE action_task SET status = 'open', confirmed_at = NULL, confirmed_scan = NULL, done_at = NULL, done_by = NULL, done_via = NULL, updated_at = now()
          WHERE organization_id = $1 AND action_key = $2`,
        [organizationId, key],
      );
      await log(key, 'bevestigd', 'open', 'Dit probleem is terug. De scan ziet het weer.');
      out.terug.push(key);
    }
  }
  return out;
}
