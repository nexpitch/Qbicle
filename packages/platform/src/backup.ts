import type { Platform } from './context.ts';
import { many, one, type Queryable } from './db.ts';
import { ontvangstAan, ontvangstAdres, registreerVerwerker, type VerwerkResultaat } from './ontvangst.ts';
import { authorize } from './organizations.ts';

/**
 * Back-up-bewijs (marktdienst 2, akkoord Erik 1-12-2026): van een vinkje dat de klant zelf zet
 * naar "Gecontroleerd door Qbicle". Uitgeklede versie van wat Backup Radar voor MSP's doet.
 *
 * Hoe: de klant of IT-partner laat de meldingen van het back-uppakket (ook) naar een eigen adres
 * bij Qbicle sturen (backup-<token>@rapport.qbicle.nl, gedeeld ontvangstsysteem met "Mail namens jou").
 * Wij halen uit elke mail alleen: welk pakket, welke taak, en of het gelukt is. We bewaren het
 * onderwerp (max. 200 tekens) en die status. Nooit de tekst, nooit bijlagen.
 *
 * Eerlijk: een geslaagde-melding bewijst dat het pakket meldde dat de back-up lukte. Niet dat
 * terugzetten werkt. Geen mails = "niet gecontroleerd", nooit "in orde".
 *
 * Vlag QBICLE_BACKUP, standaard uit:
 *   QBICLE_BACKUP=aan                  voor iedereen
 *   QBICLE_BACKUP=<org-id>,<org-id>    alleen deze organisaties (bèta)
 */
export function backupAan(organizationId?: string | null, env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.QBICLE_BACKUP ?? '').trim();
  if (!v || v === 'uit') return false;
  if (v === 'aan') return true;
  if (!organizationId) return false;
  return v.split(',').map((x) => x.trim()).includes(organizationId);
}

export type BackupStatus = 'geslaagd' | 'waarschuwing' | 'mislukt' | 'onbekend';

export const BACKUP_PAKKETTEN = {
  veeam: 'Veeam',
  acronis: 'Acronis',
  synology: 'Synology',
  qnap: 'QNAP',
  msp360: 'MSP360',
  overig: 'Back-uppakket',
} as const;
export type BackupPakket = keyof typeof BACKUP_PAKKETTEN;

export interface Herkenning {
  pakket: BackupPakket;
  status: BackupStatus;
  /** Naam van de back-uptaak, zodat we per taak kunnen zeggen wanneer hij voor het laatst lukte. */
  taak: string;
}

/** Wat we uit het gedeelde ontvangstsysteem krijgen (packages/ontvangst). Alleen deze velden gebruiken we. */
export interface BackupBericht {
  berichtId: string;
  organisatieId: string;
  van: string;
  onderwerp: string;
  tekst: string;
  datum: Date;
}

const ONDERWERP_MAX = 200;
const TAAK_MAX = 80;

// Woorden per status, Engels en Nederlands. Volgorde telt: mislukt gaat voor waarschuwing gaat voor geslaagd.
const MISLUKT = /\b(failed|failure|error|errors|unsuccessful|not completed|did not complete|mislukt|fout|niet voltooid|niet gelukt|kon niet)\b/i;
const WAARSCHUWING = /\b(warning|warnings|with warnings|partially|partial|partly|waarschuwing|waarschuwingen|gedeeltelijk)\b/i;
const GESLAAGD = /\b(success|successful|successfully|succeeded|completed|complete|finished|done|geslaagd|gelukt|voltooid|succesvol|afgerond)\b/i;

