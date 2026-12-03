import { randomBytes } from 'node:crypto';
import { hostname } from 'node:os';
import type pg from 'pg';
import { BEWAKING_CHECKS, TWEEDE_METING_MINUTEN, TWEEDE_METING_UITERLIJK_UUR, ctFeiten, datumKort, dkimSelectorsVoorScan, many, meldViaKanalen, one, planAutoHercontrole, referentieVoor, signaalOpmaak, withTransaction, type Kluis, type Mailer, type ScanControle, type ScanProgress } from '@qbicle/platform';
import { meldEenmaal } from './meld-eenmaal.ts';
import { recordError } from '@qbicle/ops';
import { CHECKS, DomainNotFoundError, metContrast, type ContrastResultaat, type ToegankelijkheidRapport, OptOutError, organizationalDomain, scanDomain, type Check, type CheckResult, type CtWaarneming, type Net, type ScanReport, verseTxtNet } from '@qbicle/scanner';
import { ACTIONS, WEIGHTS } from '@qbicle/score';
import { StaleScanError, storeScanReport, type ScanJob, type StoreResult } from './store.ts';

/**
 * De scan-worker pakt scans uit de wachtrij (tabel scan, status 'wachtrij'),
 * draait de passieve scanner en slaat het resultaat op.
 *
 * Scangrenzen: alleen de bestaande scanner (niveau 0 en 1: DNS, één TLS-verbinding,
 * de homepage en security.txt) en openbare certificaatlogboeken. Geen poortscans, geen kwetsbaarheden uitproberen.
 * Actief scannen van een netwerk vraagt een getekende scanopdracht en zit hier
 * bewust niet in. Een domein wordt alleen gescand als het op dat moment nog
 * bevestigd is en niet op de opt-outlijst staat.
 */

export interface WorkerContext {
  pool: pg.Pool;
  net: Net;
  workerId: string;
  /** Na zoveel minuten breekt de worker een scan af en markeert hem als mislukt. */
  timeoutMinutes: number;
  /** Extra opt-outlijst uit een bestand (naast tabel scan_opt_out). */
  optOut?: Set<string>;
  /** Na de eerste scan van een domein mailen we eigenaren en beheerders. Zonder mailer: geen mail. */
  mailer?: Mailer;
  /** Adres van de klantomgeving, voor de link in de mail. */
  appOrigin?: string;
  /**
   * Openbare certificaatlogboeken voor de bewaking (nieuwe namen en uitgevers onder het domein).
   * Zonder deze functie slaan we dat over; null = logboek gaf geen antwoord.
   */
  ct?: (domein: string) => Promise<CtWaarneming | null>;
  /** Subdomeinen uit Shodan DNS (achter vlag QBICLE_SHODAN_DNS). Alleen voor bevestigde domeinen. */
  extraSubdomeinen?: (domein: string) => Promise<{ namen: string[] } | null>;
  /** Kluis met de webhook-adressen van Teams/Slack. Zonder: alleen mail. */
  kluis?: Kluis;
  /** Voor tests: fetch voor Teams/Slack. */
  kanaalFetch?: typeof fetch;
  /** Voor tests: een andere scanner. */
  scan?: typeof scanDomain;
  /**
   * Contrastmeting in een headless browser (QBICLE_BROWSER_CHECKS=aan, zie meetContrast in
   * packages/compliance). Zonder deze functie blijft contrast eerlijk "niet gecontroleerd".
   */
  contrast?: (url: string) => Promise<{ resultaat: ContrastResultaat | null }>;
  log?: (msg: string) => void;
}

export function newWorkerId(): string {
  return `${hostname().slice(0, 60)}:${process.pid}:${randomBytes(3).toString('hex')}`;
}

/**
 * Pakt de volgende scan uit de wachtrij; twee workers pakken nooit dezelfde. Wat de
 * klant zelf start (scan of hercontrole) gaat voor, daarna volledige scans (ook de eerste),
 * en als laatste de dagelijkse bewakingsrondes, zodat niemand
 * achter de dagelijkse bewaking hoeft te wachten.
 */
