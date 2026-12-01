import { FOR_WHO_LABELS, getDashboard, type Dashboard } from './dashboard.ts';
import type { Platform } from './context.ts';
import { many, one } from './db.ts';
import { datalekZichtbaar, nieuweDatalekken } from './datalek.ts';
import { hashToken, looksLikeToken, newToken } from './tokens.ts';

/**
 * Weekmail "Maandag één ding" (productadvies kans 4, akkoord Erik 1-12-2026).
 *
 * Elke maandagochtend één mail per gebruiker: één getal (urgentie), één zin (het ene ding)
 * en één knop. Geen lijst, geen rapport. Wie in meer organisaties eigenaar of beheerder is,
 * krijgt toch één mail: het belangrijkste ding over al zijn organisaties, met één regel
 * dat er elders ook iets klaarstaat.
 *
 * Regels:
 * - Alleen eigenaren en beheerders van klantorganisaties, met de schakelaar weekmail aan.
 * - Eén keer per week, ook bij twee workers of een herstart (weekmail_verzonden).
 * - "Niet gecontroleerd" is nooit "in orde": onbevestigd of nog geen scan wordt het ene ding.
 * - "Alles in orde" sturen we alleen de eerste maandag van de maand, anders is het ruis.
 * - Afmelden met één klik (link in de mail en List-Unsubscribe), zonder in te loggen.
 */

/** Wat de weekmail van het platform nodig heeft (de worker heeft geen betaalprovider e.d.). */
export type WeekmailPlatform = Pick<Platform, 'pool' | 'mailer' | 'config'>;

const TZ = 'Europe/Amsterdam';
/** Vanaf dit uur (Nederlandse tijd) op maandag gaat de weekmail uit. */
export const WEEKMAIL_UUR = 7;
/** Zo lang werkt de afmeldlink uit een mail. */
export const AFMELD_DAGEN = 90;

export function weekmailAan(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.QBICLE_WEEKMAIL ?? 'aan').trim().toLowerCase() !== 'uit';
}

function delen(now: Date): { jaar: number; maand: number; dag: number; weekdag: string; uur: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  return { jaar: Number(p.year), maand: Number(p.month), dag: Number(p.day), weekdag: String(p.weekday), uur: Number(p.hour) };
}

/** De maandag (YYYY-MM-DD, Nederlandse tijd) van de week waarin `now` valt. */
export function maandagVan(now: Date): string {
  const d = delen(now);
  const index = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(d.weekdag);
  const utc = new Date(Date.UTC(d.jaar, d.maand - 1, d.dag - index));
  return utc.toISOString().slice(0, 10);
}

/** Is het nu maandag na 07:00 (Nederlandse tijd)? Dan mag de weekmail uit. */
export function isWeekmailMoment(now: Date): boolean {
  const d = delen(now);
  return d.weekdag === 'Mon' && d.uur >= WEEKMAIL_UUR;
}

/** Eerste maandag van de maand: dan sturen we ook "alles in orde". */
export function isEersteMaandag(now: Date): boolean {
  return delen(now).dag <= 7;
}

export type DingSoort = 'actie' | 'datalek' | 'bevestigen' | 'domein-toevoegen' | 'eerste-scan' | 'in-orde';

export interface EenDing {
  soort: DingSoort;
  /** Actiesleutel bij soort 'actie'. */
  actie?: string;
  organisatieId: string;
  organisatie: string;
  /** Het ene getal. null = nog niet gecontroleerd (dan tonen we geen getal, want 0 zou "in orde" lijken). */
  urgentie: number | null;
  /** Urgentie een week eerder, voor "was 70". */
  urgentieVorige: number | null;
  /** De ene zin: wat je deze week doet. */
  zin: string;
  /** Korter onderwerp als de zin te lang is voor een inbox. Zonder: de zin. */
  onderwerp?: string;
  /** Eén korte uitleg waarom. */
  waarom: string;
  voorWie: string | null;
  knop: { tekst: string; pad: string };
  /** Om organisaties te vergelijken: hoger = belangrijker. */
  gewicht: number;
}

export interface DingInput {
  organisatieId: string;
  organisatie: string;
  dashboard: Pick<Dashboard, 'hasData' | 'urgency' | 'urgencyBefore' | 'level' | 'actions' | 'domains' | 'lastScanAt'>;
  /** Acties die de klant al afvinkte of uitstelde: die zijn niet "het ding" van deze week. */
  alOpgepakt: ReadonlySet<string>;
  /** Alleen gevuld als de datalekcheck aan staat. */
  datalek?: { adressen: number; inlog: boolean } | null;
}

