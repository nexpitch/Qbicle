import { ACTIONS } from '@qbicle/score';
import { TASK_STATUS_LABELS, type TaskLogEntry, type TaskStatus } from './acties.ts';
import type { Platform } from './context.ts';
import { many } from './db.ts';
import { authorize } from './organizations.ts';

/**
 * Logboek van de hele organisatie: wat er gebeurde, door wie en wanneer, op één
 * plek. Bronnen: audit_log (instellingen, domeinen, koppelingen, abonnement),
 * action_task_log (de checklist) en de scans zelf (één regel per scan, met duur).
 *
 * Zodat het geen lijst van een meter wordt:
 * - nieuwste eerst, stabiel gesorteerd op tijdstip en daarna volgnummer;
 * - standaard 20 regels, "Toon meer" laadt de volgende 20;
 * - gelijke regels direct na elkaar (bijv. 25 keer dezelfde bewakingsscan)
 *   worden één regel "25 keer";
 * - zoeken op tekst of naam, filteren op wie (medewerker, IT-partner, Qbicle),
 *   soort gebeurtenis en periode, en sorteren nieuwste of oudste eerst;
 * - de pagina toont de laatste 12 maanden. Oudere regels blijven bewaard
 *   (audit_log is alleen-toevoegen), maar staan niet in de lijst.
 */

export const LOG_SOORTEN = ['acties', 'gebruikers', 'domeinen', 'gevonden', 'koppelingen', 'abonnement', 'instellingen'] as const;
export type LogSoort = (typeof LOG_SOORTEN)[number];

export const LOG_SOORT_LABELS: Record<LogSoort, string> = {
  acties: 'Acties',
  gebruikers: 'Gebruikers',
  domeinen: 'Domeinen',
  gevonden: 'Scans en vondsten',
  koppelingen: 'Koppelingen',
  abonnement: 'Abonnement',
  instellingen: 'Instellingen',
};

/** Oude links (?soort=scans) blijven werken. */
const OUDE_SOORTEN: Record<string, LogSoort> = { scans: 'gevonden' };

/** Wie deed het: iemand van de organisatie zelf, iemand van de IT-partner, of Qbicle (scan, bewaking). */
export const LOG_WIE = ['medewerker', 'partner', 'qbicle'] as const;
export type LogWie = (typeof LOG_WIE)[number];
export const LOG_WIE_LABELS: Record<LogWie, string> = {
  medewerker: 'Medewerkers',
  partner: 'IT-partner',
  qbicle: 'Qbicle zelf',
};

/** Periode in dagen; 365 = alles wat we tonen (12 maanden). Gelijk aan het partnerlogboek. */
export const LOG_PERIODES = [7, 30, 90, 365] as const;
export type LogPeriode = (typeof LOG_PERIODES)[number];
export const LOG_PERIODE_LABELS: Record<LogPeriode, string> = {
  7: '7 dagen',
  30: '30 dagen',
  90: '90 dagen',
  365: '12 maanden',
};

export type LogVolgorde = 'nieuw' | 'oud';

export interface LogFilter {
  soort: LogSoort | null;
  wie: LogWie | null;
  periode: LogPeriode;
  volgorde: LogVolgorde;
  zoek: string;
}

/** Lees de filters uit de URL. Onbekende waarden vallen terug op "alles". */
export function leesLogFilter(q: { soort?: string | null; wie?: string | null; periode?: string | number | null; volgorde?: string | null; zoek?: string | null }): LogFilter {
  const soortIn = q.soort ? (OUDE_SOORTEN[q.soort] ?? q.soort) : null;
  const periode = Number(q.periode);
  return {
    soort: LOG_SOORTEN.includes(soortIn as LogSoort) ? (soortIn as LogSoort) : null,
    wie: LOG_WIE.includes(q.wie as LogWie) ? (q.wie as LogWie) : null,
    periode: LOG_PERIODES.includes(periode as LogPeriode) ? (periode as LogPeriode) : 365,
    volgorde: q.volgorde === 'oud' ? 'oud' : 'nieuw',
    zoek: (q.zoek ?? '').trim().slice(0, 100),
  };
}

/** Staat er een filter aan (anders dan de standaard)? */
export function logFilterActief(f: LogFilter): boolean {
  return Boolean(f.soort || f.wie || f.zoek || f.periode !== 365);
}