export async function claimNextScan(pool: pg.Pool, workerId: string): Promise<ScanJob | null> {
  const r = await one<{ id: string; domain_id: string; domain_name: string; organization_id: string; max_level: number; attempts: number; check_keys: string[] | null; finding_id: string | null }>(
    pool,
    `WITH next AS (
       SELECT id FROM scan WHERE status = 'wachtrij' AND (niet_voor IS NULL OR niet_voor <= now()) ORDER BY (trigger = 'handmatig') DESC, (check_keys IS NULL) DESC, created_at FOR UPDATE SKIP LOCKED LIMIT 1
     )
     UPDATE scan s SET status = 'bezig', started_at = now(), finished_at = NULL, claimed_by = $1
       FROM next, domain d
      WHERE s.id = next.id AND d.id = s.domain_id
     RETURNING s.id, s.domain_id, d.name AS domain_name, d.organization_id, s.max_level, s.attempts, s.check_keys, s.finding_id`,
    [workerId],
  );
  if (!r) return null;
  return {
    id: r.id,
    domainId: r.domain_id,
    domainName: r.domain_name,
    organizationId: r.organization_id,
    maxLevel: r.max_level === 0 ? 0 : 1,
    attempts: r.attempts,
    claimedBy: workerId,
    checkKeys: r.check_keys?.length ? r.check_keys : null,
    findingId: r.finding_id,
  };
}

/** Checks waarvan we de letterlijke DNS-regels tonen (openbaar, kort, geen geheimen). */
const GEMETEN_CHECKS = new Set(['mail.dmarc', 'mail.spf', 'mail.mtasts', 'dns.caa']);

/** Wat de check letterlijk zag (evidence.records), ingekort. Alleen bij een echte meting. */
export function gemetenVan(r: Pick<CheckResult, 'checkKey' | 'outcome' | 'evidence'>): { gemeten?: string[] } {
  if (!GEMETEN_CHECKS.has(r.checkKey) || (r.outcome !== 'ok' && r.outcome !== 'finding')) return {};
  const recs = (r.evidence as Record<string, unknown> | undefined)?.records;
  if (!Array.isArray(recs)) return {};
  const tekst = recs.map((x) => (typeof x === 'string' ? x : x && typeof x === 'object' && 'tag' in x ? `${(x as { tag: string }).tag} ${(x as { value?: string }).value ?? ''}` : null));
  return { gemeten: tekst.filter((x): x is string => Boolean(x)).slice(0, 5).map((x) => x.replace(/\s+/g, ' ').trim().slice(0, 300)) };
}

/**
 * Houdt scan.progress bij: per stap (groep checks) hoeveel er klaar zijn. De klant
 * ziet dat live. Updates gaan na elkaar (in volgorde) en een fout stopt de scan niet.
 */
class ProgressWriter {
  private readonly totals = new Map<string, Set<string>>();
  private readonly done = new Map<string, Set<string>>();
  private chain: Promise<unknown> = Promise.resolve();
  private opslaan = false;
  private readonly controles: ScanControle[] = [];

  constructor(
    private readonly pool: pg.Pool,
    private readonly job: ScanJob,
  ) {
    for (const c of checksFor(job)) {
      if (!this.totals.has(c.group)) this.totals.set(c.group, new Set());
      this.totals.get(c.group)!.add(c.key);
      this.done.set(c.group, new Set());
    }
  }

  private snapshot(): ScanProgress {
    const stappen: ScanProgress['stappen'] = {};
    for (const [g, keys] of this.totals) stappen[g] = { totaal: keys.size, klaar: this.done.get(g)?.size ?? 0 };
    return { stappen, opslaan: this.opslaan, controles: this.controles };
  }

  private write(): Promise<unknown> {
    const json = JSON.stringify(this.snapshot());
    this.chain = this.chain
      .then(() => this.pool.query('UPDATE scan SET progress = $3 WHERE id = $1 AND claimed_by = $2', [this.job.id, this.job.claimedBy, json]))
      .catch(() => {});
    return this.chain;
  }

  start(): Promise<unknown> {
    return this.write();
  }