/**
 * Kiest het ene ding voor één organisatie. Volgorde:
 *  1. een zware actie (crit)
 *  2. een nieuw datalek met inloggegevens, dan een zonder
 *  3. de zwaarste andere actie die nog niet is opgepakt
 *  4. geen domein, of een domein dat nog niet bevestigd is (anders kunnen we niets controleren)
 *  5. nog geen scan
 *  6. alles in orde
 */
export function kiesEenDing(i: DingInput): EenDing {
  const base = `/o/${i.organisatieId}`;
  const d = i.dashboard;
  const gescand = Boolean(d.lastScanAt);
  const urgentie = gescand ? d.urgency : null;
  const algemeen = { organisatieId: i.organisatieId, organisatie: i.organisatie, urgentie, urgentieVorige: gescand ? d.urgencyBefore : null };
  const open = d.actions.filter((a) => !i.alOpgepakt.has(a.key) && a.level !== 'info');
  const top = open[0];
  const actieDing = (a: NonNullable<typeof top>, gewicht: number): EenDing => ({
    ...algemeen,
    soort: 'actie',
    actie: a.key,
    zin: a.title,
    waarom: eersteZin(a.why),
    voorWie: FOR_WHO_LABELS[a.forWho] ?? null,
    knop: { tekst: 'Bekijk wat je moet doen', pad: a.assets[0] ? `${base}/assets/${a.assets[0].id}?uitleg=${encodeURIComponent(a.key)}#uitleg` : `${base}/acties#actie-${a.key}` },
    gewicht,
  });

  if (top && top.level === 'crit') return actieDing(top, 100 + top.weight / 100);
  if (i.datalek && i.datalek.adressen > 0) {
    const n = i.datalek.adressen;
    const wie = n === 1 ? 'Eén zakelijk mailadres' : `${n} zakelijke mailadressen`;
    return {
      ...algemeen,
      soort: 'datalek',
      onderwerp: `${n === 1 ? 'Eén mailadres' : `${n} mailadressen`} in een nieuw datalek`,
      zin: i.datalek.inlog
        ? `${wie} ${n === 1 ? 'staat' : 'staan'} in een nieuw bekend datalek met wachtwoorden: laat ${n === 1 ? 'dat wachtwoord' : 'die wachtwoorden'} wijzigen.`
        : `${wie} ${n === 1 ? 'staat' : 'staan'} in een nieuw bekend datalek.`,
      waarom: i.datalek.inlog
        ? 'Criminelen proberen gelekte wachtwoorden ook op andere diensten, zoals je mail. Een nieuw wachtwoord en tweestapsverificatie sluiten die deur.'
        : 'Er lekten geen wachtwoorden, maar verwacht wel meer phishing op die adressen.',
      voorWie: 'Voor jezelf',
      knop: { tekst: 'Bekijk welke adressen', pad: `${base}/datalekken` },
      gewicht: i.datalek.inlog ? 90 : 70,
    };
  }
  if (top) return actieDing(top, (top.level === 'warn' ? 60 : 30) + top.weight / 100);
  if (d.domains.total === 0) {
    return {
      ...algemeen,
      soort: 'domein-toevoegen',
      zin: 'Voeg je domein toe, dan kijken we deze week voor het eerst mee.',
      waarom: 'Zonder domein kunnen we niets controleren. Dat is iets anders dan "in orde".',
      voorWie: 'Voor jezelf',
      knop: { tekst: 'Domein toevoegen', pad: `${base}/domeinen` },
      gewicht: 50,
    };
  }
  if (d.domains.verified === 0 || d.domains.onbevestigd.length > 0) {
    const naam = d.domains.onbevestigd[0] ?? d.domains.namen[0] ?? 'je domein';
    return {
      ...algemeen,
      soort: 'bevestigen',
      onderwerp: `Bevestig ${naam}`,
      zin: `Bevestig dat ${naam} van jullie is, dan controleren we het elke week.`,
      waarom: 'Een domein dat niet bevestigd is, controleren we niet. Niet gecontroleerd is niet hetzelfde als in orde.',
      voorWie: 'Voor jezelf of je IT-partner',
      knop: { tekst: 'Domein bevestigen', pad: `${base}/domeinen` },
      gewicht: d.domains.verified === 0 ? 50 : 45,
    };
  }
  if (!gescand) {
    return {
      ...algemeen,
      soort: 'eerste-scan',
      zin: 'De eerste controle loopt nog. Je hoeft deze week niets te doen.',
      waarom: 'Zodra de controle klaar is, krijg je een aparte mail met wat we vonden.',
      voorWie: null,
      knop: { tekst: 'Bekijk het overzicht', pad: `${base}/overzicht` },
      gewicht: 10,
    };
  }
  return {
    ...algemeen,
    soort: 'in-orde',
    zin: 'Deze week hoef je niets te doen. Wij blijven elke dag meekijken.',
    waarom: 'We vonden niets dat je nu moet oppakken.',
    voorWie: null,
    knop: { tekst: 'Bekijk het overzicht', pad: `${base}/overzicht` },
    gewicht: 0,
  };
}

