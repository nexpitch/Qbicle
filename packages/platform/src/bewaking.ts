import type pg from 'pg';
import type { ScanReport } from '@qbicle/scanner';
import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { many, one, type Queryable } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import { authorize, isUuid } from './organizations.ts';
import { can } from './roles.ts';
import { SCAN_INTERVAL_DAYS } from './scanstatus.ts';
import { signalenVoorAsset, sorteerSignalen, waarnemingen, type Ernst, type FeitWaarde, type Feiten } from './bewaking-regels.ts';
import { poortStand } from './poort-bewaking.ts';
import { dreigingsnieuwsVoor, type Dreigingsnieuws } from './dreigingsnieuws.ts';
import { reputatieInstelling, type ReputatieInstelling } from './reputatie.ts';
import { achterUurVoor, bewakingRitme, ritmeSamenvatting, ritmeTekst, UUR_CHECKS, type BewakingRitme } from './bewaking-ritme.ts';

export * from './bewaking-regels.ts';
export * from './bewaking-ritme.ts';

/**
 * De dagelijkse bewakingsronde: alleen de lichte, passieve controles die de
 * bewaking nodig heeft (DNS, één TLS-verbinding, de homepage). Geen cookiecheck,
 * geen nagemaakte domeinen, niets uitproberen. De volledige scan blijft wekelijks.
 */
export const BEWAKING_CHECKS = [
  'mail.mx', 'mail.spf', 'mail.dmarc', 'mail.dkim', 'mail.mtasts', 'dns.dnssec', 'dns.caa',
  'tls.certificate', 'web.https_redirect', 'web.headers', 'web.software',
] as const;

/** Niet vaker dan eens per zoveel uur een ronde per domein (ook niet na een volledige scan). */
export const BEWAKING_RONDE_UUR = 20;

/** Dagelijkse ronde aan? Standaard ja; QBICLE_BEWAKING_DAGELIJKS=0 zet hem uit (dan alleen de wekelijkse scan). */
export function bewakingDagelijks(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.QBICLE_BEWAKING_DAGELIJKS !== '0';
}

/**
 * Na hoeveel uur zonder geslaagde controle een domein "achterloopt". Dan zeggen we
 * dat eerlijk ("niet gecontroleerd"), in plaats van "rustig".
 */
export function bewakingAchterUur(dagelijks = bewakingDagelijks(), ritme: BewakingRitme = bewakingRitme()): number {
  if (!dagelijks) return (SCAN_INTERVAL_DAYS + 1) * 24;
  return achterUurVoor(ritme === 'wekelijks' ? 'dagelijks' : ritme);
}

/**
 * Bewaking: na elke scan vergelijken we wat we zagen met wat normaal is voor elk
 * asset, en maken we van afwijkingen signalen in gewone taal. De klant beoordeelt
 * een signaal met "Dit klopt" (bewuste wijziging) of "Dit herken ik niet".
 *
 * De "agents" hieronder zijn eerlijk benoemd: geautomatiseerde controles met een
 * vast ritme, van buitenaf. Wat (nog) niet bewaakt wordt, staat er ook bij.
 */

export interface BewaakResultaat {
  waarnemingen: number;
  /** Nieuwe of bijgewerkte signalen die de klant moet zien (crit/warn), voor de mail. */
  melden: { id: string; ernst: Ernst; titel: string }[];
  info: number;
  hersteld: number;
  /** Nieuwe signalen die eerst nog een keer gemeten worden (QBICLE_TWEEDE_METING). */
  wachten: number;
}

/**
 * Twee keer meten vóór een alarm. Standaard uit; dan meldt Qbicle zoals voorheen meteen.
 *
 *   QBICLE_TWEEDE_METING=aan               voor iedereen
 *   QBICLE_TWEEDE_METING=<org-id>,...      alleen voor deze organisaties (bèta)
 *
 * Aan: een nieuw urgent- of aandachtssignaal uit een scan gaat pas naar mail en meldkanalen als een
 * tweede meting (TWEEDE_METING_MINUTEN later) het bevestigt. Komt de oude waarde terug, dan sluit
 * het als "vanzelf hersteld" zonder melding. Lukt de tweede meting niet binnen
 * TWEEDE_METING_UITERLIJK_UUR, dan melden we alsnog: liever een melding te laat dan nooit.
 */
export function tweedeMetingAan(organizationId?: string | null, env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.QBICLE_TWEEDE_METING ?? '').trim();
  if (!v || v === 'uit') return false;
  if (v === 'aan') return true;
  if (!organizationId) return false;
  return v.split(',').map((x) => x.trim()).includes(organizationId);
}
export const TWEEDE_METING_MINUTEN = 10;
export const TWEEDE_METING_UITERLIJK_UUR = 3;

/**
 * Hoeveel eerdere waarnemingen we ophalen. Per feit tellen alleen waarnemingen waarin dat
 * feit echt gemeten is (NORMAAL_VENSTER stuks): een check of bron die een uur niets gaf,
 * mag het venster niet leegmaken. Bij het uurritme is dit ruim twee dagen.
 */
export const WAARNEMING_HISTORIE = 60;

/**
 * Na hoeveel dagen dezelfde wijziging (zelfde asset, feit, ernst en nieuwe waarde) opnieuw
 * gemaild mag worden. Daarvoor geldt: één wijziging, één mail (Erik 3-12-2026).
 */
export const MAIL_HERHAAL_DAGEN = 90;