  checkDone(r: CheckResult): void {
    this.done.get(r.group)?.add(r.checkKey);
    this.controles.push({
      key: r.checkKey,
      titel: r.title,
      groep: r.group,
      asset: r.asset.value.replace(/^https?:\/\//, '').replace(/\/$/, ''),
      uitkomst: r.outcome,
      bevindingen: r.findings.length,
      ...gemetenVan(r),
    });
    void this.write();
  }

  saving(): Promise<unknown> {
    this.opslaan = true;
    return this.write();
  }
}

/** De checks voor deze scan: alles, of bij een hercontrole alleen de genoemde. */
export function checksFor(job: Pick<ScanJob, 'maxLevel' | 'checkKeys'>): Check[] {
  const all = CHECKS.filter((c) => c.level <= job.maxLevel);
  return job.checkKeys ? all.filter((c) => job.checkKeys!.includes(c.key)) : all;
}

/** Fout die we aan de klant kunnen uitleggen; geen storing van Qbicle zelf. */
class ExpectedScanError extends Error {}

async function failScan(ctx: WorkerContext, job: ScanJob, message: string): Promise<void> {
  await ctx.pool.query(
    `UPDATE scan SET status = 'mislukt', finished_at = now(), error = $3
      WHERE id = $1 AND status = 'bezig' AND claimed_by = $2`,
    [job.id, job.claimedBy, message.slice(0, 2000)],
  );
}

function withTimeout<T>(p: Promise<T>, minutes: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const t = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Scan duurde langer dan ${minutes} minuten en is afgebroken.`)), minutes * 60_000);
  });
  return Promise.race([p, t]).finally(() => clearTimeout(timer));
}

export type JobOutcome = { status: 'klaar'; result: StoreResult } | { status: 'mislukt'; error: string } | { status: 'overgeslagen' };

export async function runScanJob(ctx: WorkerContext, job: ScanJob): Promise<JobOutcome> {
  const log = ctx.log ?? (() => {});
  try {
    // Opnieuw controleren op het moment van scannen: bevestiging kan vervallen zijn.
    const d = await one<{ verified_at: Date | null; opted_out: boolean }>(
      ctx.pool,
      `SELECT d.verified_at, EXISTS (SELECT 1 FROM scan_opt_out o WHERE o.name = d.name) AS opted_out
         FROM domain d WHERE d.id = $1`,
      [job.domainId],
    );
    if (!d?.verified_at) throw new ExpectedScanError('Het domein is niet (meer) bevestigd als van deze klant. We scannen het niet.');
    if (d.opted_out || ctx.optOut?.has(job.domainName)) throw new ExpectedScanError('Voor dit domein is gevraagd het niet te scannen.');

    const run = ctx.scan ?? scanDomain;
    // Certificaatlogboek één keer per scan opvragen: voor subdomeinen (scanner) én voor de bewaking.
    const ctCache = new Map<string, Promise<CtWaarneming | null>>();
    const ctEenmaal = ctx.ct
      ? (dom: string) => {
          if (!ctCache.has(dom)) ctCache.set(dom, ctx.ct!(dom).catch(() => null));
          return ctCache.get(dom)!;
        }
      : undefined;
    const progress = new ProgressWriter(ctx.pool, job);
    await progress.start();
    const report: ScanReport = await withTimeout(
      run(job.domainName, {
        // "Controleer nu": TXT-regels direct bij de nameservers van het domein vragen, zodat een
        // net gewijzigde regel niet verborgen blijft achter een oude waarde in een cache.
        net: job.findingId ? verseTxtNet(ctx.net) : ctx.net,
        maxLevel: job.maxLevel,
        optOut: ctx.optOut,
        onCheck: (r) => progress.checkDone(r),
        ...(ctEenmaal ? { ct: ctEenmaal } : {}),
        ...(ctx.extraSubdomeinen ? { extraSubdomeinen: ctx.extraSubdomeinen } : {}),
        // DKIM-namen van de klant en uit de DMARC-rapporten (Mail namens jou), naast de vaste lijst.
        dkimSelectors: () => dkimSelectorsVoorScan(ctx.pool, job.domainId).catch(() => []),
        ...(job.checkKeys ? { checks: checksFor(job) } : {}),
      }),
      ctx.timeoutMinutes,
    );
    // Contrast van de voorpagina in de browser (buiten de transactie; een trage site houdt niets vast).
    if (ctx.contrast) await meetContrastVoorRapport(ctx, report);
    // Buiten de transactie: een trage of haperende zoekdienst houdt de database niet vast.
    const ct = ctEenmaal ? await ctEenmaal(organizationalDomain(job.domainName) ?? job.domainName) : null;
    await progress.saving();
    const result = await withTransaction(ctx.pool, (client) => storeScanReport(client, job, report, { domeinFeiten: ctFeiten(ct) }));
    log(`${job.checkKeys ? 'Hercontrole' : 'Scan'} ${job.domainName} klaar: urgentie ${result.urgency}, ${result.nieuw} nieuw, ${result.opgelost} opgelost.`);
    if (result.eerste) await mailFirstScan(ctx, job, result);
    else if (result.bewaking.melden.length) await mailSignalen(ctx, job, result);
    if (result.bewaking.wachten > 0) {
      const gepland = await planTweedeMeting(ctx.pool, job.domainId);
      log(`Bewaking ${job.domainName}: ${result.bewaking.wachten} afwijking(en), eerst een tweede meting${gepland ? '' : ' (stond al gepland)'}.`);
    }
    if (job.findingId) {
      const volgende = await planAutoHercontrole(ctx.pool, job.id).catch(() => null);
      if (volgende) log(`Hercontrole ${job.domainName}: nog niet zichtbaar, vanzelf opnieuw om ${volgende.toISOString()}.`);
    }
    if (result.herinneringen.length) await mailHerinneringen(ctx, job, result.herinneringen);
    if (result.nagemaaktVeranderd?.length) await mailNagemaaktVeranderd(ctx, job, result.nagemaaktVeranderd);
    if (result.uitstel?.uitstelVerlopen.length || result.uitstel?.uitstelBijnaVerlopen.length) await mailUitstel(ctx, job, result.uitstel);
    return { status: 'klaar', result };
  } catch (err) {
    if (err instanceof StaleScanError) {
      log(err.message);
      return { status: 'overgeslagen' };
    }
    const expected = err instanceof ExpectedScanError || err instanceof DomainNotFoundError || err instanceof OptOutError;
    const message = err instanceof Error ? err.message : String(err);
    await failScan(ctx, job, message);
    if (!expected) {
      await recordError(ctx.pool, {
        source: 'scanner',
        message: `Scan mislukt: ${message}`,
        organizationId: job.organizationId,
        context: { scanId: job.id, domein: job.domainName, poging: job.attempts + 1 },
      });
    }
    log(`Scan ${job.domainName} mislukt: ${message}`);
    return { status: 'mislukt', error: message };
  }
}

/** "Je eerste scan is klaar": het dashboard belooft deze mail. Een mislukte mail stopt de worker niet. */
async function mailFirstScan(ctx: WorkerContext, job: ScanJob, r: StoreResult): Promise<void> {
  if (!ctx.mailer) return;
  const to = await many<{ email: string }>(
    ctx.pool,
    `SELECT u.email FROM membership m JOIN app_user u ON u.id = m.user_id
      WHERE m.organization_id = $1 AND m.role IN ('eigenaar', 'beheerder') AND u.meldingen_mail ORDER BY u.email LIMIT 10`,
    [job.organizationId],
  );
  const link = `${ctx.appOrigin ?? 'http://localhost:3000'}/o/${job.organizationId}/overzicht`;
  const wat =
    r.acties === 0
      ? 'We vonden niets dat je nu hoeft op te pakken.'
      : `We vonden ${r.acties === 1 ? 'één actie' : `${r.acties} acties`} om op te pakken. De belangrijkste staat bovenaan.`;
  for (const { email } of to) {
    try {
      await ctx.mailer.send({
        to: email,
        subject: `De eerste scan van ${job.domainName} is klaar`,
        text:
          `We hebben ${job.domainName} voor het eerst bekeken, zoals een gewone bezoeker dat doet. ${wat}\n\n` +
          `Bekijk het overzicht:\n${link}\n\n` +
          `Vanaf nu kijken we elke week opnieuw en laten we zien wat er veranderd is.`,
        label: 'Eerste scan',
        reden: 'Je ontvangt deze e-mail omdat je eigenaar of beheerder bent in Qbicle en meldingen per e-mail aan hebt.',
      });
    } catch {
      // LoggingMailer legt de fout al vast in de cockpit.
    }
  }
}

/**
 * Herinnering per mail: iets met een vervaldatum (security.txt, certificaat) verloopt
 * binnenkort of is verlopen. Eén keer per bevinding, want alleen nieuwe bevindingen komen hier.
 * Naar het contact bij een urgent lek, het algemene contact en de eigenaren en beheerders.
 */
async function mailHerinneringen(ctx: WorkerContext, job: ScanJob, items: StoreResult['herinneringen']): Promise<void> {
  if (!ctx.mailer) return;
  const to = await many<{ email: string }>(
    ctx.pool,
    `SELECT DISTINCT email::text AS email FROM (
       SELECT c.email FROM org_contact c WHERE c.organization_id = $1 AND c.kind IN ('security', 'algemeen') AND c.email IS NOT NULL
       UNION
       SELECT u.email FROM membership m JOIN app_user u ON u.id = m.user_id
        WHERE m.organization_id = $1 AND m.role IN ('eigenaar', 'beheerder')
     ) x
     -- Eén schakelaar per gebruiker: wie meldingen per mail uitzette, krijgt ze ook niet als contactpersoon.
     WHERE NOT EXISTS (SELECT 1 FROM app_user o WHERE o.email = x.email AND NOT o.meldingen_mail)
     ORDER BY email LIMIT 10`,
    [job.organizationId],
  );
  const origin = ctx.appOrigin ?? 'http://localhost:3000';
  for (const h of items) {
    const actie = WEIGHTS[h.key]?.action;
    const link = `${origin}/o/${job.organizationId}/assets/${h.assetId}${actie ? `?uitleg=${encodeURIComponent(actie)}#uitleg` : ''}`;
    for (const { email } of to) {
      try {
        await ctx.mailer.send({
          to: email,
          subject: `Herinnering: ${h.title}`,
          text:
            `${h.detail}\n\n` +
            `In Qbicle staat het bij je acties, met de stappen om het op te lossen:\n${link}\n\n` +
            'Je krijgt deze herinnering omdat Qbicle vervaldatums voor je bijhoudt: alles wat binnen twee weken verloopt, zetten we bij je acties. Geen mail meer over meldingen? Zet het uit bij Meldingen (het belletje).',
          label: 'Herinnering',
        });
      } catch {
        // LoggingMailer legt de fout al vast in de cockpit.
      }
    }
  }
}

/**
 * Uitgestelde acties: 14 dagen voor de einddatum één herinnering, en een melding als het
 * uitstel voorbij is en de actie weer meetelt. Naar de eigenaren en beheerders.
 */
async function mailUitstel(ctx: WorkerContext, job: ScanJob, u: StoreResult['uitstel']): Promise<void> {
  if (!ctx.mailer) return;
  const to = await many<{ email: string }>(
    ctx.pool,
    `SELECT u.email FROM membership m JOIN app_user u ON u.id = m.user_id
      WHERE m.organization_id = $1 AND m.role IN ('eigenaar', 'beheerder') ORDER BY u.email LIMIT 10`,
    [job.organizationId],
  );
  const link = `${ctx.appOrigin ?? 'http://localhost:3000'}/o/${job.organizationId}/acties`;
  const titel = (k: string) => ACTIONS[k]?.title ?? 'Bevinding laten beoordelen';
  const delen: string[] = [];
  if (u.uitstelBijnaVerlopen.length) {
    delen.push(
      'Dit uitstel loopt binnenkort af:\n' +
        u.uitstelBijnaVerlopen.map((x) => `- ${x.title}: tot ${datumKort(x.tot)}`).join('\n') +
        '\nDaarna telt het weer mee in je urgentie. Verleng het met een reden, of pak het op.',
    );
  }
  if (u.uitstelVerlopen.length) {
    delen.push('Het uitstel is voorbij, dit telt weer mee:\n' + u.uitstelVerlopen.map((k) => `- ${titel(k)}`).join('\n'));
  }
  const subject = u.uitstelVerlopen.length ? 'Uitgestelde acties tellen weer mee' : 'Uitgestelde acties lopen binnenkort af';
  for (const { email } of to) {
    try {
      await ctx.mailer.send({ to: email, subject, text: `${delen.join('\n\n')}\n\nBekijk je acties:\n${link}` });
    } catch {
      // LoggingMailer legt de fout al vast in de cockpit.
    }
  }
}

/** Een domein dat de klant "niet van ons" noemde, kan nu meer (mailen, website): melden. */
async function mailNagemaaktVeranderd(ctx: WorkerContext, job: ScanJob, lijst: { domein: string; verandering: string }[]): Promise<void> {
  if (!ctx.mailer) return;
  const to = await many<{ email: string }>(
    ctx.pool,
    `SELECT u.email FROM membership m JOIN app_user u ON u.id = m.user_id
      WHERE m.organization_id = $1 AND m.role IN ('eigenaar', 'beheerder') AND u.meldingen_mail ORDER BY u.email LIMIT 10`,
    [job.organizationId],
  );
  const link = `${ctx.appOrigin ?? 'http://localhost:3000'}/o/${job.organizationId}/assets?soort=mail`;
  const regels = lijst.map((x) => `- ${x.domein}: ${x.verandering}`).join('\n');
  for (const { email } of to) {
    try {
      await ctx.mailer.send({
        to: email,
        subject: `Er veranderde iets bij een domein dat op ${job.domainName} lijkt`,
        text:
          `Je gaf aan dat deze domeinen niet van jullie zijn. Sindsdien is er iets veranderd:\n${regels}\n\n` +
          `Dat kan betekenen dat iemand ze klaarmaakt om mail te sturen die op die van jullie lijkt. ` +
          `Waarschuw collega's die facturen betalen, en bekijk wat je kunt doen:\n${link}`,
      });
    } catch {
      // LoggingMailer legt de fout al vast in de cockpit.
    }
  }
}