/** Querystring voor links en de export; alleen wat afwijkt van de standaard. */
export function logFilterQuery(f: LogFilter, extra: Record<string, string | number | null> = {}): string {
  const u = new URLSearchParams();
  if (f.zoek) u.set('zoek', f.zoek);
  if (f.wie) u.set('wie', f.wie);
  if (f.soort) u.set('soort', f.soort);
  if (f.periode !== 365) u.set('periode', String(f.periode));
  if (f.volgorde !== 'nieuw') u.set('volgorde', f.volgorde);
  for (const [k, v] of Object.entries(extra)) {
    if (v === null) u.delete(k);
    else u.set(k, String(v));
  }
  const s = u.toString();
  return s ? `?${s}` : '';
}

/** Hoe lang terug de lijst en de export gaan. */
export const LOG_MAANDEN = 12;
export const LOG_PAGINA = 20;
/** Veiligheidsgrens per bron, zodat één organisatie de server niet kan laten vollopen. */
const MAX_PER_BRON = 5000;

export interface LogboekRegel {
  at: Date;
  soort: LogSoort;
  /** Naam (of e-mailadres) van wie het deed, bij een IT-partner met de naam van het bedrijf erachter; null = Qbicle zelf (scan, bewaking). */
  wie: string | null;
  wieSoort: LogWie;
  tekst: string;
  /** Bij samengevoegde regels: hoe vaak en vanaf wanneer. */
  aantal: number;
  eersteAt: Date | null;
}

export interface Logboek extends LogFilter {
  regels: LogboekRegel[];
  /** Aantal gebeurtenissen na filter en samenvoegen. */
  totaal: number;
  /** Aantal gebeurtenissen zonder filter, laatste 12 maanden (voor "12 van 134"). */
  alles: number;
  meer: boolean;
  vanaf: Date;
}

/** Tekst van één checklistregel; ook gebruikt op de pagina Acties. */
export function taskLogTekst(l: Pick<TaskLogEntry, 'kind' | 'fromStatus' | 'toStatus' | 'text'>): string {
  switch (l.kind) {
    case 'status':
      return `${l.fromStatus ? TASK_STATUS_LABELS[l.fromStatus] : 'Nog niet opgepakt'} → ${l.toStatus ? TASK_STATUS_LABELS[l.toStatus] : ''}${l.text ? `. Reden: ${l.text}` : ''}`;
    case 'notitie':
      return `Notitie: ${l.text ?? ''}`;
    case 'toewijzing':
      return `Toegewezen aan ${l.text ?? 'niemand'}`;
    default:
      return l.text ?? '';
  }
}

/**
 * Voeg gelijke regels direct na elkaar samen (zelfde soort, wie en tekst), op
 * dezelfde dag. Volgorde blijft nieuwste eerst; eersteAt is de oudste van de reeks.
 */
export function voegSamen<T extends { at: Date; tekst: string; wie: string | null; soort?: string }>(
  rijen: T[],
): (T & { aantal: number; eersteAt: Date | null })[] {
  const uit: (T & { aantal: number; eersteAt: Date | null })[] = [];
  for (const r of rijen) {
    const vorige = uit[uit.length - 1];
    if (vorige && vorige.tekst === r.tekst && vorige.wie === r.wie && vorige.soort === r.soort && dagSleutel(vorige.at) === dagSleutel(r.at)) {
      vorige.aantal += 1;
      vorige.eersteAt = r.at;
      continue;
    }
    uit.push({ ...r, aantal: 1, eersteAt: null });
  }
  return uit;
}

/** Datum in Nederlandse tijd als "2026-11-30", om per dag te groeperen. */
export function dagSleutel(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Amsterdam',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function soortVan(action: string): LogSoort {
  if (/^(scan|bewaking|datalek)\./.test(action) || action.startsWith('domein.nagemaakt_')) return 'gevonden';
  if (action.startsWith('actie.') || action.startsWith('bevinding.')) return 'acties';
  if (/^(lid|uitnodiging|partner|mfa|gebruiker)\./.test(action)) return 'gebruikers';
  if (action.startsWith('domein.') || action.startsWith('website.')) return 'domeinen';
  if (/^(cloudpartij|systeem|koppeling|wordpress|connector|meldkanaal|integratie|scanopdracht|dmarc|ontvangst)\./.test(action)) return 'koppelingen';
  if (/^(abonnement|betaling|factuur|factuurgegevens|mandaat|btw|betaalwijze)\./.test(action)) return 'abonnement';
  return 'instellingen';
}