/**
 * Eerst vastleggen, dan melden: legt per signaal vast dat deze wijziging gemeld wordt en
 * geeft de ids terug die nu (voor het eerst) gemeld mogen worden (per asset of internetadres). Een wijziging die al
 * gemeld is, ook via een eerder (vanzelf hersteld) signaal, komt niet terug. Werkt ook bij
 * twee workers tegelijk of na een herstart: de database beslist, met één INSERT.
 */
export async function claimSignaalMeldingen(db: Queryable, ids: string[], dagen = MAIL_HERHAAL_DAGEN): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await many<{ signaal_id: string }>(
    db,
    `INSERT INTO bewaking_mail AS m (doel_id, asset_id, adres_id, feit, vingerafdruk, organization_id, signaal_id)
     SELECT DISTINCT ON (coalesce(s.asset_id, s.adres_id), s.feit, v.vingerafdruk)
            coalesce(s.asset_id, s.adres_id), s.asset_id, s.adres_id, s.feit, v.vingerafdruk, s.organization_id, s.id
       FROM bewaking_signaal s
       CROSS JOIN LATERAL (SELECT encode(sha256(convert_to(s.ernst || '|' || coalesce(s.na::text, 'null'), 'UTF8')), 'hex') AS vingerafdruk) v
      WHERE s.id = ANY($1::uuid[])
      ORDER BY coalesce(s.asset_id, s.adres_id), s.feit, v.vingerafdruk, s.created_at DESC
     ON CONFLICT (doel_id, feit, vingerafdruk) DO UPDATE SET verstuurd_at = now(), signaal_id = EXCLUDED.signaal_id
       WHERE m.verstuurd_at < now() - make_interval(days => $2)
     RETURNING signaal_id`,
    [ids, dagen],
  );
  return new Set(rows.map((r) => r.signaal_id));
}

/**
 * Mail ging naar niemand (alle verzendingen mislukt, of een fout vóór het versturen): de vastlegging
 * terugdraaien. Er is geen aparte herhaalronde: een volgend signaal voor dezelfde wijziging wordt dan
 * wel weer gemeld (net als vóór bewaking_mail).
 */
export async function geefSignaalMeldingenVrij(db: Queryable, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await db.query('DELETE FROM bewaking_mail WHERE signaal_id = ANY($1::uuid[])', [ids]);
}

/**
 * Legt de waarnemingen van één scan vast en maakt signalen. Draait in de transactie
 * van de worker, direct na het opslaan van het scanrapport.
 */
export async function bewaakScan(
  client: pg.PoolClient,
  job: { id: string; organizationId: string },
  report: ScanReport,
  assetIds: Map<string, string>,
  extra: { domeinFeiten?: Feiten } = {},
): Promise<BewaakResultaat> {
  const now = new Date(report.finishedAt);
  const res: BewaakResultaat = { waarnemingen: 0, melden: [], info: 0, hersteld: 0, wachten: 0 };
  const tweede = tweedeMetingAan(job.organizationId);
  const lijst = waarnemingen(report);
  // Feiten van buiten de scan (openbare certificaatlogboeken) horen bij het domein.
  if (extra.domeinFeiten && Object.keys(extra.domeinFeiten).length) {
    const dom = report.assets.find((a) => a.type === 'domein');
    const w = dom && lijst.find((x) => x.asset.type === 'domein');
    if (w) Object.assign(w.feiten, extra.domeinFeiten);
    else if (dom) lijst.push({ asset: { type: dom.type, value: dom.value }, feiten: { ...extra.domeinFeiten } });
  }
  const caa = lijst.find((w) => w.asset.type === 'domein')?.feiten['dns.caa'];

  for (const w of lijst) {
    const assetId = assetIds.get(`${w.asset.type}|${w.asset.value}`);
    if (!assetId) continue;
    const eerder = await many<{ feiten: Feiten }>(
      client,
      `SELECT feiten FROM asset_waarneming WHERE asset_id = $1 AND scan_id <> $2 ORDER BY observed_at DESC LIMIT $3`,
      [assetId, job.id, WAARNEMING_HISTORIE],
    );
    await client.query(
      `INSERT INTO asset_waarneming (asset_id, scan_id, observed_at, feiten) VALUES ($1, $2, $3, $4)
       ON CONFLICT (asset_id, scan_id) DO UPDATE SET feiten = EXCLUDED.feiten, observed_at = EXCLUDED.observed_at`,
      [assetId, job.id, now, JSON.stringify(w.feiten)],
    );
    res.waarnemingen++;

    // Vanzelf hersteld: een open signaal waarvan de oude waarde terug is.
    const open = await many<{ id: string; feit: string; voor: FeitWaarde; ernst: Ernst; titel: string; wacht_op_meting: boolean }>(
      client,
      `SELECT id, feit, voor, ernst, titel, wacht_op_meting FROM bewaking_signaal WHERE asset_id = $1 AND status IN ('nieuw', 'niet_herkend')`,
      [assetId],
    );
    const bevestigd = new Set<string>();
    for (const o of open) {
      const nu = w.feiten[o.feit];
      if (nu !== undefined && JSON.stringify(nu) === JSON.stringify(o.voor)) {
        await client.query(`UPDATE bewaking_signaal SET status = 'vanzelf_hersteld', afgehandeld_at = $2, wacht_op_meting = false WHERE id = $1`, [o.id, now]);
        res.hersteld++;
      } else if (o.wacht_op_meting && nu !== undefined) {
        // Tweede meting: de afwijking is er nog. Nu pas melden.
        await client.query(`UPDATE bewaking_signaal SET wacht_op_meting = false WHERE id = $1`, [o.id]);
        bevestigd.add(o.id);
        if (o.ernst !== 'info') res.melden.push({ id: o.id, ernst: o.ernst, titel: o.titel });
      }
    }

    for (const s of signalenVoorAsset(w.asset, w.feiten, eerder.map((e) => e.feiten), { caa })) {
      // Eén open signaal per asset en feit: een volgende wijziging werkt het bij.
      const r = await one<{ id: string; wacht_op_meting: boolean }>(
        client,
        `INSERT INTO bewaking_signaal AS x (organization_id, asset_id, scan_id, feit, ernst, titel, uitleg, wat_nu, voor, na, created_at, wacht_op_meting)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (asset_id, feit) WHERE status IN ('nieuw', 'niet_herkend') DO UPDATE SET
           scan_id = EXCLUDED.scan_id, titel = EXCLUDED.titel, uitleg = EXCLUDED.uitleg, wat_nu = EXCLUDED.wat_nu,
           na = EXCLUDED.na, wacht_op_meting = false,
           -- Zelfde inhoud = al gemeld; of er gemaild wordt, beslist claimSignaalMeldingen (bewaking_mail).
           gemaild_at = CASE WHEN x.na IS NOT DISTINCT FROM EXCLUDED.na AND x.ernst = EXCLUDED.ernst THEN x.gemaild_at END,
           ernst = CASE WHEN x.status = 'niet_herkend' THEN 'crit' ELSE EXCLUDED.ernst END
         RETURNING id, wacht_op_meting`,
        [job.organizationId, assetId, job.id, s.feit, s.ernst, s.titel, s.uitleg, s.watNu, JSON.stringify(s.voor), JSON.stringify(s.na), now, tweede && s.ernst !== 'info'],
      );
      if (s.ernst === 'info') res.info++;
      else if (r!.wacht_op_meting) res.wachten++;
      else if (!bevestigd.has(r!.id)) res.melden.push({ id: r!.id, ernst: s.ernst, titel: s.titel });
    }
  }
  res.melden = sorteerSignalen(res.melden);
  return res;
}