/**
 * Tweede meting: dezelfde lichte bewakingsronde, TWEEDE_METING_MINUTEN later. Geen nieuwe als er voor
 * dit domein al een scan in de wachtrij staat of loopt (die meet het dan).
 */
export async function planTweedeMeting(pool: pg.Pool, domainId: string, minuten = TWEEDE_METING_MINUTEN): Promise<boolean> {
  const r = await pool.query(
    `INSERT INTO scan (domain_id, trigger, max_level, check_keys, niet_voor)
     SELECT $1, 'bewaking', 1, $2::text[], now() + make_interval(mins => $3)
      WHERE NOT EXISTS (SELECT 1 FROM scan WHERE domain_id = $1 AND status IN ('wachtrij', 'bezig'))`,
    [domainId, [...BEWAKING_CHECKS], minuten],
  );
  return (r.rowCount ?? 0) > 0;
}

/**
 * Vangnet: signalen die na TWEEDE_METING_UITERLIJK_UUR nog op een tweede meting wachten (de ronde
 * mislukte, of het feit zit niet in de lichte ronde), melden we alsnog.
 */
export async function meldVerlopenTweedeMetingen(ctx: MeldContext, now = new Date(), uur = TWEEDE_METING_UITERLIJK_UUR): Promise<number> {
  const rows = await many<{ id: string; organization_id: string; ernst: 'crit' | 'warn'; titel: string }>(
    ctx.pool,
    `UPDATE bewaking_signaal SET wacht_op_meting = false
      WHERE wacht_op_meting AND status IN ('nieuw', 'niet_herkend') AND created_at < $1::timestamptz - make_interval(hours => $2)
      RETURNING id, organization_id, ernst, titel`,
    [now, uur],
  );
  const perOrg = new Map<string, typeof rows>();
  for (const r of rows) perOrg.set(r.organization_id, [...(perOrg.get(r.organization_id) ?? []), r]);
  for (const [org, lijst] of perOrg) {
    await meldSignalen(ctx, org, lijst, {
      titel: 'Er is iets veranderd dat je moet nakijken',
      inleiding: 'We zagen een verandering en konden die nog niet opnieuw meten. Voor de zekerheid melden we hem nu:',
      slot: 'Was dit een bewuste wijziging? Klik dan op "Dit klopt". Herken je het niet, klik dan op "Dit herken ik niet" en volg de stappen.',
    });
  }
  return rows.length;
}