const s = (v: unknown): string => (typeof v === 'string' ? v : '');

const AUDIT_TEKST: Record<string, (d: Record<string, unknown>) => string> = {
  'org.aangemaakt': () => 'Organisatie aangemaakt',
  'org.gewijzigd': () => 'Gegevens van de organisatie gewijzigd',
  'lid.rol_gewijzigd': () => 'Rol van een collega gewijzigd',
  'lid.verwijderd': () => 'Collega verwijderd',
  'lid.geblokkeerd': () => 'Collega geblokkeerd',
  'lid.gedeblokkeerd': () => 'Blokkade van collega opgeheven',
  'uitnodiging.verstuurd': (d) => `Uitnodiging verstuurd${s(d.email) ? ` aan ${s(d.email)}` : ''}`,
  'uitnodiging.geaccepteerd': () => 'Een nieuwe collega doet mee',
  'uitnodiging.ingetrokken': () => 'Uitnodiging ingetrokken',
  'partner.klant_aangemaakt': () => 'IT-partner heeft deze organisatie aangemaakt',
  'partner.toegang_verleend': () => 'IT-partner heeft toegang gekregen',
  'partner.bevestigd': () => 'IT-partner bevestigd',
  'partner.toegang_ingetrokken': () => 'Toegang van IT-partner ingetrokken',
  'domein.toegevoegd': (d) => `Domein ${s(d.domein)} toegevoegd`,
  'domein.geverifieerd': (d) => `Domein ${s(d.domein)} bevestigd als van jullie`,
  'domein.verificatie_mislukt': () => 'Bevestigen van een domein lukte niet',
  'domein.verificatiemail_verstuurd': (d) => `Bevestigingsmail verstuurd${s(d.adres) ? ` naar ${s(d.adres)}` : ''}`,
  'domein.verificatie_vervallen': (d) => `Bevestiging van ${s(d.domein) || 'een domein'} is vervallen`,
  'domein.verwijderd': (d) => `Domein ${s(d.domein)} verwijderd`,
  'domein.gewijzigd': (d) => `Domein ${s(d.van)} gewijzigd in ${s(d.naar)}`,
  'domein.suggestie_afgewezen': (d) => `Suggestie ${s(d.domein)} hoort niet bij ons`,
  'domein.nagemaakt_beoordeeld': (d) => `Nagemaakt domein ${s(d.domein)} beoordeeld${s(d.oordeel) ? `: ${s(d.oordeel)}` : ''}`,
  'domein.nagemaakt_herzien': (d) => `Beoordeling van ${s(d.domein)} teruggezet`,
  'dkim.selector': (d) => `DKIM-naam "${s(d.selector)}" opgegeven voor ${s(d.domein)}`,
  'website.platform_opgegeven': (d) => (d.keuze === 'herkennen' ? 'Platform van een website weer automatisch herkend' : `Platform van een website opgegeven: ${s(d.naam)}`),
  'bevinding.geaccepteerd': () => 'Een bevinding is geaccepteerd als risico',
  'systeem.toegevoegd': (d) => `Systeem ${s(d.naam)} toegevoegd`,
  'systeem.gewijzigd': (d) => `Systeem ${s(d.naam)} gewijzigd`,
  'systeem.verwijderd': (d) => `Systeem ${s(d.naam)} verwijderd`,
  'cloudpartij.toegevoegd': (d) => `Cloud- of hostingpartij ${s(d.naam)} toegevoegd`,
  'cloudpartij.verwijderd': () => 'Cloud- of hostingpartij verwijderd',
  'cloudpartij.afgewezen': () => 'Suggestie voor cloudpartij afgewezen',
  'contactpersoon.gewijzigd': () => 'Contactpersoon gewijzigd',
  'contactpersoon.verwijderd': () => 'Contactpersoon verwijderd',
  'herinneringen.gewijzigd': () => 'Herinneringen gewijzigd',
  'abonnement.gestart': () => 'Abonnement gestart',
  'abonnement.gewijzigd': () => 'Abonnement gewijzigd',
  'abonnement.opgezegd': () => 'Abonnement opgezegd',
  'abonnement.geactiveerd': () => 'Abonnement betaald en actief',
  'betaling.aangemaakt': () => 'Betaling klaargezet',
  'betaling.status': (d) => `Betaling ${s(d.status) || 'bijgewerkt'}`,
  'factuur.uitgegeven': () => 'Nieuwe factuur klaar',
  'factuurgegevens.gewijzigd': () => 'Factuurgegevens gewijzigd',
  'btw.gecontroleerd': () => 'Btw-nummer gecontroleerd',
  'mandaat.afgegeven': () => 'Machtiging voor incasso afgegeven',
  'mandaat.ingetrokken': () => 'Machtiging voor incasso ingetrokken',
  'betaalwijze.factuur_aangevraagd': () => 'Betalen op factuur aangevraagd',
  'audit_opdracht.aangemaakt': () => 'Qbicle Audit-opdracht aangemaakt',
  'registratie.afgerond': () => 'Registratie afgerond',
};