// --- Wat de klant ziet ----------------------------------------------------------------

export type SignaalStatus = 'nieuw' | 'verwacht' | 'niet_herkend' | 'vanzelf_hersteld';

export interface BewakingSignaal {
  id: string;
  feit: string;
  ernst: Ernst;
  titel: string;
  uitleg: string;
  watNu: string;
  voor: FeitWaarde | null;
  na: FeitWaarde | null;
  status: SignaalStatus;
  createdAt: Date;
  afgehandeldAt: Date | null;
  afgehandeldDoor: string | null;
  asset: { id: string; label: string; type: string };
  /** Wacht nog op de tweede meting (QBICLE_TWEEDE_METING): nog niet gemeld. */
  wachtOpMeting: boolean;
}

/** Een agent: een groep controles met een vast ritme. Eerlijk over wat hij wel en niet doet. */
export interface BewakingAgent {
  key: string;
  naam: string;
  wat: string;
  status: 'actief' | 'deels' | 'niet_actief';
  /** Wanneer hij voor het laatst echt keek (alleen bij actief/deels). */
  laatst: Date | null;
  /** Aantal controles in de laatste ronde. */
  controles: number;
  /** Open signalen (crit/warn) uit deze agent. */
  open: number;
  ritme: string;
  /** Waarom niet (helemaal) actief, en wat ervoor nodig is. */
  nodig?: { tekst: string; href?: string; label?: string };
}

export interface BewakingRonde {
  scanId: string;
  domein: string;
  at: Date;
  status: 'klaar' | 'mislukt';
  controles: number;
  nietGelukt: number;
  signalen: { crit: number; warn: number; info: number };
  /** De eerste geslaagde ronde van een domein: daar leren we wat normaal is. */
  leer: boolean;
}

/** Een domein waarvan de laatste geslaagde controle te lang geleden is. */
export interface AchterDomein {
  name: string;
  /** Laatste geslaagde controle (volledige scan of dagelijkse ronde). */
  laatstOk: Date;
}

export type StandSoort = 'direct' | 'aandacht' | 'achter' | 'rustig' | 'leren' | 'uit' | 'geen_domein';

/**
 * De stand in één getal, één zin en één knop (Erik, 29-11: keep it simple).
 * Nooit "rustig" als we niet echt keken: een domein dat achterloopt, gaat voor.
 */
export interface BewakingStand {
  soort: StandSoort;
  getal: number;
  /** Wat het getal telt, kort ("om nu na te kijken"). */
  eenheid: string;
  zin: string;
  knop: { label: string; href: string };
}

const nlDatum = (d: Date) =>
  new Date(d).toLocaleString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });

/** Pure functie: maakt de stand uit de feiten (los te testen). */
export function bewakingStand(f: {
  base: string;
  domeinen: number;
  abonnement: boolean;
  crit: number;
  warn: number;
  achter: AchterDomein[];
  laatst: Date | null;
}): BewakingStand {
  const bekijk = { label: 'Bekijk de bewaking', href: `${f.base}/bewaking` };
  if (f.crit) {
    return { soort: 'direct', getal: f.crit, eenheid: f.crit === 1 ? 'wijziging om nu na te kijken' : 'wijzigingen om nu na te kijken',
      zin: 'We zagen iets wat op misbruik kan wijzen. Kijk vandaag of jullie dit zelf deden.', knop: { label: 'Nu nakijken', href: `${f.base}/bewaking#afwijkend` } };
  }
  if (f.achter.length) {
    const a = f.achter[0]!;
    const meer = f.achter.length > 1 ? ` (en ${f.achter.length - 1} ander${f.achter.length === 2 ? '' : 'e'} domein${f.achter.length === 2 ? '' : 'en'})` : '';
    return { soort: 'achter', getal: f.achter.length, eenheid: f.achter.length === 1 ? 'domein niet gecontroleerd' : 'domeinen niet gecontroleerd',
      zin: `We konden ${a.name}${meer} sinds ${nlDatum(a.laatstOk)} niet controleren. Dat betekent niet dat alles in orde is. We zoeken uit waarom.`, knop: bekijk };
  }
  if (f.warn) {
    return { soort: 'aandacht', getal: f.warn, eenheid: f.warn === 1 ? 'wijziging om te beoordelen' : 'wijzigingen om te beoordelen',
      zin: 'Er is iets veranderd. Klopt dit? Eén klik is genoeg.', knop: { label: 'Beoordelen', href: `${f.base}/bewaking#afwijkend` } };
  }
  if (!f.domeinen) {
    return { soort: 'geen_domein', getal: 0, eenheid: 'domeinen bewaakt', zin: 'Bevestig een domein; daarna begint de bewaking vanzelf.', knop: { label: 'Naar domeinen', href: `${f.base}/assets?onderdeel=domeinen` } };
  }
  if (!f.abonnement) {
    return { soort: 'uit', getal: 0, eenheid: 'controles gepland', zin: 'De bewaking loopt alleen met een abonnement. Wat je nu ziet, is de stand van de laatste scan.', knop: { label: 'Kies een pakket', href: `${f.base}/abonnement` } };
  }
  if (!f.laatst) {
    return { soort: 'leren', getal: 0, eenheid: 'afwijkingen', zin: 'De eerste controle loopt. Daarmee leggen we vast wat normaal is voor jouw assets.', knop: bekijk };
  }
  return { soort: 'rustig', getal: 0, eenheid: 'afwijkingen', zin: `Rustig. Laatste controle ${nlDatum(f.laatst)}.`, knop: bekijk };
}

/**
 * Domeinen (bevestigd, met abonnement) waarvan de laatste geslaagde controle ouder is
 * dan `bewakingAchterUur()`. Een domein waarvan de eerste scan nog loopt, telt niet mee.
 */
export async function achterlopendeDomeinen(q: Queryable, organizationId: string, now = new Date(), achterUur = bewakingAchterUur()): Promise<AchterDomein[]> {
  const rows = await many<{ name: string; laatst_ok: Date }>(
    q,
    `SELECT d.name, x.laatst_ok FROM domain d
       CROSS JOIN LATERAL (SELECT max(s.finished_at) AS laatst_ok FROM scan s
                            WHERE s.domain_id = d.id AND s.status = 'klaar' AND (s.check_keys IS NULL OR s.check_keys = $2::text[] OR s.check_keys = $5::text[])) x
      WHERE d.organization_id = $1 AND d.verified_at IS NOT NULL AND x.laatst_ok IS NOT NULL
        AND x.laatst_ok < $3::timestamptz - make_interval(hours => $4)
        AND NOT EXISTS (SELECT 1 FROM scan_opt_out o WHERE o.name = d.name)
        AND EXISTS (SELECT 1 FROM subscription sub WHERE sub.organization_id = d.organization_id
                     AND sub.status IN ('proef', 'actief', 'achterstallig', 'opgezegd'))
      ORDER BY x.laatst_ok, d.name`,
    [organizationId, [...BEWAKING_CHECKS], now, achterUur, [...UUR_CHECKS]],
  );
  return rows.map((r) => ({ name: r.name, laatstOk: r.laatst_ok }));
}

export interface BewakingOverzicht {
  /** Eén getal, één zin, één knop. */
  stand: BewakingStand;
  /** Domeinen die we te lang niet konden controleren ("niet gecontroleerd" is niet "in orde"). */
  achter: AchterDomein[];
  /** Elke dag een korte ronde (standaard), of alleen de wekelijkse scan. */
  dagelijks: boolean;
  /** Hoe vaak we meekijken (snel = uur en 5 minuten, zie bewaking-ritme.ts). */
  ritme: BewakingRitme;
  /** Het ritme in één zin, voor bovenaan de pagina. */
  ritmeZin: string;
  /** Wanneer Qbicle voor het laatst echt keek (een controle, de bereikbaarheid of openbare internetscans). */
  laatstGekeken: Date | null;
  open: BewakingSignaal[];
  /** Normale veranderingen (info) en afgehandelde signalen van de laatste 30 dagen. */
  rustig: BewakingSignaal[];
  agents: BewakingAgent[];
  rondes: BewakingRonde[];
  magBeoordelen: boolean;
  /** Aantal assets waarvan we al weten wat normaal is (minstens één waarneming). */
  bekendNormaal: number;
  /** "Raakt dit nieuws jou?": actief misbruikte lekken van de laatste 30 dagen. */
  nieuws: Dreigingsnieuws;
}

interface SignaalRow {
  wacht_op_meting: boolean;
  id: string;
  feit: string;
  ernst: Ernst;
  titel: string;
  uitleg: string;
  wat_nu: string;
  voor: FeitWaarde | null;
  na: FeitWaarde | null;
  status: SignaalStatus;
  created_at: Date;
  afgehandeld_at: Date | null;
  door: string | null;
  asset_id: string;
  asset_type: string;
  asset_value: string;
}