/**
 * Bewaking: er is iets veranderd dat de klant moet zien. Eén mail per scan, ook
 * als er meer signalen zijn. Normale veranderingen (info) mailen we nooit.
 */
async function mailSignalen(ctx: WorkerContext, job: ScanJob, r: StoreResult): Promise<void> {
  await meldSignalen(ctx, job.organizationId, r.bewaking.melden, {
    titel: `Er is iets veranderd aan ${job.domainName}`,
    onderwerpUrgent: `Belangrijk: er is iets veranderd aan ${job.domainName} dat je moet nakijken`,
    inleiding: `Bij de controle van ${job.domainName} zagen we iets anders dan normaal:`,
    slot:
      'Was dit een bewuste wijziging van jou, je IT-partner of webbouwer? Klik dan op "Dit klopt". ' +
      'Herken je het niet, klik dan op "Dit herken ik niet" en volg de stappen.',
  });
}

/**
 * Meldt nieuwe signalen (crit/warn) via de meldkanalen en per mail aan eigenaren en beheerders
 * die meldingen per mail aan hebben. Gebruikt door de scans, de bereikbaarheid en de open poorten.
 */
export type MeldContext = Pick<WorkerContext, 'pool' | 'mailer' | 'kluis' | 'kanaalFetch' | 'appOrigin' | 'log'>;

