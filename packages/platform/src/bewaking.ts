import type pg from 'pg';
import type { ScanReport } from '@qbicle/scanner';
import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { many, one, type Queryable } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import { authorize, isUuid } from './organizations.ts';
import { can } from './roles.ts';
import { NORMAAL_VENSTER, signalenVoorAsset, sorteerSignalen, waarnemingen, type Ernst, type FeitWaarde, type Feiten } from './bewaking-regels.ts';
import { dreigingsnieuwsVoor, type Dreigingsnieuws } from './dreigingsnieuws.ts';

export * from './bewaking-regels.ts';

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
  const res: BewaakResultaat = { waarnemingen: 0, melden: [], info: 0, hersteld: 0 };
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
      [assetId, job.id, NORMAAL_VENSTER],
    );
    await client.query(
      `INSERT INTO asset_waarneming (asset_id, scan_id, observed_at, feiten) VALUES ($1, $2, $3, $4)
       ON CONFLICT (asset_id, scan_id) DO UPDATE SET feiten = EXCLUDED.feiten, observed_at = EXCLUDED.observed_at`,
      [assetId, job.id, now, JSON.stringify(w.feiten)],
    );
    res.waarnemingen++;

    // Vanzelf hersteld: een open signaal waarvan de oude waarde terug is.
    const open = await many<{ id: string; feit: string; voor: FeitWaarde }>(
      client,
      `SELECT id, feit, voor FROM bewaking_signaal WHERE asset_id = $1 AND status IN ('nieuw', 'niet_herkend')`,
      [assetId],
    );
    for (const o of open) {
      const nu = w.feiten[o.feit];
      if (nu !== undefined && JSON.stringify(nu) === JSON.stringify(o.voor)) {
        await client.query(`UPDATE bewaking_signaal SET status = 'vanzelf_hersteld', afgehandeld_at = $2 WHERE id = $1`, [o.id, now]);
        res.hersteld++;
      }
    }

    for (const s of signalenVoorAsset(w.asset, w.feiten, eerder.map((e) => e.feiten), { caa })) {
      // Eén open signaal per asset en feit: een volgende wijziging werkt het bij.
      const r = await one<{ id: string }>(
        client,
        `INSERT INTO bewaking_signaal AS x (organization_id, asset_id, scan_id, feit, ernst, titel, uitleg, wat_nu, voor, na, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (asset_id, feit) WHERE status IN ('nieuw', 'niet_herkend') DO UPDATE SET
           scan_id = EXCLUDED.scan_id, titel = EXCLUDED.titel, uitleg = EXCLUDED.uitleg, wat_nu = EXCLUDED.wat_nu,
           na = EXCLUDED.na, gemaild_at = NULL,
           ernst = CASE WHEN x.status = 'niet_herkend' THEN 'crit' ELSE EXCLUDED.ernst END
         RETURNING id`,
        [job.organizationId, assetId, job.id, s.feit, s.ernst, s.titel, s.uitleg, s.watNu, JSON.stringify(s.voor), JSON.stringify(s.na), now],
      );
      if (s.ernst === 'info') res.info++;
      else res.melden.push({ id: r!.id, ernst: s.ernst, titel: s.titel });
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

export interface BewakingOverzicht {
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

const SIGNAAL_SQL = `SELECT s.id, s.feit, s.ernst, s.titel, s.uitleg, s.wat_nu, s.voor, s.na, s.status, s.created_at,
                            s.afgehandeld_at, u.email AS door, a.id AS asset_id, a.type AS asset_type, a.value AS asset_value
                       FROM bewaking_signaal s JOIN asset a ON a.id = s.asset_id
                       LEFT JOIN app_user u ON u.id = s.afgehandeld_door`;

/** Welke checks bij welke agent horen. */
const AGENT_CHECKS: Record<string, string[]> = {
  mail: ['mail.spf', 'mail.dmarc', 'mail.dkim', 'dns.dnssec', 'dns.caa'],
  certificaat: ['tls.certificate'],
  website: ['web.https_redirect', 'web.headers', 'web.cookies', 'web.version_disclosure', 'web.software', 'web.security_txt'],
};
const AGENT_FEITEN: Record<string, string[]> = {
  mail: ['mail.mx', 'mail.spf', 'mail.dmarc', 'mail.dkim', 'dns.dnssec', 'dns.caa'],
  certificaat: ['tls.uitgever', 'tls.certificaat'],
  website: ['web.https', 'web.headers', 'web.software', 'web.hosting', 'web.adressen'],
  ontdekking: ['dns.websites', 'ct.namen', 'ct.uitgevers'],
};

export async function getBewaking(p: Platform, userId: string, organizationId: string, opts: { koppelingen?: string[] } = {}): Promise<BewakingOverzicht> {
  const access = await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  return bewakingVoor(p.pool, organizationId, { ...opts, magBeoordelen: can(access, 'bevindingen:accepteren') });
}

export async function bewakingVoor(q: Queryable, organizationId: string, opts: { koppelingen?: string[]; magBeoordelen?: boolean } = {}): Promise<BewakingOverzicht> {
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
    `WITH laatste AS (
       SELECT DISTINCT ON (s.domain_id) s.id FROM scan s JOIN domain d ON d.id = s.domain_id
        WHERE d.organization_id = $1 AND s.status = 'klaar' ORDER BY s.domain_id, s.finished_at DESC)
     SELECT c.check_key, max(s.finished_at) AS laatst, count(*)::int AS n
       FROM check_run c JOIN scan s ON s.id = c.scan_id
      WHERE c.scan_id IN (SELECT id FROM laatste) AND c.outcome IN ('ok', 'finding', 'not_applicable')
      GROUP BY c.check_key`,
    [organizationId],
  );
  const bekend = await one<{ n: number }>(
    q,
    `SELECT count(DISTINCT w.asset_id)::int AS n FROM asset_waarneming w JOIN asset a ON a.id = w.asset_id WHERE a.organization_id = $1`,
    [organizationId],
  );
  const stand = (key: string) => {
    const rows = perCheck.filter((r) => AGENT_CHECKS[key]!.includes(r.check_key));
    const laatst = rows.reduce<Date | null>((m, r) => (!m || r.laatst > m ? r.laatst : m), null);
    return { laatst, controles: rows.reduce((n, r) => n + r.n, 0) };
  };
  const openVan = (key: string) => open.filter((s) => AGENT_FEITEN[key]?.includes(s.feit)).length;
  const ritme = 'Elke week, van buitenaf';
  const actiefAls = (key: string) => (stand(key).laatst ? 'actief' : 'niet_actief') as BewakingAgent['status'];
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
  const nieuwsActief = Boolean(nieuws.stand && Date.now() - new Date(nieuws.stand).getTime() < 3 * 86400000);
  const nieuwsOpen = open.filter((s) => s.feit.startsWith('nieuws.')).length;
  const agents: BewakingAgent[] = [
    { key: 'mail', naam: 'Mail en domein', wat: 'Mailservers, SPF, DMARC, DKIM, DNSSEC en CAA: wie mag namens jullie mailen en waar gaat jullie mail heen.', status: actiefAls('mail'), ...stand('mail'), open: openVan('mail'), ritme },
    { key: 'certificaat', naam: 'Certificaten', wat: 'Geldigheid en uitgever van de certificaten. Een onverwachte uitgever kan op overname wijzen.', status: actiefAls('certificaat'), ...stand('certificaat'), open: openVan('certificaat'), ritme },
    { key: 'website', naam: 'Websites en software', wat: 'Server, hosting, https, beveiligingsinstellingen en zichtbare software met updatestatus.', status: actiefAls('website'), ...stand('website'), open: openVan('website'), ritme },
    {
      key: 'nieuws', naam: 'Dreigingsnieuws', wat: 'Komt er een lek in het nieuws dat criminelen al misbruiken, dan kijken we meteen of die software bij jullie draait. Alleen versies vergelijken, nooit uitproberen.',
      status: nieuwsActief ? 'actief' : 'niet_actief', laatst: nieuws.stand, controles: nieuws.items.length, open: nieuwsOpen, ritme: 'Elke dag, uit de CISA-lijst van actief misbruikte lekken',
      ...(nieuwsActief ? {} : { nodig: { tekst: 'Start zodra de dagelijkse ophaalronde voor het eerst gelukt is.' } }),
    },
    {
      key: 'ontdekking', naam: 'Nieuwe websites en certificaten', wat: 'Ziet of er onder je domein een website bijkomt of verdwijnt, en of iemand een certificaat aanvroeg voor een naam onder je domein (openbare certificaatlogboeken).',
      status: ct?.at ? 'actief' : ontdekking ? 'deels' : 'niet_actief', laatst: ct?.at ?? ontdekking?.at ?? null, controles: ontdekking ? (ct?.at ? 2 : 1) : 0, open: openVan('ontdekking'), ritme,
      ...(ct?.at ? {} : { nodig: { tekst: 'Kijkt nu naar het hoofddomein en www. De certificaatlogboeken lezen we mee vanaf de volgende controle.' } }),
    },
    {
      key: 'aanmeldingen', naam: 'Aanmeldingen en beheer', wat: 'Verdachte aanmeldingen, nieuwe beheerders, doorstuurregels en beleidswijzigingen in Microsoft 365 of Google Workspace.',
      status: 'niet_actief', laatst: null, controles: 0, open: 0, ritme: 'Elk uur, via een alleen-lezen koppeling',
      nodig: koppelingen.has('microsoft365') || koppelingen.has('google')
        ? { tekst: 'Je koppeling staat klaar. Het uitlezen van aanmeldingen komt in een volgende versie.' }
        : { tekst: 'Hiervoor is een alleen-lezen koppeling met Microsoft 365 of Google nodig.', href: `${base}/koppelingen`, label: 'Naar koppelingen' },
    },
    {
      key: 'lekken', naam: 'Gelekte wachtwoorden', wat: 'Of mailadressen van jullie domein opduiken in bekende datalekken.',
      status: 'niet_actief', laatst: null, controles: 0, open: 0, ritme: 'Dagelijks',
      nodig: { tekst: 'Komt later. We kiezen eerst een bron waarvan de licentie dit gebruik toestaat.' },
    },
    {
      key: 'apparaten', naam: 'Apparaten en open poorten', wat: 'Nieuwe apparaten op je netwerk en diensten die vanaf internet bereikbaar zijn.',
      status: 'niet_actief', laatst: null, controles: 0, open: 0, ritme: 'Dagelijks, via de Qbicle Connector of je router',
      nodig: { tekst: 'Hiervoor is de Qbicle Connector of een routerkoppeling nodig (bèta).', href: `${base}/koppelingen`, label: 'Naar koppelingen' },
    },
  ];

  return { open, rustig, agents, rondes, magBeoordelen: opts.magBeoordelen ?? false, bekendNormaal: bekend?.n ?? 0, nieuws };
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