function eersteZin(t: string): string {
  const m = /^.*?[.!?](\s|$)/.exec(t.trim());
  return (m ? m[0] : t).trim();
}

export interface WeekmailTekst {
  subject: string;
  text: string;
  html: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function trend(nu: number | null, vorige: number | null): string {
  if (nu === null || vorige === null || nu === vorige) return '';
  return nu < vorige ? `, was ${vorige}: beter` : `, was ${vorige}`;
}

/**
 * Bouwt de mail. Platte tekst en eenvoudige HTML met dezelfde inhoud: geen afbeeldingen,
 * geen tracking, één knop. Het onderwerp is de zin zelf, zodat je het ene ding al in je inbox ziet.
 */
export function bouwWeekmail(ding: EenDing, o: { appOrigin: string; afmeldUrl: string; elders?: number }): WeekmailTekst {
  const knopUrl = `${o.appOrigin}${ding.knop.pad}`;
  const getal = ding.urgentie === null ? 'Nog niet gecontroleerd' : `Urgentie ${ding.urgentie} van 100${trend(ding.urgentie, ding.urgentieVorige)}`;
  const subject = ding.soort === 'in-orde' ? `Maandag één ding: niets te doen voor ${ding.organisatie}` : `Maandag één ding: ${(ding.onderwerp ?? ding.zin).replace(/[.:]\s*$/, '')}`;
  const elders = o.elders ? `Bij ${o.elders === 1 ? 'één andere organisatie' : `${o.elders} andere organisaties`} staat ook iets klaar. Je ziet het als je inlogt.` : '';
  const voet =
    `Je krijgt deze mail elke maandag omdat je eigenaar of beheerder bent bij ${ding.organisatie} in Qbicle.`;
  const text = [
    `${ding.organisatie} · ${getal}`,
    '',
    ding.zin,
    ding.waarom,
    ding.voorWie ? `${ding.voorWie}.` : '',
    '',
    `${ding.knop.tekst}:`,
    knopUrl,
    elders ? `\n${elders}` : '',
    '',
    '--',
    voet,
    `Geen weekmail meer? Afmelden: ${o.afmeldUrl}`,
    'Qbicle is een handelsnaam van Nexpitch BV.',
  ]
    .filter((r, idx, all) => !(r === '' && all[idx - 1] === ''))
    .join('\n');

  const kleur = ding.urgentie === null ? '#4A6472' : ding.urgentie >= 75 ? '#B42318' : ding.urgentie >= 50 ? '#B54708' : ding.urgentie >= 25 ? '#8A6100' : '#19736E';
  const html = `<!doctype html>
<html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#EEF4F3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0B2A3B;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF4F3;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border-radius:12px;border:1px solid #D9E5E3;">
<tr><td style="padding:24px 28px 0 28px;font-size:13px;color:#4A6472;">Qbicle · Maandag één ding · ${esc(ding.organisatie)}</td></tr>
<tr><td style="padding:20px 28px 0 28px;">
  ${ding.urgentie === null
    ? `<div style="font-size:15px;font-weight:600;color:${kleur};">Nog niet gecontroleerd</div>`
    : `<div style="font-size:44px;line-height:1;font-weight:700;color:${kleur};">${ding.urgentie}<span style="font-size:16px;font-weight:500;color:#4A6472;"> / 100 urgentie${esc(trend(ding.urgentie, ding.urgentieVorige))}</span></div>`}
</td></tr>
<tr><td style="padding:20px 28px 0 28px;font-size:19px;line-height:1.4;font-weight:600;">${esc(ding.zin)}</td></tr>
<tr><td style="padding:8px 28px 0 28px;font-size:15px;line-height:1.5;color:#4A6472;">${esc(ding.waarom)}${ding.voorWie ? ` <span style="white-space:nowrap;">${esc(ding.voorWie)}.</span>` : ''}</td></tr>
<tr><td style="padding:24px 28px 28px 28px;">
  <a href="${esc(knopUrl)}" style="display:inline-block;background:#034D6C;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:8px;">${esc(ding.knop.tekst)}</a>
  ${elders ? `<p style="margin:18px 0 0 0;font-size:14px;color:#4A6472;">${esc(elders)}</p>` : ''}
</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;"><tr><td style="padding:16px 28px;font-size:12px;line-height:1.5;color:#4A6472;">
${esc(voet)}<br><a href="${esc(o.afmeldUrl)}" style="color:#19736E;">Geen weekmail meer</a> · Qbicle is een handelsnaam van Nexpitch BV.
</td></tr></table>
</td></tr></table>
</body></html>`;
  return { subject, text, html };
}

interface Ontvanger {
  user_id: string;
  email: string;
}

export interface WeekmailRonde {
  overgeslagen?: 'geen-moment' | 'uit';
  verstuurd: number;
  mislukt: number;
  stil: number;
}

/**
 * Stuurt de weekmail van deze week aan iedereen die hem nog niet kreeg. Veilig om vaak aan te
 * roepen: buiten maandag na 07:00 doet hij niets, en per gebruiker per week maar één keer.
 */
export async function verstuurWeekmails(
  p: WeekmailPlatform,
  opts: { now?: Date; forceer?: boolean; max?: number; log?: (m: string) => void; env?: NodeJS.ProcessEnv } = {},
): Promise<WeekmailRonde> {
  const now = opts.now ?? new Date();
  const env = opts.env ?? process.env;
  if (!weekmailAan(env)) return { overgeslagen: 'uit', verstuurd: 0, mislukt: 0, stil: 0 };
  if (!opts.forceer && !isWeekmailMoment(now)) return { overgeslagen: 'geen-moment', verstuurd: 0, mislukt: 0, stil: 0 };
  const week = maandagVan(now);
  const ontvangers = await many<Ontvanger>(
    p.pool,
    `SELECT u.id AS user_id, u.email::text AS email FROM app_user u
      WHERE u.weekmail
        AND EXISTS (SELECT 1 FROM membership m JOIN organization o ON o.id = m.organization_id
                     WHERE m.user_id = u.id AND m.role IN ('eigenaar', 'beheerder') AND o.kind = 'klant')
        AND NOT EXISTS (SELECT 1 FROM weekmail_verzonden w WHERE w.user_id = u.id AND w.week = $1::date)
      ORDER BY u.email LIMIT $2`,
    [week, opts.max ?? 500],
  );
  const ronde: WeekmailRonde = { verstuurd: 0, mislukt: 0, stil: 0 };
  const sinds = new Date(now.getTime() - 7 * 86_400_000);
  for (const o of ontvangers) {
    try {
      const r = await weekmailVoor(p, o, { now, week, sinds, env });
      ronde[r]++;
    } catch (err) {
      ronde.mislukt++;
      opts.log?.(`Weekmail voor een gebruiker mislukt: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return ronde;
}

async function weekmailVoor(
  p: WeekmailPlatform,
  o: Ontvanger,
  c: { now: Date; week: string; sinds: Date; env: NodeJS.ProcessEnv },
): Promise<'verstuurd' | 'mislukt' | 'stil'> {
  const orgs = await many<{ id: string; name: string }>(
    p.pool,
    `SELECT o.id, o.name FROM membership m JOIN organization o ON o.id = m.organization_id
      WHERE m.user_id = $1 AND m.role IN ('eigenaar', 'beheerder') AND o.kind = 'klant' ORDER BY o.name`,
    [o.user_id],
  );
  const dingen: EenDing[] = [];
  for (const org of orgs) dingen.push(await dingVoorOrganisatie(p, o.user_id, org, c));
  if (!dingen.length) return 'stil';
  dingen.sort((a, b) => b.gewicht - a.gewicht);
  const ding = dingen[0]!;
  // "Alles in orde" alleen de eerste maandag van de maand.
  if (ding.soort === 'in-orde' && !isEersteMaandag(c.now)) {
    await p.pool.query(
      `INSERT INTO weekmail_verzonden (user_id, week, organization_id, soort, urgentie) VALUES ($1, $2, $3, 'stil', $4) ON CONFLICT DO NOTHING`,
      [o.user_id, c.week, ding.organisatieId, ding.urgentie],
    );
    return 'stil';
  }
  // Eerst vastleggen, dan versturen: zo gaat er nooit twee keer een mail uit voor dezelfde week.
  const claim = await one<{ ok: boolean }>(
    p.pool,
    `INSERT INTO weekmail_verzonden (user_id, week, organization_id, soort, urgentie) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT DO NOTHING RETURNING true AS ok`,
    [o.user_id, c.week, ding.organisatieId, ding.actie ?? ding.soort, ding.urgentie],
  );
  if (!claim) return 'stil';
  const afmeldUrl = await maakAfmeldUrl(p, o.user_id);
  const elders = dingen.slice(1).filter((x) => x.soort !== 'in-orde' && x.soort !== 'eerste-scan').length;
  const mail = bouwWeekmail(ding, { appOrigin: p.config.appOrigin, afmeldUrl, elders });
  try {
    await p.mailer.send({
      to: o.email,
      ...mail,
      tag: 'qbicle-weekmail',
      // RFC 8058: afmelden met één klik vanuit Gmail, Outlook en Apple Mail.
      headers: { 'List-Unsubscribe': `<${afmeldUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    });
    await p.pool.query('UPDATE weekmail_verzonden SET verstuurd_at = now() WHERE user_id = $1 AND week = $2', [o.user_id, c.week]);
    return 'verstuurd';
  } catch (err) {
    await p.pool.query('UPDATE weekmail_verzonden SET fout = $3 WHERE user_id = $1 AND week = $2', [o.user_id, c.week, (err instanceof Error ? err.message : String(err)).slice(0, 500)]);
    return 'mislukt';
  }
}

async function dingVoorOrganisatie(p: WeekmailPlatform, userId: string, org: { id: string; name: string }, c: { now: Date; sinds: Date; env: NodeJS.ProcessEnv }): Promise<EenDing> {
  const dashboard = await getDashboard(p, userId, org.id, c.now);
  const opgepakt = await many<{ action_key: string }>(
    p.pool,
    `SELECT action_key FROM action_task WHERE organization_id = $1 AND status IN ('gedaan', 'bevestigd', 'genegeerd')`,
    [org.id],
  );
  const datalek = (await datalekZichtbaar(p.pool, org.id, c.env)) ? await nieuweDatalekken(p.pool, org.id, c.sinds) : null;
  return kiesEenDing({ organisatieId: org.id, organisatie: org.name, dashboard, alOpgepakt: new Set(opgepakt.map((x) => x.action_key)), datalek });
}

/** Nieuwe afmeldcode voor deze mail. Alleen de hash gaat de database in. */
async function maakAfmeldUrl(p: WeekmailPlatform, userId: string): Promise<string> {
  const t = newToken('weekmail');
  await p.pool.query('INSERT INTO weekmail_afmeldcode (hash, user_id) VALUES ($1, $2)', [t.hash, userId]);
  await p.pool.query(`DELETE FROM weekmail_afmeldcode WHERE user_id = $1 AND aangemaakt_at < now() - make_interval(days => $2)`, [userId, AFMELD_DAGEN]);
  return `${p.config.appOrigin}/weekmail/afmelden/${t.token}`;
}

/** Afmelden zonder inloggen. Geeft het (deels verborgen) adres terug, of null als de code niet (meer) werkt. */
export async function weekmailAfmelden(p: Pick<Platform, 'pool'>, token: string): Promise<{ adres: string } | null> {
  if (!looksLikeToken('weekmail', token)) return null;
  const r = await one<{ email: string }>(
    p.pool,
    `UPDATE app_user u SET weekmail = false FROM weekmail_afmeldcode c
      WHERE c.hash = $1 AND c.user_id = u.id AND c.aangemaakt_at > now() - make_interval(days => $2)
      RETURNING u.email::text AS email`,
    [hashToken(token), AFMELD_DAGEN],
  );
  return r ? { adres: verbergAdres(r.email) } : null;
}

/** j***@voorbeeld.nl: genoeg om te herkennen, niet genoeg om te oogsten. */
export function verbergAdres(email: string): string {
  const [lokaal = '', domein = ''] = email.split('@');
  return `${lokaal.slice(0, 1)}***@${domein}`;
}

export async function setWeekmail(p: Pick<Platform, 'pool'>, userId: string, aan: boolean): Promise<void> {
  await p.pool.query('UPDATE app_user SET weekmail = $2 WHERE id = $1', [userId, aan]);
}