export async function meldSignalen(
  ctx: MeldContext,
  organizationId: string,
  melden: { id: string; ernst: 'crit' | 'warn' | 'info'; titel: string }[],
  tekst: { titel: string; onderwerpUrgent?: string; inleiding: string; slot: string },
): Promise<void> {
  await meldEenmaal(ctx.pool, melden, (nieuw) => verstuurSignalen(ctx, organizationId, nieuw, tekst));
}

async function verstuurSignalen(
  ctx: MeldContext,
  organizationId: string,
  melden: { id: string; ernst: 'crit' | 'warn' | 'info'; titel: string }[],
  tekst: { titel: string; onderwerpUrgent?: string; inleiding: string; slot: string },
): Promise<'verstuurd' | 'niemand' | 'mislukt'> {
  const link = `${ctx.appOrigin ?? 'http://localhost:3000'}/o/${organizationId}/bewaking`;
  const urgent = melden.some((m) => m.ernst === 'crit');
  const viaKanaal = await meldKanalen(ctx, organizationId, { ernst: urgent ? 'crit' : 'warn', titel: tekst.titel, regels: melden.map((m) => m.titel), link });
  // Geen mailer (bijv. sleutel kapot): alleen gemeld als een kanaal het echt afleverde.
  if (!ctx.mailer) return viaKanaal > 0 ? 'verstuurd' : 'mislukt';
  const to = await many<{ email: string; naam: string | null }>(
    ctx.pool,
    `SELECT u.email, NULLIF(trim(u.display_name), '') AS naam FROM membership m JOIN app_user u ON u.id = m.user_id
      WHERE m.organization_id = $1 AND m.role IN ('eigenaar', 'beheerder') AND u.meldingen_mail ORDER BY u.email LIMIT 10`,
    [organizationId],
  );
  const subject = urgent ? (tekst.onderwerpUrgent ?? `Belangrijk: ${tekst.titel}`) : tekst.titel;
  const org = await one<{ name: string }>(ctx.pool, 'SELECT name FROM organization WHERE id = $1', [organizationId]);
  const getoond = melden.slice(0, 5);
  const regels = getoond.map((m) => `- ${m.ernst === 'crit' ? '[Direct nakijken] ' : ''}${m.titel} (${referentieVoor(m.id)})`).join('\n');
  const meer = melden.length > 5 ? `\n- en nog ${melden.length - 5} meer` : '';
  const opmaak = signaalOpmaak(ctx.appOrigin ?? 'http://localhost:3000', organizationId, org?.name ?? null, melden, tekst);
  let verstuurd = false;
  for (const { email, naam } of to) {
    try {
      await ctx.mailer.send({ to: email, naam, subject, text: `${tekst.inleiding}\n\n${regels}${meer}\n\n${tekst.slot}\n\n${link}`, opmaak, tag: 'qbicle-bewaking' });
      verstuurd = true;
    } catch {
      // LoggingMailer legt de fout al vast in de cockpit.
    }
  }
  if (verstuurd) {
    await ctx.pool.query('UPDATE bewaking_signaal SET gemaild_at = now() WHERE id = ANY($1::uuid[])', [melden.map((m) => m.id)]);
    return 'verstuurd';
  }
  return to.length ? 'mislukt' : 'niemand';
}