/** Duur als "1 min 12 s" of "45 s". */
export function duurTekst(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return `${sec} s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min${sec % 60 ? ` ${sec % 60} s` : ''}`;
  return `${Math.floor(min / 60)} u ${min % 60} min`;
}

interface Bron {
  at: Date;
  /** Bij gelijk tijdstip: bron en volgnummer bepalen de volgorde. */
  bron: number;
  seq: number;
  soort: LogSoort;
  /** app_user.id van wie het deed; null = Qbicle. */
  door: string | null;
  tekst: string;
}

export interface LogboekOpties {
  soort?: string | null;
  zoek?: string | null;
  wie?: string | null;
  periode?: string | number | null;
  volgorde?: string | null;
  /** Aantal regels (na samenvoegen); "Toon meer" verhoogt dit met 20. */
  aantal?: number;
  /** true = alles binnen 12 maanden, voor de CSV-export. */
  alles?: boolean;
  now?: Date;
}

export async function getLogboek(p: Platform, userId: string, organizationId: string, opts: LogboekOpties = {}): Promise<Logboek> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  const now = opts.now ?? new Date();
  const vanaf = new Date(now);
  vanaf.setMonth(vanaf.getMonth() - LOG_MAANDEN);
  const filter = leesLogFilter(opts);

  // Alle bronnen worden altijd gelezen: de teller "12 van 134" heeft het totaal nodig.
  const [audits, taken, scans] = await Promise.all([
    many<{
      seq: string;
      at: Date;
      action: string;
      door: string | null;
      detail: Record<string, unknown> | null;
    }>(
      p.pool,
      // Inloggen en interne cockpit-acties horen niet in het klantlogboek; scans
      // en checklistwijzigingen komen uit hun eigen, rijkere bron hieronder.
      `SELECT a.id::text AS seq, a.at, a.action, a.actor_user_id::text AS door, a.detail
         FROM audit_log a
        WHERE a.organization_id = $1 AND a.at >= $2
          AND a.action NOT IN ('scan.aangevraagd', 'scan.hercontrole', 'actie.bijgewerkt')
          AND a.action NOT LIKE 'auth.%' AND a.action NOT LIKE 'cockpit.%' AND a.action NOT LIKE 'ops.%'
          AND a.action NOT LIKE 'registratie.aangevraagd%' AND a.action <> 'registratie.bestaande_organisatie'
        ORDER BY a.at DESC, a.id DESC LIMIT ${MAX_PER_BRON}`,
      [organizationId, vanaf],
    ),
    many<{
      seq: string;
      at: Date;
      action_key: string;
      door: string | null;
      kind: TaskLogEntry['kind'];
      from_status: TaskStatus | null;
      to_status: TaskStatus | null;
      text: string | null;
    }>(
      p.pool,
      `SELECT l.seq::text, l.at, l.action_key, l.actor_user_id::text AS door, l.kind, l.from_status, l.to_status, l.text
         FROM action_task_log l
        WHERE l.organization_id = $1 AND l.at >= $2
        ORDER BY l.at DESC, l.seq DESC LIMIT ${MAX_PER_BRON}`,
      [organizationId, vanaf],
    ),
    many<{
      domein: string;
      status: string;
      trigger: string;
      hercontrole: boolean;
      created_at: Date;
      started_at: Date | null;
      finished_at: Date | null;
      door: string | null;
      controles: number;
      bevindingen: number;
    }>(
      p.pool,
      `SELECT d.name::text AS domein, s.status, s.trigger, s.check_keys IS NOT NULL AS hercontrole,
              s.created_at, s.started_at, s.finished_at, s.requested_by::text AS door,
              (SELECT count(*)::int FROM check_run c WHERE c.scan_id = s.id) AS controles,
              (SELECT count(*)::int FROM check_run c WHERE c.scan_id = s.id AND c.outcome = 'finding') AS bevindingen
         FROM scan s JOIN domain d ON d.id = s.domain_id
        WHERE d.organization_id = $1 AND COALESCE(s.finished_at, s.started_at, s.created_at) >= $2
        ORDER BY COALESCE(s.finished_at, s.started_at, s.created_at) DESC LIMIT ${MAX_PER_BRON}`,
      [organizationId, vanaf],
    ),
  ]);

  const bronnen: Bron[] = [
    ...audits.map((a) => ({
      at: a.at,
      bron: 1,
      seq: Number(a.seq),
      soort: soortVan(a.action),
      door: a.door,
      tekst: (AUDIT_TEKST[a.action] ?? (() => a.action))(a.detail ?? {})
        .replace(/\s+/g, ' ')
        .trim(),
    })),
    ...taken.map((t) => ({
      at: t.at,
      bron: 2,
      seq: Number(t.seq),
      soort: 'acties' as const,
      door: t.door,
      tekst: `${ACTIONS[t.action_key]?.title ?? 'Actie'}: ${taskLogTekst({ kind: t.kind, fromStatus: t.from_status, toStatus: t.to_status, text: t.text })}`,
    })),
    ...scans.map((sc) => {
      const wat = sc.hercontrole ? 'Hercontrole' : sc.trigger === 'bewaking' ? 'Bewakingsscan' : 'Scan';
      let tekst: string;
      if (sc.status === 'klaar') {
        // Duur niet in de tekst, anders worden gelijke bewakingsscans nooit samengevoegd.
        tekst = `${wat} van ${sc.domein} klaar: ${sc.controles} ${sc.controles === 1 ? 'controle' : 'controles'}, ${sc.bevindingen} ${sc.bevindingen === 1 ? 'bevinding' : 'bevindingen'}`;
        if (sc.started_at && sc.finished_at && !sc.trigger.startsWith('bewaking'))
          tekst += ` (duurde ${duurTekst(sc.finished_at.getTime() - sc.started_at.getTime())})`;
      } else if (sc.status === 'mislukt') tekst = `${wat} van ${sc.domein} mislukt`;
      else if (sc.status === 'bezig') tekst = `${wat} van ${sc.domein} is bezig`;
      else tekst = `${wat} van ${sc.domein} staat klaar`;
      return {
        at: sc.finished_at ?? sc.started_at ?? sc.created_at,
        bron: 0,
        seq: 0,
        soort: 'gevonden' as const,
        door: sc.door,
        tekst,
      };
    }),
  ];

  bronnen.sort((a, b) => b.at.getTime() - a.at.getTime() || b.bron - a.bron || b.seq - a.seq);

  const personen = await wieIsWie(p, organizationId, [...new Set(bronnen.map((b) => b.door).filter((d): d is string => Boolean(d)))]);
  const rijen = bronnen.map(({ at, soort, door, tekst }) => {
    const persoon = door ? personen.get(door) : undefined;
    return {
      at,
      soort,
      tekst,
      wie: persoon ? persoon.naam : door ? 'Onbekende gebruiker' : null,
      wieSoort: (persoon?.soort ?? (door ? 'medewerker' : 'qbicle')) as LogWie,
    };
  });

  const resultaat = filterLogboek(rijen, filter, now);
  const aantal = opts.alles ? resultaat.regels.length : Math.min(Math.max(opts.aantal ?? LOG_PAGINA, LOG_PAGINA), 1000);
  return {
    ...filter,
    regels: resultaat.regels.slice(0, aantal),
    totaal: resultaat.regels.length,
    alles: resultaat.alles,
    meer: resultaat.regels.length > aantal,
    vanaf,
  };
}