const label = (type: string, value: string) => (type === 'website' ? value.replace(/^https?:\/\//, '') : value);
const toSignaal = (r: SignaalRow): BewakingSignaal => ({
  wachtOpMeting: r.wacht_op_meting,
  id: r.id,
  feit: r.feit,
  ernst: r.ernst,
  titel: r.titel,
  uitleg: r.uitleg,
  watNu: r.wat_nu,
  voor: r.voor,
  na: r.na,
  status: r.status,
  createdAt: r.created_at,
  afgehandeldAt: r.afgehandeld_at,
  afgehandeldDoor: r.door,
  asset: { id: r.asset_id, label: label(r.asset_type, r.asset_value), type: r.asset_type },
});

// Een signaal hoort bij een asset, of (open poorten) bij een internetadres dat de klant volgt.
const SIGNAAL_SQL = `SELECT s.wacht_op_meting, s.id, s.feit, s.ernst, s.titel, s.uitleg, s.wat_nu, s.voor, s.na, s.status, s.created_at,
                            s.afgehandeld_at, u.email AS door, coalesce(a.id, sa.id) AS asset_id,
                            coalesce(a.type, 'adres') AS asset_type, coalesce(a.value, host(sa.adres)) AS asset_value
                       FROM bewaking_signaal s LEFT JOIN asset a ON a.id = s.asset_id
                       LEFT JOIN shodan_adres sa ON sa.id = s.adres_id
                       LEFT JOIN app_user u ON u.id = s.afgehandeld_door`;

/** Welke checks bij welke agent horen. */
const AGENT_CHECKS: Record<string, string[]> = {
  mail: ['mail.spf', 'mail.dmarc', 'mail.dkim', 'mail.mtasts', 'dns.dnssec', 'dns.caa'],
  certificaat: ['tls.certificate'],
  website: ['web.https_redirect', 'web.headers', 'web.cookies', 'web.version_disclosure', 'web.software', 'web.security_txt'],
};
const AGENT_FEITEN: Record<string, string[]> = {
  mail: ['mail.mx', 'mail.spf', 'mail.dmarc', 'mail.dkim', 'dns.dnssec', 'dns.caa', 'dns.ns'],
  certificaat: ['tls.uitgever', 'tls.certificaat'],
  website: ['web.https', 'web.headers', 'web.software', 'web.hosting', 'web.adressen'],
  ontdekking: ['dns.websites', 'ct.namen', 'ct.uitgevers'],
  bereikbaar: ['web.bereikbaar', 'web.traag'],
  reputatie: ['mail.zwartelijst', 'domein.zwartelijst', 'web.googlewaarschuwing', 'mail.onvindbaar'],
};

export async function getBewaking(p: Platform, userId: string, organizationId: string, opts: { koppelingen?: string[] } = {}): Promise<BewakingOverzicht> {
  const access = await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  return bewakingVoor(p.pool, organizationId, { ...opts, magBeoordelen: can(access, 'bevindingen:accepteren') });
}

export async function bewakingVoor(
  q: Queryable,
  organizationId: string,
  opts: { koppelingen?: string[]; magBeoordelen?: boolean; dagelijks?: boolean; ritme?: BewakingRitme; now?: Date; reputatie?: ReputatieInstelling } = {},
): Promise<BewakingOverzicht> {
  const open = (await many<SignaalRow>(q, `${SIGNAAL_SQL} WHERE s.organization_id = $1 AND s.status IN ('nieuw', 'niet_herkend') AND s.ernst <> 'info'
      ORDER BY CASE s.ernst WHEN 'crit' THEN 0 ELSE 1 END, s.created_at DESC LIMIT 50`, [organizationId])).map(toSignaal);
  const rustig = (await many<SignaalRow>(q, `${SIGNAAL_SQL} WHERE s.organization_id = $1
      AND (s.ernst = 'info' OR s.status IN ('verwacht', 'vanzelf_hersteld'))
      AND coalesce(s.afgehandeld_at, s.created_at) > now() - interval '30 days'
      ORDER BY coalesce(s.afgehandeld_at, s.created_at) DESC LIMIT 30`, [organizationId])).map(toSignaal);

  const rondesRows = await many<{
    id: string; domein: string; at: Date; status: 'klaar' | 'mislukt'; controles: number; niet: number;
    crit: number; warn: number; info: number; nr: number;
  }>(
    q,
    `SELECT s.id, d.name AS domein, coalesce(s.finished_at, s.created_at) AS at, s.status,
            (SELECT count(*)::int FROM check_run c WHERE c.scan_id = s.id) AS controles,
            (SELECT count(*)::int FROM check_run c WHERE c.scan_id = s.id AND c.outcome IN ('unknown', 'error')) AS niet,
            (SELECT count(*)::int FROM bewaking_signaal b WHERE b.scan_id = s.id AND b.ernst = 'crit') AS crit,
            (SELECT count(*)::int FROM bewaking_signaal b WHERE b.scan_id = s.id AND b.ernst = 'warn') AS warn,
            (SELECT count(*)::int FROM bewaking_signaal b WHERE b.scan_id = s.id AND b.ernst = 'info') AS info,
            (SELECT count(*)::int FROM scan e WHERE e.domain_id = s.domain_id AND e.status = 'klaar' AND e.finished_at <= s.finished_at) AS nr
       FROM scan s JOIN domain d ON d.id = s.domain_id
      WHERE d.organization_id = $1 AND s.status IN ('klaar', 'mislukt')
      ORDER BY coalesce(s.finished_at, s.created_at) DESC LIMIT 12`,
    [organizationId],
  );
  const rondes: BewakingRonde[] = rondesRows.map((r) => ({
    scanId: r.id, domein: r.domein, at: r.at, status: r.status, controles: r.controles, nietGelukt: r.niet,
    signalen: { crit: r.crit, warn: r.warn, info: r.info }, leer: r.status === 'klaar' && r.nr === 1,
  }));

  // Per agent: laatste ronde waarin zijn checks echt draaiden.
  const perCheck = await many<{ check_key: string; laatst: Date; n: number }>(
    q,
    // Per check de laatste keer dat hij echt draaide. Niet alleen de laatste ronde: een uurronde
    // doet alleen mail en certificaten, de websitecontroles zitten in de dagelijkse ronde en de scan.
    `SELECT c.check_key, max(s.finished_at) AS laatst, count(DISTINCT s.domain_id)::int AS n
       FROM check_run c JOIN scan s ON s.id = c.scan_id JOIN domain d ON d.id = s.domain_id
      WHERE d.organization_id = $1 AND s.status = 'klaar' AND s.finished_at > now() - interval '8 days'
        AND c.outcome IN ('ok', 'finding', 'not_applicable')
      GROUP BY c.check_key`,
    [organizationId],
  );
  const bekend = await one<{ n: number }>(
    q,
    `SELECT count(DISTINCT w.asset_id)::int AS n FROM asset_waarneming w JOIN asset a ON a.id = w.asset_id WHERE a.organization_id = $1`,
    [organizationId],
  );
  const agentStand = (key: string) => {
    const rows = perCheck.filter((r) => AGENT_CHECKS[key]!.includes(r.check_key));
    const laatst = rows.reduce<Date | null>((m, r) => (!m || r.laatst > m ? r.laatst : m), null);
    return { laatst, controles: rows.reduce((n, r) => n + r.n, 0) };
  };
  const openVan = (key: string) => open.filter((s) => (key === 'poorten' ? s.feit.startsWith('poort.') && s.asset.type === 'adres' : AGENT_FEITEN[key]?.includes(s.feit))).length;
  const dagelijks = opts.dagelijks ?? bewakingDagelijks();
  const tempo: BewakingRitme = dagelijks ? (opts.ritme ?? bewakingRitme()) : 'wekelijks';
  const ritme = ritmeSamenvatting(tempo);
  const bereik = await one<{ laatst: Date | null; n: number; neer: number }>(
    q,
    `SELECT max(b.laatst_at) AS laatst, count(*)::int AS n, count(*) FILTER (WHERE NOT b.ok)::int AS neer
       FROM website_bereikbaarheid b WHERE b.organization_id = $1`,
    [organizationId],
  );
  const poorten = await one<{ laatst: Date | null; n: number }>(
    q,
    `SELECT max(laatst_opgehaald_at) AS laatst, count(*)::int AS n FROM shodan_adres
      WHERE organization_id = $1 AND regel <> 'uitsluiten' AND bewijs_at IS NOT NULL`,
    [organizationId],
  );
  const rep = await reputatieAgent(q, organizationId, opts.reputatie ?? reputatieInstelling());
  const actiefAls = (key: string) => (agentStand(key).laatst ? 'actief' : 'niet_actief') as BewakingAgent['status'];
  const koppelingen = new Set(opts.koppelingen ?? []);
  const base = `/o/${organizationId}`;

  const ontdekking = rondes.find((r) => r.status === 'klaar');
  const ct = await one<{ at: Date | null }>(
    q,
    `SELECT max(w.observed_at) AS at FROM asset_waarneming w JOIN asset a ON a.id = w.asset_id
      WHERE a.organization_id = $1 AND a.type = 'domein' AND w.feiten ? 'ct.namen'`,
    [organizationId],
  );
  const nieuws = await dreigingsnieuwsVoor(q, organizationId);
  const scanPoorten = await poortStand(q, organizationId);
  const nieuwsActief = Boolean(nieuws.stand && Date.now() - new Date(nieuws.stand).getTime() < 3 * 86400000);
  const nieuwsOpen = open.filter((s) => s.feit.startsWith('nieuws.')).length;
  const bereikActief = Boolean(bereik?.laatst && Date.now() - new Date(bereik.laatst).getTime() < 3600000);
  const poortenActief = Boolean(poorten?.n && poorten.laatst);
  const agents: BewakingAgent[] = [
    {
      key: 'bereikbaar', naam: 'Websites bereikbaar', wat: 'Of je websites te openen zijn en het slotje goed staat, zoals een bezoeker ze ziet. Pas na twee mislukte pogingen op rij melden we het, zodat één hapering geen alarm geeft.',
      status: bereikActief ? 'actief' : 'niet_actief', laatst: bereik?.laatst ?? null, controles: bereik?.n ?? 0, open: openVan('bereikbaar'), ritme: ritmeTekst(tempo, 'bereikbaar'),
      ...(bereikActief ? {} : { nodig: { tekst: tempo === 'snel' ? 'Start na de eerste volledige scan, zodra we je websites kennen.' : 'Staat uit. Met het snelle ritme kijken we elke 5 minuten.' } }),
    },
    { ...rep, open: openVan('reputatie') },
    { key: 'mail', naam: 'Mail en domein', wat: 'Nameservers, mailservers, SPF, DMARC, DKIM, DNSSEC en CAA: wie beheert je domein, wie mag namens jullie mailen en waar gaat jullie mail heen.', status: actiefAls('mail'), ...agentStand('mail'), open: openVan('mail'), ritme: ritmeTekst(tempo, 'mail') },
    { key: 'certificaat', naam: 'Certificaten', wat: 'Geldigheid en uitgever van de certificaten. Een onverwachte uitgever kan op overname wijzen.', status: actiefAls('certificaat'), ...agentStand('certificaat'), open: openVan('certificaat'), ritme: ritmeTekst(tempo, 'certificaat') },
    { key: 'website', naam: 'Websites en software', wat: 'Server, hosting, https, beveiligingsinstellingen en zichtbare software met updatestatus.', status: actiefAls('website'), ...agentStand('website'), open: openVan('website'), ritme: ritmeTekst(tempo, 'website') },
    {
      key: 'nieuws', naam: 'Dreigingsnieuws', wat: 'Komt er een lek in het nieuws dat criminelen al misbruiken, dan kijken we meteen of die software bij jullie draait. Alleen versies vergelijken, nooit uitproberen.',
      status: nieuwsActief ? 'actief' : 'niet_actief', laatst: nieuws.stand, controles: nieuws.items.length, open: nieuwsOpen, ritme: ritmeTekst(tempo, 'nieuws'),
      ...(nieuwsActief ? {} : { nodig: { tekst: 'Start zodra de ophaalronde voor het eerst gelukt is.' } }),
    },
    {
      key: 'ontdekking', naam: 'Nieuwe websites en certificaten', wat: 'Ziet of er onder je domein een website bijkomt of verdwijnt, en of iemand een certificaat aanvroeg voor een naam onder je domein (openbare certificaatlogboeken).',
      status: ct?.at ? 'actief' : ontdekking ? 'deels' : 'niet_actief', laatst: ct?.at ?? ontdekking?.at ?? null, controles: ontdekking ? (ct?.at ? 2 : 1) : 0, open: openVan('ontdekking'), ritme: ritmeTekst(tempo, 'ontdekking'),
      ...(ct?.at ? {} : { nodig: { tekst: 'Kijkt nu naar het hoofddomein en www. De certificaatlogboeken lezen we mee vanaf de volgende controle.' } }),
    },
    {
      key: 'poorten', naam: 'Open poorten van buitenaf', wat: 'Welke deuren op jullie eigen internetadressen vanaf internet open staan, zoals extern bureaublad, een camera of een VPN. We scannen zelf niet: we lezen openbare internetscans. Dat kan een paar dagen achterlopen.',
      status: poortenActief ? 'actief' : 'niet_actief', laatst: poorten?.laatst ?? null, controles: poorten?.n ?? 0, open: openVan('poorten'), ritme: ritmeTekst(tempo, 'poorten'),
      ...(poortenActief ? {} : { nodig: { tekst: 'Voeg de internetadressen van je kantoor of servers toe en laat zien dat ze van jullie zijn.', href: `${base}/shodan`, label: 'Adressen toevoegen' } }),
    },
    {
      key: 'aanmeldingen', naam: 'Aanmeldingen en beheer', wat: 'Verdachte aanmeldingen, nieuwe beheerders, doorstuurregels en beleidswijzigingen in Microsoft 365 of Google Workspace.',
      status: 'niet_actief', laatst: null, controles: 0, open: 0, ritme: 'Elk uur, via een alleen-lezen koppeling',
      nodig: koppelingen.has('microsoft365') || koppelingen.has('google')
        ? { tekst: 'Je koppeling staat klaar. Het uitlezen van aanmeldingen komt in versie 1.1.' }
        : { tekst: 'Hiervoor is een alleen-lezen koppeling met Microsoft 365 of Google nodig.', href: `${base}/koppelingen`, label: 'Naar koppelingen' },
    },
    {
      key: 'lekken', naam: 'Gelekte wachtwoorden', wat: 'Of mailadressen van jullie domein opduiken in bekende datalekken.',
      status: 'niet_actief', laatst: null, controles: 0, open: 0, ritme: 'Dagelijks',
      nodig: { tekst: 'Komt later. We kiezen eerst een bron waarvan de licentie dit gebruik toestaat.' },
    },
    scanPoorten.laatst
      ? {
          key: 'apparaten', naam: 'Apparaten en open poorten', wat: 'Nieuwe apparaten op je netwerk en diensten die vanaf internet bereikbaar zijn.',
          status: 'deels', laatst: scanPoorten.laatst, controles: scanPoorten.pogingen, open: scanPoorten.open,
          ritme: scanPoorten.frequentie === 'wekelijks' ? 'Wekelijks, volgens je scanopdracht' : scanPoorten.frequentie === 'maandelijks' ? 'Maandelijks, volgens je scanopdracht' : 'Volgens je scanopdracht',
          nodig: { tekst: 'Open poorten bewaken we met je getekende scanopdracht. Apparaten op je netwerk komen met de Qbicle Connector (maart).', href: `${base}/poortscan`, label: 'Naar poortscan' },
        }
      : {
          key: 'apparaten', naam: 'Apparaten en open poorten', wat: 'Nieuwe apparaten op je netwerk en diensten die vanaf internet bereikbaar zijn.',
          status: 'niet_actief', laatst: null, controles: 0, open: 0, ritme: 'Dagelijks, via de Qbicle Connector of je router',
          nodig: { tekst: 'Komt met de Qbicle Connector (maart). Poorten van buitenaf scannen we alleen met jouw schriftelijke opdracht; dat staat nog uit.', href: `${base}/koppelingen`, label: 'Naar koppelingen' },
        },
  ];

  const now = opts.now ?? new Date();
  const achter = await achterlopendeDomeinen(q, organizationId, now, bewakingAchterUur(dagelijks, tempo));
  const telling = await one<{ domeinen: number; abonnement: boolean }>(
    q,
    `SELECT (SELECT count(*)::int FROM domain d WHERE d.organization_id = $1 AND d.verified_at IS NOT NULL) AS domeinen,
            EXISTS (SELECT 1 FROM subscription sub WHERE sub.organization_id = $1
                     AND sub.status IN ('proef', 'actief', 'achterstallig', 'opgezegd')) AS abonnement`,
    [organizationId],
  );
  const laatsteOk = rondes.find((r) => r.status === 'klaar') ?? null;
  const stand = bewakingStand({
    base,
    domeinen: telling?.domeinen ?? 0,
    abonnement: telling?.abonnement ?? false,
    crit: open.filter((s) => s.ernst === 'crit').length,
    warn: open.filter((s) => s.ernst === 'warn').length,
    achter,
    laatst: laatsteOk?.at ?? null,
  });
  const laatstGekeken = [laatsteOk?.at, bereik?.laatst, rep.laatst, poorten?.laatst, nieuws.stand ? new Date(nieuws.stand) : null]
    .filter((d): d is Date => Boolean(d))
    .reduce<Date | null>((m, d) => (!m || new Date(d) > m ? new Date(d) : m), null);
  return { stand, achter, dagelijks, ritme: tempo, ritmeZin: ritme, laatstGekeken, open, rustig, agents, rondes, magBeoordelen: opts.magBeoordelen ?? false, bekendNormaal: bekend?.n ?? 0, nieuws };
}

/**
 * Tegel "Zwarte lijsten en waarschuwingen" (marktdienst Website en mail bereikbaar). Eerlijk over
 * wat we niet controleren: zonder licentie (sleutel) is het "niet gecontroleerd", nooit "in orde".
 */
async function reputatieAgent(q: Queryable, organizationId: string, inst: ReputatieInstelling): Promise<Omit<BewakingAgent, 'open'>> {
  const basis = {
    key: 'reputatie',
    naam: 'Zwarte lijsten en waarschuwingen',
    wat: 'Of jullie mailserver of domein op een spamlijst staat, of Google bezoekers waarschuwt voor je website, en of je mailserver te vinden is. Alleen een melding als er iets mis is.',
  };
  if (!inst.aan) {
    return { ...basis, status: 'niet_actief', laatst: null, controles: 0, ritme: 'Nog niet actief', nodig: { tekst: 'Komt eraan. Niet gecontroleerd is niet hetzelfde als in orde.' } };
  }
  const r = await one<{ laatst: Date | null; n: number; niet: number }>(
    q,
    `SELECT (SELECT max(greatest(lijst_at, webrisk_at)) FROM reputatie_ronde WHERE organization_id = $1) AS laatst,
            count(*)::int AS n, count(*) FILTER (WHERE stand = 'niet_gecontroleerd')::int AS niet
       FROM reputatie_stand WHERE organization_id = $1`,
    [organizationId],
  );
  const missend = [!inst.spamhausSleutel ? 'spamlijsten' : null, !inst.webRiskSleutel ? 'waarschuwingen van Google' : null].filter(Boolean);
  const ritme = `Elk${inst.lijstMinuten === 60 ? ' uur' : 'e ' + inst.lijstMinuten + ' minuten'}${inst.webRiskSleutel ? `, Google elke ${Math.round(inst.webRiskMinuten / 60)} uur` : ''}`;
  const laatst = r?.laatst ?? null;
  const nodig = !laatst
    ? { tekst: 'Start na de eerste volledige scan, zodra we je domein kennen.' }
    : missend.length
      ? { tekst: `We controleren nu alleen of je mailserver te vinden is. ${missend.join(' en ').replace(/^./, (c) => c.toUpperCase())}: nog niet gecontroleerd.` }
      : r!.niet
        ? { tekst: `${r!.niet} ${r!.niet === 1 ? 'controle' : 'controles'} lukte de laatste keer niet. We proberen het vanzelf opnieuw; dit zegt niets over je mail of website.` }
        : undefined;
  return {
    ...basis,
    status: !laatst ? 'niet_actief' : missend.length || r!.niet ? 'deels' : 'actief',
    laatst,
    controles: r?.n ?? 0,
    ritme,
    ...(nodig ? { nodig } : {}),
  };
}

export type Oordeel = 'verwacht' | 'niet_herkend';

/** "Dit klopt" of "Dit herken ik niet". Niet herkend wordt urgent en blijft open. */
export async function beoordeelSignaal(
  p: Platform,
  actor: Actor & { userId: string },
  organizationId: string,
  signaalId: string,
  oordeel: Oordeel,
): Promise<{ status: SignaalStatus }> {
  await authorize(p.pool, actor.userId, organizationId, 'bevindingen:accepteren');
  if (!isUuid(signaalId)) throw notFound('Dit signaal');
  if (oordeel !== 'verwacht' && oordeel !== 'niet_herkend') throw new PlatformError('ongeldige_invoer', 'Kies "Dit klopt" of "Dit herken ik niet".');
  const r = await one<{ id: string; titel: string }>(
    p.pool,
    oordeel === 'verwacht'
      ? `UPDATE bewaking_signaal SET status = 'verwacht', afgehandeld_at = now(), afgehandeld_door = $3
          WHERE id = $1 AND organization_id = $2 AND status IN ('nieuw', 'niet_herkend') RETURNING id, titel`
      : `UPDATE bewaking_signaal SET status = 'niet_herkend', ernst = 'crit', afgehandeld_door = $3
          WHERE id = $1 AND organization_id = $2 AND status IN ('nieuw', 'niet_herkend') RETURNING id, titel`,
    [signaalId, organizationId, actor.userId],
  );
  if (!r) throw notFound('Dit signaal');
  await audit(p.pool, actor, { organizationId, action: 'bewaking.beoordeeld', subject: signaalId, detail: { oordeel, titel: r.titel } });
  return { status: oordeel };
}