/** Meldkanalen (Teams, Slack, e-mail IT-partner, webhook), naast de mail. Fouten komen bij het kanaal te staan en stoppen de worker niet. */
export async function meldKanalen(ctx: MeldContext, organizationId: string, m: Parameters<typeof meldViaKanalen>[3]): Promise<number> {
  if (!ctx.kluis) return 0;
  try {
    return (await meldViaKanalen(ctx.pool, ctx.kluis, organizationId, m, { fetch: ctx.kanaalFetch, mailer: ctx.mailer })).verstuurd;
  } catch (err) {
    ctx.log?.(`Teams/Slack-melding mislukt: ${err instanceof Error ? err.message : err}`);
    return 0;
  }
}
export async function heartbeat(pool: pg.Pool, workerId: string, delta: { klaar?: number; mislukt?: number } = {}): Promise<void> {
  await pool.query(
    `INSERT INTO worker_heartbeat AS h (worker_id, scans_klaar, scans_mislukt) VALUES ($1, $2, $3)
     ON CONFLICT (worker_id) DO UPDATE SET last_seen = now(),
       scans_klaar = h.scans_klaar + EXCLUDED.scans_klaar, scans_mislukt = h.scans_mislukt + EXCLUDED.scans_mislukt`,
    [workerId, delta.klaar ?? 0, delta.mislukt ?? 0],
  );
  // Oude workers (meer dan een week stil) opruimen.
  await pool.query("DELETE FROM worker_heartbeat WHERE last_seen < now() - interval '7 days'");
  // Bewaartermijn gesprekken met de Qbicle Assistent (standaard 90 dagen, zie docs/assistent.md).
  const bewaarDagen = Number(process.env.QBICLE_ASSISTENT_BEWAARDAGEN) > 0 ? Number(process.env.QBICLE_ASSISTENT_BEWAARDAGEN) : 90;
  await pool.query('DELETE FROM assistent_gesprek WHERE created_at < now() - make_interval(days => $1)', [bewaarDagen]);
  // Bewaartermijn leervragen van de helpagent: 26 weken (geschoond en zonder organisatie, zie docs/helpagent.md).
  await pool.query("DELETE FROM help_leervraag WHERE week < (current_date - interval '26 weeks')::date");
}