/**
 * Filter, zoek, voeg samen en sorteer. Los van de database, zodat het
 * partnerlogboek dezelfde regels kan gebruiken. Invoer: nieuwste eerst.
 */
export function filterLogboek<T extends { at: Date; soort: LogSoort; wie: string | null; wieSoort: LogWie; tekst: string }>(
  rijen: T[],
  f: LogFilter,
  now = new Date(),
): { regels: (T & { aantal: number; eersteAt: Date | null })[]; alles: number } {
  const grens = now.getTime() - f.periode * 86_400_000;
  const plat = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('nl-NL');
  const naald = plat(f.zoek);
  const gefilterd = rijen.filter(
    (r) =>
      (!f.soort || r.soort === f.soort) &&
      (!f.wie || r.wieSoort === f.wie) &&
      (f.periode === 365 || r.at.getTime() >= grens) &&
      (!naald || plat(r.tekst).includes(naald) || plat(r.wie ?? 'qbicle').includes(naald)),
  );
  // Samenvoegen gebeurt altijd op nieuwste-eerst, zodat "x keer, sinds ..." klopt; daarna pas omdraaien.
  const samen = voegSamen(gefilterd);
  return { regels: f.volgorde === 'oud' ? samen.reverse() : samen, alles: voegSamen(rijen).length };
}