function schoon(s: string): string {
  return s.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function kort(s: string, max: number): string {
  const t = schoon(s);
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Status uit een stukje tekst. Tellers als "0 failed" of "Errors: 0" tellen niet als fout. */
export function statusUit(tekst: string): BackupStatus {
  const t = tekst
    .replace(/\b(errors?|failed|failures?|warnings?|fouten|mislukt|waarschuwingen)\s*[:=]?\s*0\b/gi, ' ')
    .replace(/\b0\s+(errors?|failed|failures?|warnings?|fouten|mislukt|waarschuwingen)\b/gi, ' ');
  if (MISLUKT.test(t)) return 'mislukt';
  if (WAARSCHUWING.test(t)) return 'waarschuwing';
  if (GESLAAGD.test(t)) return 'geslaagd';
  return 'onbekend';
}

/** Taaknaam uit een onderwerp: statuswoorden, haakjes met tellers en de pakketnaam eraf. */
export function taakUit(onderwerp: string, pakket: BackupPakket): string {
  let t = schoon(onderwerp)
    .replace(/^((re|fw|fwd|tr|doorst)\s*:\s*)+/i, '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\((\d+\s*(vms?|machines?|objects?|items?|servers?|computers?|apparaten)[^)]*)\)/gi, ' ')
    .replace(/\b(veeam|acronis( cyber protect(ion)?)?|synology|hyper backup|active backup( for business)?|qnap|hybrid backup sync|hbs|msp360|cloudberry)\b/gi, ' ')
    .replace(/\b(backup|back-up|back up|job|task|plan|taak|back-uptaak|back-upplan|back-upjob|activity|activiteit)\b/gi, ' ')
    .replace(new RegExp(MISLUKT.source, 'gi'), ' ')
    .replace(new RegExp(WAARSCHUWING.source, 'gi'), ' ')
    .replace(new RegExp(GESLAAGD.source, 'gi'), ' ')
    .replace(/\b(has|have|been|was|is|with|met|op|on|of|van|de|het|the|for|voor|status|result|resultaat|report|rapport)\b/gi, ' ')
    .replace(/\b\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}\b/g, ' ')
    .replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, ' ')
    .replace(/["'“”‘’]/g, '')
    .replace(/\s*[-:|–—,.!]+\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t) t = BACKUP_PAKKETTEN[pakket];
  return kort(t, TAAK_MAX);
}

function pakketUit(van: string, onderwerp: string, tekst: string): BackupPakket {
  const alles = `${van} ${onderwerp} ${tekst.slice(0, 4000)}`;
  if (/veeam/i.test(alles)) return 'veeam';
  if (/acronis/i.test(alles)) return 'acronis';
  if (/synology|hyper backup|active backup/i.test(alles)) return 'synology';
  if (/qnap|hybrid backup sync|\bhbs\b/i.test(alles)) return 'qnap';
  if (/msp360|cloudberry/i.test(alles)) return 'msp360';
  return 'overig';
}

/**
 * Herkent een back-upmail. Vooral het onderwerp telt: daarin zetten de pakketten de uitkomst.
 * De tekst gebruiken we alleen om het pakket te herkennen, en voor de status als het onderwerp
 * er niets over zegt. Een mail die we niet herkennen krijgt status "onbekend": die tonen we als
 * "niet herkend", nooit als geslaagd.
 *
 * De patronen volgen de bekende formaten van Veeam ("[Success] Taak"), Acronis ("Backup succeeded"),
 * Synology ("... is voltooid" / "has completed"), QNAP HBS en MSP360 ("completed successfully").
 * Ze moeten in de bèta getoetst worden aan echte mails (docs/backup-bewijs.md).
 */
export function herkenBackupMail(m: { van: string; onderwerp: string; tekst: string }): Herkenning {
  const onderwerp = schoon(m.onderwerp ?? '');
  const pakket = pakketUit(m.van ?? '', onderwerp, m.tekst ?? '');
  let status: BackupStatus = 'onbekend';

  // Veeam: "[Success] Naam (3 VMs)", "[Warning] ...", "[Failed] ...".
  const veeam = /\[(success|warning|failed|error)\]/i.exec(onderwerp);
  if (veeam) {
    const w = veeam[1]!.toLowerCase();
    status = w === 'success' ? 'geslaagd' : w === 'warning' ? 'waarschuwing' : 'mislukt';
  } else {
    status = statusUit(onderwerp);
  }
  if (status === 'onbekend' && pakket !== 'overig') {
    // Onderwerp zegt niets ("Back-uprapport"): kijk naar het begin van de tekst.
    status = statusUit((m.tekst ?? '').slice(0, 600));
  }
  return { pakket, status, taak: taakUit(onderwerp, pakket) };
}

/** Alleen dit gaat de database in. */
export async function bewaarBackupMelding(q: Queryable, b: BackupBericht, ontvangen = new Date()): Promise<{ status: 'verwerkt' | 'genegeerd'; reden?: string; herkenning?: Herkenning }> {
  if (!backupAan(b.organisatieId)) return { status: 'genegeerd', reden: 'back-up-bewijs staat uit' };
  const h = herkenBackupMail(b);
  // Een datum in de toekomst (verkeerde klok) of van lang geleden telt als ontvangstmoment.
  const d = b.datum instanceof Date && !Number.isNaN(b.datum.getTime()) ? b.datum : ontvangen;
  const op = d.getTime() > ontvangen.getTime() + 3_600_000 || d.getTime() < ontvangen.getTime() - 30 * 86_400_000 ? ontvangen : d;
  const r = await q.query(
    `INSERT INTO backup_melding (organization_id, bericht_id, pakket, taak, status, onderwerp, gemeld_op)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (organization_id, bericht_id) DO NOTHING`,
    [b.organisatieId, b.berichtId.slice(0, 300), h.pakket, h.taak, h.status, kort(b.onderwerp ?? '', ONDERWERP_MAX), op],
  );
  if (!r.rowCount) return { status: 'genegeerd', reden: 'al ontvangen', herkenning: h };
  await ruimOp(q, b.organisatieId, ontvangen);
  return { status: 'verwerkt', herkenning: h };
}

/** Bewaartermijn: 90 dagen. Genoeg voor "laatste geslaagde" en het verloop; meer hoeven we niet te weten. */
export const BEWAAR_DAGEN = 90;

async function ruimOp(q: Queryable, organizationId: string, now: Date): Promise<void> {
  await q.query(`DELETE FROM backup_melding WHERE organization_id = $1 AND gemeld_op < $2::timestamptz - make_interval(days => $3)`, [
    organizationId,
    now,
    BEWAAR_DAGEN,
  ]);
}

// ---------------------------------------------------------------------------------------------
// Oordeel: één getal, één zin, één knop.

export type BackupNiveau = 'ok' | 'warn' | 'crit' | 'unk';

export interface BackupMelding {
  pakket: BackupPakket;
  taak: string;
  status: BackupStatus;
  onderwerp: string;
  gemeldOp: Date;
}

export interface TaakStand {
  taak: string;
  pakket: BackupPakket;
  niveau: BackupNiveau;
  laatsteGeslaagd: Date | null;
  laatsteMelding: BackupMelding;
  /** Hoe vaak deze taak normaal lukt (mediaan tussen geslaagde back-ups), in uren. Null = nog te weinig gezien. */
  ritmeUur: number | null;
  zin: string;
}

export interface BackupOordeel {
  niveau: BackupNiveau;
  /** Het ene getal, bijv. "9 uur" of "4 dagen". */
  getal: string;
  eenheid: string;
  label: string;
  zin: string;
  /** Laatste geslaagde back-up over alle taken: de oudste "laatste geslaagde", zodat het getal nooit te mooi is. */
  laatsteGeslaagd: Date | null;
  laatsteMelding: Date | null;
  taken: TaakStand[];
  nietHerkend: number;
  gecontroleerd: boolean;
}

/** Taken die we 30 dagen niet zagen tellen niet meer mee (hernoemd of opgeheven). */
const TAAK_VERVALT_DAGEN = 30;
const UUR = 3_600_000;

/** Duur in gewone taal: "40 minuten", "9 uur", "4 dagen". */
export function duur(ms: number): { getal: string; eenheid: string; tekst: string } {
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 60) {
    const n = Math.max(1, min);
    return { getal: String(n), eenheid: n === 1 ? 'minuut' : 'minuten', tekst: `${n} ${n === 1 ? 'minuut' : 'minuten'}` };
  }
  const uur = Math.floor(min / 60);
  if (uur < 48) return { getal: String(uur), eenheid: 'uur', tekst: `${uur} uur` };
  const dagen = Math.floor(uur / 24);
  return { getal: String(dagen), eenheid: 'dagen', tekst: `${dagen} dagen` };
}

function mediaan(xs: number[]): number | null {
  if (xs.length < 3) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

/**
 * Wanneer is een taak te laat? Standaard dagelijkse back-up: na 36 uur "let op", na 72 uur rood.
 * Lukt een taak normaal maar één keer per week, dan rekenen we met dat ritme (slimme standaard,
 * geen instelling): let op na 1,5 keer het ritme, rood na 3 keer, maximaal 8 dagen ritme.
 */
export function termijnen(ritmeUur: number | null): { letOp: number; rood: number } {
  const r = Math.min(Math.max(ritmeUur ?? 24, 24), 8 * 24);
  return { letOp: Math.max(36, r * 1.5), rood: Math.max(72, r * 3) };
}

const ERNST: Record<BackupNiveau, number> = { crit: 3, warn: 2, unk: 1, ok: 0 };

export function beoordeelTaak(meldingen: BackupMelding[], now: Date): TaakStand {
  const m = [...meldingen].sort((a, b) => b.gemeldOp.getTime() - a.gemeldOp.getTime());
  const laatste = m[0]!;
  const geslaagd = m.filter((x) => x.status === 'geslaagd' || x.status === 'waarschuwing');
  const laatsteGeslaagd = geslaagd[0]?.gemeldOp ?? null;
  const gaten: number[] = [];
  for (let i = 0; i + 1 < geslaagd.length && gaten.length < 10; i++) gaten.push((geslaagd[i]!.gemeldOp.getTime() - geslaagd[i + 1]!.gemeldOp.getTime()) / UUR);
  // Twee meldingen binnen 2 uur (bijv. dubbel doorgestuurd) zeggen niets over het ritme.
  const ritmeUur = mediaan(gaten.filter((g) => g >= 2));
  const t = termijnen(ritmeUur);
  const naam = laatste.taak;
  let niveau: BackupNiveau;
  let zin: string;
  if (!laatsteGeslaagd) {
    niveau = 'crit';
    zin = `Nog geen melding van een geslaagde back-up van ${naam}.`;
  } else {
    const sinds = (now.getTime() - laatsteGeslaagd.getTime()) / UUR;
    const d = duur(now.getTime() - laatsteGeslaagd.getTime()).tekst;
    if (sinds > t.rood) {
      niveau = 'crit';
      zin = `Al ${d} geen melding van een geslaagde back-up van ${naam}.`;
    } else if (sinds > t.letOp) {
      niveau = 'warn';
      zin = `${d} geen melding van een geslaagde back-up van ${naam}. Normaal komt die vaker.`;
    } else if (laatste.status === 'mislukt') {
      niveau = 'warn';
      zin = `De laatste poging van ${naam} mislukte. De back-up van ${d} geleden is volgens de melding wel gelukt.`;
    } else if (geslaagd[0]!.status === 'waarschuwing') {
      niveau = 'warn';
      zin = `${naam} lukte ${d} geleden, maar met een waarschuwing. Laat je IT-partner kijken wat er overgeslagen is.`;
    } else {
      niveau = 'ok';
      zin = `${naam} lukte ${d} geleden.`;
    }
  }
  return { taak: naam, pakket: laatste.pakket, niveau, laatsteGeslaagd, laatsteMelding: laatste, ritmeUur, zin };
}

/** Het oordeel over alle taken samen. Zuivere functie, zodat de regels los te testen zijn. */
export function beoordeelBackups(meldingen: BackupMelding[], now = new Date()): BackupOordeel {
  const grens = now.getTime() - TAAK_VERVALT_DAGEN * 86_400_000;
  const recent = meldingen.filter((m) => m.gemeldOp.getTime() >= grens);
  const herkend = recent.filter((m) => m.status !== 'onbekend');
  const nietHerkend = recent.length - herkend.length;
  const laatsteMelding = recent.reduce<Date | null>((a, m) => (!a || m.gemeldOp > a ? m.gemeldOp : a), null);

  if (!herkend.length) {
    return {
      niveau: 'unk',
      getal: '–',
      eenheid: 'niet gecontroleerd',
      label: 'Niet gecontroleerd',
      zin: nietHerkend
        ? `We kregen ${nietHerkend === 1 ? 'één mail' : `${nietHerkend} mails`}, maar herkenden er geen back-upmelding in. Niet gecontroleerd is niet hetzelfde als in orde.`
        : 'We hebben nog geen back-upmails ontvangen. Niet gecontroleerd is niet hetzelfde als in orde.',
      laatsteGeslaagd: null,
      laatsteMelding,
      taken: [],
      nietHerkend,
      gecontroleerd: false,
    };
  }

  const perTaak = new Map<string, BackupMelding[]>();
  for (const m of herkend) {
    const k = `${m.pakket}\u0000${m.taak.toLowerCase()}`;
    perTaak.set(k, [...(perTaak.get(k) ?? []), m]);
  }
  const taken = [...perTaak.values()].map((ms) => beoordeelTaak(ms, now)).sort((a, b) => ERNST[b.niveau] - ERNST[a.niveau] || a.taak.localeCompare(b.taak, 'nl'));
  const ergste = taken[0]!;
  const metGeslaagd = taken.filter((t) => t.laatsteGeslaagd);
  const oudsteGeslaagd = metGeslaagd.length === taken.length ? metGeslaagd.reduce((a, t) => (t.laatsteGeslaagd! < a ? t.laatsteGeslaagd! : a), metGeslaagd[0]!.laatsteGeslaagd!) : null;

  const basis = { laatsteMelding, taken, nietHerkend, gecontroleerd: true };
  if (ergste.niveau === 'crit') {
    const sinds = ergste.laatsteGeslaagd ? duur(now.getTime() - ergste.laatsteGeslaagd.getTime()) : null;
    return {
      ...basis,
      niveau: 'crit',
      getal: sinds ? sinds.getal : '0',
      eenheid: sinds ? `${sinds.eenheid} geen back-up` : 'geslaagde back-ups',
      // Mislukt alleen als het pakket dat meldde. Kwam er niets, dan weten we niet waarom (ook de mail kan haperen).
      label: ergste.laatsteMelding.status === 'mislukt' ? 'Back-up mislukt' : 'Geen back-up gemeld',
      zin: ergste.zin,
      laatsteGeslaagd: oudsteGeslaagd,
    };
  }
  const sinds = duur(now.getTime() - oudsteGeslaagd!.getTime());
  if (ergste.niveau === 'warn') {
    return { ...basis, niveau: 'warn', getal: sinds.getal, eenheid: `${sinds.eenheid} geleden`, label: 'Let op', zin: ergste.zin, laatsteGeslaagd: oudsteGeslaagd };
  }
  return {
    ...basis,
    niveau: 'ok',
    getal: sinds.getal,
    eenheid: `${sinds.eenheid} geleden`,
    label: 'Back-up gelukt',
    zin: taken.length === 1 ? `Laatste geslaagde back-up: ${sinds.tekst} geleden.` : `Laatste geslaagde back-up: ${sinds.tekst} geleden. Alle ${taken.length} back-uptaken zijn op tijd gelukt.`,
    laatsteGeslaagd: oudsteGeslaagd,
  };
}

export async function backupMeldingen(q: Queryable, organizationId: string, now = new Date()): Promise<BackupMelding[]> {
  const rijen = await many<{ pakket: BackupPakket; taak: string; status: BackupStatus; onderwerp: string; gemeld_op: Date }>(
    q,
    `SELECT pakket, taak, status, onderwerp, gemeld_op FROM backup_melding
      WHERE organization_id = $1 AND gemeld_op >= $2::timestamptz - make_interval(days => $3)
      ORDER BY gemeld_op DESC LIMIT 2000`,
    [organizationId, now, BEWAAR_DAGEN],
  );
  return rijen.map((r) => ({ pakket: r.pakket, taak: r.taak, status: r.status, onderwerp: r.onderwerp, gemeldOp: r.gemeld_op }));
}

export interface BackupOverzicht {
  aan: boolean;
  oordeel: BackupOordeel;
  /** Laatste 20 meldingen, voor "wat kwam er binnen". */
  recent: BackupMelding[];
}

/** Voor de pagina, de API en "Download mijn stand". Lezen mag iedereen die bevindingen mag lezen. */
export async function getBackupOverzicht(p: Pick<Platform, 'pool'>, userId: string, organizationId: string, now = new Date()): Promise<BackupOverzicht> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  if (!backupAan(organizationId)) return { aan: false, oordeel: beoordeelBackups([], now), recent: [] };
  const m = await backupMeldingen(p.pool, organizationId, now);
  return { aan: true, oordeel: beoordeelBackups(m, now), recent: m.slice(0, 20) };
}

/** Voor de pdf: alleen als de vlag aan staat én er iets gecontroleerd is. Anders blijft het bij "Opgegeven door jou". */
export async function backupBewijsVoorStand(q: Queryable, organizationId: string, now = new Date()): Promise<BackupOordeel | null> {
  if (!backupAan(organizationId)) return null;
  const heeft = await one<{ n: number }>(q, 'SELECT count(*)::int AS n FROM backup_melding WHERE organization_id = $1', [organizationId]);
  if (!heeft?.n) return null;
  const o = beoordeelBackups(await backupMeldingen(q, organizationId, now), now);
  return o.gecontroleerd ? o : null;
}

/** Bericht om naar de IT-partner te sturen: kort, met het adres, en waarom. */
export function backupBerichtVoorPartner(adres: string, organisatie: string): { onderwerp: string; tekst: string } {
  return {
    onderwerp: `Back-upmeldingen van ${organisatie} doorsturen naar Qbicle`,
    tekst: [
      'Hoi,',
      '',
      `Wil je de meldingen van onze back-up (geslaagd en mislukt) ook laten sturen naar dit adres: ${adres}`,
      '',
      'Het makkelijkst is het adres als extra ontvanger toe te voegen in de meldingsinstellingen van het back-uppakket (Veeam, Acronis, Synology, QNAP, MSP360 of een ander pakket). Een doorstuurregel in Microsoft 365 wordt vaak geblokkeerd.',
      '',
      'Qbicle leest alleen het onderwerp en of de back-up gelukt is, geen bijlagen. Zo kunnen we aan onze verzekeraar laten zien wanneer de laatste geslaagde back-up was.',
      '',
      'Dank je!',
    ].join('\n'),
  };
}

// ---------------------------------------------------------------------------------------------
// Het ontvangstadres komt uit het gedeelde ontvangstsysteem (packages/ontvangst, thread "Mail namens jou").

type AdresBron = (q: Queryable, organizationId: string) => Promise<string>;
const standaardBron: AdresBron = async (q, organizationId) => (ontvangstAan() ? (await ontvangstAdres(q, organizationId, 'backup')).adres : null) as string;
let adresBron: AdresBron = standaardBron;

/** Alleen voor tests: een vast adres in plaats van het ontvangstsysteem. Null = terug naar standaard. */
export function gebruikOntvangstAdres(fn: AdresBron | null): void {
  adresBron = fn ?? standaardBron;
}

/** De verwerker voor backup-<token>@...: doet niets zolang QBICLE_BACKUP uit staat. */
export async function verwerkBackupBericht(
  bericht: { berichtId: string; van: string; onderwerp: string; tekst: string; datum: Date },
  ctx: { platform: Pick<Platform, 'pool'>; organisatieId: string },
): Promise<VerwerkResultaat> {
  const r = await bewaarBackupMelding(ctx.platform.pool, { ...bericht, organisatieId: ctx.organisatieId });
  if (r.status === 'verwerkt' && r.herkenning?.status === 'onbekend') return { status: 'verwerkt', reden: 'niet herkend als back-upmelding' };
  return r.reden ? { status: r.status, reden: r.reden } : { status: r.status };
}

export function registreerBackup(): void {
  registreerVerwerker('backup', verwerkBackupBericht);
}

/**
 * Het back-upadres van de organisatie (aangemaakt als het nog niet bestaat). Alleen eigenaren en
 * beheerders: wie het adres kent, kan meldingen sturen. Null = ontvangstsysteem (nog) niet beschikbaar.
 */
export async function backupAdres(p: Pick<Platform, 'pool'>, userId: string, organizationId: string): Promise<string | null> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:accepteren');
  if (!backupAan(organizationId)) return null;
  return (await adresBron(p.pool, organizationId)) || null;
}

/** Of deze gebruiker het adres mag zien (voor de pagina: anders "vraag een beheerder"). */
export async function magBackupAdresZien(p: Pick<Platform, 'pool'>, userId: string, organizationId: string): Promise<boolean> {
  return authorize(p.pool, userId, organizationId, 'bevindingen:accepteren').then(
    () => true,
    () => false,
  );
}