/** Werkt de wachtrij af tot hij leeg is (of tot `max` scans). */
export async function drainQueue(ctx: WorkerContext, max = Infinity): Promise<{ klaar: number; mislukt: number }> {
  const stats = { klaar: 0, mislukt: 0 };
  for (let i = 0; i < max; i++) {
    const job = await claimNextScan(ctx.pool, ctx.workerId);
    if (!job) break;
    const r = await runScanJob(ctx, job);
    if (r.status === 'klaar') stats.klaar++;
    if (r.status === 'mislukt') stats.mislukt++;
    await heartbeat(ctx.pool, ctx.workerId, { klaar: r.status === 'klaar' ? 1 : 0, mislukt: r.status === 'mislukt' ? 1 : 0 });
  }
  return stats;
}

/** Hooguit zo lang per website; daarna blijft contrast "niet gecontroleerd". */
const CONTRAST_TIMEOUT_MS = 45_000;

/** Vult het contrastpunt van het toegankelijkheidsrapport per website, één site tegelijk. */
async function meetContrastVoorRapport(ctx: WorkerContext, report: ScanReport): Promise<void> {
  for (const c of report.checks) {
    const r = c.evidence.toegankelijkheid as ToegankelijkheidRapport | undefined;
    if (c.checkKey !== 'web.toegankelijkheid' || !r?.beoordeeld) continue;
    let resultaat: ContrastResultaat | null = null;
    try {
      const m = await Promise.race([
        ctx.contrast!(r.pagina),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('te lang')), CONTRAST_TIMEOUT_MS).unref()),
      ]);
      resultaat = m.resultaat;
    } catch (e) {
      ctx.log?.(`Contrast ${r.pagina} niet gemeten: ${e instanceof Error ? e.message : e}`);
    }
    c.evidence.toegankelijkheid = metContrast(r, resultaat, 'mislukt');
  }
}