/**
 * Namen bij gebruikers: de weergavenaam (anders het e-mailadres). Wie geen lid is
 * van deze organisatie maar via een IT-partner toegang heeft of had, telt als
 * IT-partner en krijgt de naam van dat bedrijf erachter.
 */
async function wieIsWie(p: Platform, organizationId: string, ids: string[]): Promise<Map<string, { naam: string; soort: LogWie }>> {
  const uit = new Map<string, { naam: string; soort: LogWie }>();
  if (!ids.length) return uit;
  const rijen = await many<{ id: string; naam: string; lid: boolean; partner: string | null }>(
    p.pool,
    `SELECT u.id::text, COALESCE(NULLIF(u.display_name, ''), u.email::text) AS naam,
            EXISTS (SELECT 1 FROM membership m WHERE m.user_id = u.id AND m.organization_id = $1) AS lid,
            (SELECT o.name FROM membership m
               JOIN partner_access pa ON pa.partner_org_id = m.organization_id AND pa.client_org_id = $1
               JOIN organization o ON o.id = pa.partner_org_id
              WHERE m.user_id = u.id
              ORDER BY pa.revoked_at IS NULL DESC, pa.created_at DESC LIMIT 1) AS partner
       FROM app_user u WHERE u.id = ANY($2::uuid[])`,
    [organizationId, ids],
  );
  for (const r of rijen) {
    if (!r.lid && r.partner) uit.set(r.id, { naam: `${r.naam} (${r.partner})`, soort: 'partner' });
    else uit.set(r.id, { naam: r.naam, soort: 'medewerker' });
  }
  return uit;
}

/** CSV (puntkomma, zoals Excel in Nederland verwacht) met tijden in Nederlandse tijd. */
export function logboekCsv(l: Logboek): string {
  const cel = (v: string) => (/[";\n\r]/.test(v) || /^[=+\-@]/.test(v) ? `"${v.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : v);
  const fmt = (d: Date) =>
    new Intl.DateTimeFormat('nl-NL', {
      timeZone: 'Europe/Amsterdam',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(d);
  const rol: Record<LogWie, string> = { medewerker: 'Medewerker', partner: 'IT-partner', qbicle: 'Qbicle' };
  const rijen = [['Tijdstip', 'Eerste keer', 'Aantal', 'Soort', 'Wie', 'Rol', 'Wat']];
  for (const r of l.regels) {
    rijen.push([fmt(r.at), r.eersteAt ? fmt(r.eersteAt) : '', String(r.aantal), LOG_SOORT_LABELS[r.soort], r.wie ?? 'Qbicle', rol[r.wieSoort], r.tekst]);
  }
  return '﻿' + rijen.map((r) => r.map(cel).join(';')).join('\r\n') + '\r\n';
}
