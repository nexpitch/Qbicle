import { createHash } from 'node:crypto';
import type pg from 'pg';
import { bewaakScan, herberekenEigenaren, many, one, pasNagemaaktOordelenToe, platformKeuzeVan, verifyChecklistAfterScan, type BewaakResultaat, type Feiten, type VerifyResult } from '@qbicle/platform';
import { buildWebProfiles, fingerprint, mailAssetGroepen, type NagemaaktDomein, type ScanReport, type VerwantDomein } from '@qbicle/scanner';
import { herinneringVoor, type Finding } from '@qbicle/score';

/**
 * Schrijft het rapport van één scan weg: assets, checks, bevindingen en score.
 *
 * Regels:
 * - Een bevinding die terugkomt, werkt de open rij bij (laatst gezien).
 * - Een bevinding verdwijnt alleen als "opgelost" als dezelfde check op hetzelfde
 *   asset deze keer echt is uitgevoerd (ok of finding). Kon de check niet
 *   (unknown, error), dan weten we het niet en blijft de bevinding open.
 * - Komt een opgeloste bevinding later terug, dan is dat een nieuwe rij, zodat
 *   de trend over de afgelopen weken klopt.
 * - Een hercontrole (job.checkKeys) draait alleen een paar checks: geen score,
 *   geen websites als verdwenen markeren, geen mail na de eerste scan.
 * - Alles in één transactie, samen met het afronden van de scan. Is de scan
 *   intussen door iemand anders opgepakt, dan slaan we niets op.
 */

export interface ScanJob {
  id: string;
  domainId: string;
  domainName: string;
  organizationId: string;
  maxLevel: 0 | 1;
  attempts: number;
  claimedBy: string;
  /** Hercontrole: alleen deze checks (null = volledige scan). */
  checkKeys?: string[] | null;
  /** "Controleer nu" (of de automatische herhaling daarvan) voor deze bevinding. */
  findingId?: string | null;
}

export interface StoreResult {
  assets: number;
  checks: number;
  nieuw: number;
  bijgewerkt: number;
  opgelost: number;
  urgency: number;
  /** De eerste geslaagde scan van dit domein (dan mailen we de klant). */
  eerste: boolean;
  /** Aantal acties uit het scoremodel. */
  acties: number;
  /** Nieuwe bevindingen met een vervaldatum (security.txt, certificaat): daarvoor sturen we een herinnering. */
  herinneringen: { findingId: string; assetId: string; key: string; title: string; detail: string }[];
  /** Nagemaakte domeinen ("niet van ons") waar iets aan veranderde: die melden we. */
  nagemaaktVeranderd: { domein: string; verandering: string }[];
  /** Uitgestelde acties: weer open (einddatum voorbij) of binnen 14 dagen afgelopen. Daarvoor sturen we een mail. */
  uitstel: Pick<VerifyResult, 'uitstelVerlopen' | 'uitstelBijnaVerlopen'>;
  /** Bewaking: waarnemingen en signalen (afwijkingen van normaal). */
  bewaking: BewaakResultaat;
}

export class StaleScanError extends Error {
  constructor(scanId: string) {
    super(`Scan ${scanId} is niet meer van deze worker; resultaat niet opgeslagen.`);
  }
}

const assetKey = (type: string, value: string) => `${type}|${value}`;

/** Unieke vingerafdruk per episode: zelfde fout die na oplossen terugkomt, krijgt een nieuwe rij. */
export function episodeFingerprint(assetId: string, scanFingerprint: string, firstSeen: Date): string {
  return createHash('sha256').update(`${assetId}|${scanFingerprint}|${firstSeen.toISOString()}`).digest('hex').slice(0, 40);
}

export async function storeScanReport(
  client: pg.PoolClient,
  job: ScanJob,
  report: ScanReport,
  opts: { domeinFeiten?: Feiten } = {},
): Promise<StoreResult> {
  const now = new Date(report.finishedAt);

  const mine = await one<{ id: string }>(
    client,
    "SELECT id FROM scan WHERE id = $1 AND status = 'bezig' AND claimed_by = $2 FOR UPDATE",
    [job.id, job.claimedBy],
  );
  if (!mine) throw new StaleScanError(job.id);

  // 1. Assets ----------------------------------------------------------------------
  const assetIds = new Map<string, string>();
  for (const a of report.assets) {
    const r = await one<{ id: string }>(
      client,
      `INSERT INTO asset AS x (organization_id, domain_id, type, value, source, visibility, exposure, status, first_seen, last_seen)
       VALUES ($1, $2, $3, $4, 'scanner', $5, 'internet', 'actief', $6, $6)
       ON CONFLICT (organization_id, type, value) DO UPDATE SET
         last_seen = EXCLUDED.last_seen, status = 'actief',
         domain_id = coalesce(x.domain_id, EXCLUDED.domain_id),
         visibility = coalesce(x.visibility, EXCLUDED.visibility),
         exposure = CASE WHEN x.exposure = 'onbekend' THEN 'internet' ELSE x.exposure END
       RETURNING id`,
      [job.organizationId, job.domainId, a.type, a.value, a.visibility, now],
    );
    assetIds.set(assetKey(a.type, a.value), r!.id);
  }

  // Websites die de scanner eerder vond en nu met zekerheid niet meer: verdwenen.
  // Alleen als het opzoeken van alle websites lukte; anders weten we het niet.
  const partial = Boolean(job.checkKeys?.length);
  const discoveryComplete = !partial && report.maxLevel >= 1 && report.websites.every((w) => w.status !== 'onbekend');
  if (discoveryComplete) {
    await client.query(
      `UPDATE asset SET status = 'verdwenen'
        WHERE organization_id = $1 AND domain_id = $2 AND source = 'scanner' AND type = 'website'
          AND status = 'actief' AND NOT (id = ANY($3::uuid[]))`,
      [job.organizationId, job.domainId, [...assetIds.values()]],
    );
  }

  // E-mail: één asset per maildienst met de MX-records als detail (30-11). Oude assets
  // van één MX-server (vóór 30-11) gaan op in het asset van hun dienst, met hun bevindingen.
  for (const g of mailAssetGroepen(report.domain, report.checks)) {
    const assetId = assetIds.get(assetKey('mailserver', g.value));
    if (!assetId) continue;
    await client.query(
      `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty)
       VALUES ($1, 'mail.mx', $2, $3, 'vastgesteld')
       ON CONFLICT (asset_id, key) DO UPDATE SET value = EXCLUDED.value, observed_at = EXCLUDED.observed_at, certainty = EXCLUDED.certainty`,
      [assetId, JSON.stringify(g.records), now],
    );
    await voegMailserversSamen(client, job.organizationId, job.domainId, assetId, g.records.map((r) => r.host));
  }

  // Mailservers die niet meer in de MX staan: verdwenen. Alleen als de MX-opvraging
  // deze keer echt lukte (ok of zeker geen MX); bij een storing weten we het niet.
  const mx = report.checks.find((c) => c.checkKey === 'mail.mx');
  if (!partial && mx && (mx.outcome === 'ok' || mx.outcome === 'not_applicable')) {
    await client.query(
      `UPDATE asset SET status = 'verdwenen'
        WHERE organization_id = $1 AND domain_id = $2 AND source = 'scanner' AND type = 'mailserver'
          AND status = 'actief' AND NOT (id = ANY($3::uuid[]))`,
      [job.organizationId, job.domainId, [...assetIds.values()]],
    );
  }

  // Subdomeinen: wat we erover weten (bron, doorverwijzing) bij het asset. Verdwenen alleen
  // als de zoektocht compleet was (certificaatlogboek antwoordde); anders weten we het niet.
  if (!partial && report.subdomeinen) {
    for (const sd of report.subdomeinen.subdomeinen) {
      const assetId = assetIds.get(assetKey('subdomein', sd.naam));
      if (!assetId) continue;
      await client.query(
        `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty)
         VALUES ($1, 'subdomein.info', $2, $3, 'vastgesteld')
         ON CONFLICT (asset_id, key) DO UPDATE SET value = EXCLUDED.value, observed_at = EXCLUDED.observed_at, certainty = EXCLUDED.certainty`,
        [assetId, JSON.stringify({ bronnen: sd.bronnen, cname: sd.cname, adressen: sd.adressen.length }), now],
      );
    }
    if (report.subdomeinen.certificaatlogboek) {
      await client.query(
        `UPDATE asset SET status = 'verdwenen'
          WHERE organization_id = $1 AND domain_id = $2 AND source IN ('scanner') AND type = 'subdomein'
            AND status = 'actief' AND NOT (id = ANY($3::uuid[]))`,
        [job.organizationId, job.domainId, [...assetIds.values()]],
      );
    }
  }

  // 2. Checks ----------------------------------------------------------------------
  await client.query('DELETE FROM check_run WHERE scan_id = $1', [job.id]);
  const completed = new Set<string>();
  for (const c of report.checks) {
    const assetId = assetIds.get(assetKey(c.asset.type, c.asset.value));
    if (!assetId) continue;
    await client.query(
      `INSERT INTO check_run (scan_id, asset_id, check_key, level, outcome, message, duration_ms)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (scan_id, asset_id, check_key) DO NOTHING`,
      [job.id, assetId, c.checkKey, c.level, c.outcome, c.message?.slice(0, 2000) ?? null, c.durationMs],
    );
    if (c.outcome === 'ok' || c.outcome === 'finding') completed.add(`${assetId}|${c.checkKey}`);
  }

  // "Niet van ons", maar het stuurt wel door naar jullie website: volgen als nagemaakt domein.
  const domeinAssetIdVoorExtra = assetIds.get(assetKey('domein', report.domain));
  const extra: Finding[] = [];
  if (!partial && domeinAssetIdVoorExtra && report.verwanteDomeinen) {
    const afgewezen = new Set(
      (await many<{ domein: string }>(client, 'SELECT domein FROM domein_suggestie_afgewezen WHERE organization_id = $1', [job.organizationId])).map((r) => r.domein),
    );
    extra.push(...doorstuurBevindingen(report.domain, report.verwanteDomeinen, afgewezen));
    completed.add(`${domeinAssetIdVoorExtra}|domein.verwant`);
  }

  // 3. Bevindingen -----------------------------------------------------------------
  let nieuw = 0;
  const herinneringen: StoreResult['herinneringen'] = [];
  let bijgewerkt = 0;
  const seen = new Set<string>();
  for (const f of [...report.findings, ...extra]) {
    const assetId = assetIds.get(assetKey(f.asset.type, f.asset.value));
    if (!assetId) continue;
    seen.add(`${assetId}|${f.fingerprint}`);
    const sources = JSON.stringify((f.sources ?? []).filter((s) => typeof s?.url === 'string' && s.url.startsWith('https://')));
    const open = await one<{ id: string }>(
      client,
      'SELECT id FROM finding WHERE asset_id = $1 AND scan_fingerprint = $2 AND resolved_at IS NULL',
      [assetId, f.fingerprint],
    );
    let findingId: string;
    if (open) {
      await client.query(
        `UPDATE finding SET last_seen = $2, certainty = $3, title = $4, detail = $5, sources = $6,
                finding_key = $7, check_key = $8, last_scan_id = $9, owner = $10, platform = $11 WHERE id = $1`,
        [open.id, now, f.certainty, f.title, f.detail, sources, f.key, f.checkKey, job.id, f.owner ?? null, platformOf(f)],
      );
      findingId = open.id;
      bijgewerkt++;
    } else {
      const r = await one<{ id: string }>(
        client,
        `INSERT INTO finding (asset_id, check_key, finding_key, fingerprint, scan_fingerprint, certainty, title, detail,
                              sources, first_seen, last_seen, last_scan_id, owner, platform)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $11, $12, $13) RETURNING id`,
        [assetId, f.checkKey, f.key, episodeFingerprint(assetId, f.fingerprint, now), f.fingerprint, f.certainty,
          f.title, f.detail, sources, now, job.id, f.owner ?? null, platformOf(f)],
      );
      findingId = r!.id;
      nieuw++;
      if (herinneringVoor(f.key)) herinneringen.push({ findingId, assetId, key: f.key, title: f.title, detail: f.detail });
    }
    await storeVulns(client, findingId, f);
  }

  // Opgelost: open bevindingen van de scanner op deze assets, waarvan de check nu
  // wel draaide maar de bevinding niet meer zag.
  const candidates = await many<{ id: string; asset_id: string; check_key: string; scan_fingerprint: string }>(
    client,
    `SELECT id, asset_id, check_key, scan_fingerprint FROM finding
      WHERE asset_id = ANY($1::uuid[]) AND resolved_at IS NULL AND scan_fingerprint IS NOT NULL`,
    [[...assetIds.values()]],
  );
  const toResolve = candidates
    .filter((c) => completed.has(`${c.asset_id}|${c.check_key}`) && !seen.has(`${c.asset_id}|${c.scan_fingerprint}`))
    .map((c) => c.id);
  if (toResolve.length) {
    await client.query('UPDATE finding SET resolved_at = $2, resolved_scan_id = $3 WHERE id = ANY($1::uuid[])', [toResolve, now, job.id]);
  }

  // Software- en serverprofiel per website (wat draait er, krijgt het updates, welke maatregelen).
  // Alleen als de softwarecheck deze keer echt keek; anders blijft het vorige profiel staan.
  for (const prof of buildWebProfiles(report.checks)) {
    const assetId = assetIds.get(assetKey('website', prof.website));
    const sw = report.checks.find((c) => c.checkKey === 'web.software' && c.asset.value === prof.website);
    if (!assetId || !sw || !['ok', 'finding', 'not_applicable'].includes(sw.outcome)) continue;
    await client.query(
      `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty)
       VALUES ($1, 'web.profiel', $2, $3, 'vastgesteld')
       ON CONFLICT (asset_id, key) DO UPDATE SET value = EXCLUDED.value, observed_at = EXCLUDED.observed_at, certainty = EXCLUDED.certainty`,
      [assetId, JSON.stringify(prof), now],
    );
  }

  // Heeft de klant het platform zelf bevestigd of verbeterd, dan gaat dat voor op de herkenning:
  // de eigenaar van de open bevindingen volgt die keuze.
  for (const a of report.assets.filter((x) => x.type === 'website')) {
    const assetId = assetIds.get(assetKey('website', a.value));
    if (assetId && (await platformKeuzeVan(client, assetId))) await herberekenEigenaren(client, assetId);
  }

  // Toegankelijkheid van de voorpagina (eigen tabblad bij de website, telt niet mee in de score).
  // Alleen als de check deze keer een rapport maakte; anders blijft het vorige staan.
  for (const c of report.checks) {
    if (c.checkKey !== 'web.toegankelijkheid' || !c.evidence.toegankelijkheid) continue;
    const assetId = assetIds.get(assetKey('website', c.asset.value));
    if (!assetId) continue;
    await client.query(
      `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty)
       VALUES ($1, 'web.toegankelijkheid', $2, $3, 'vastgesteld')
       ON CONFLICT (asset_id, key) DO UPDATE SET value = EXCLUDED.value, observed_at = EXCLUDED.observed_at, certainty = EXCLUDED.certainty`,
      [assetId, JSON.stringify(c.evidence.toegankelijkheid), now],
    );
  }

  // Vindbaarheid voor zoekmachines en AI (eigen tabblad, telt niet mee in de score). Zelfde regel:
  // alleen als de check deze keer een rapport maakte.
  for (const c of report.checks) {
    if (c.checkKey !== 'web.vindbaarheid' || !c.evidence.vindbaarheid) continue;
    const assetId = assetIds.get(assetKey('website', c.asset.value));
    if (!assetId) continue;
    await client.query(
      `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty)
       VALUES ($1, 'web.vindbaarheid', $2, $3, 'vastgesteld')
       ON CONFLICT (asset_id, key) DO UPDATE SET value = EXCLUDED.value, observed_at = EXCLUDED.observed_at, certainty = EXCLUDED.certainty`,
      [assetId, JSON.stringify(c.evidence.vindbaarheid), now],
    );
  }

  // Inlogpagina's per website of subdomein, voor het overzicht "Wat we voor je bewaken".
  // Alleen als de controle deze keer echt keek.
  for (const c of report.checks) {
    if ((c.checkKey !== 'web.inlog' && c.checkKey !== 'subdomein.website') || !['ok', 'finding', 'not_applicable'].includes(c.outcome)) continue;
    const assetId = assetIds.get(assetKey(c.asset.type, c.asset.value));
    if (!assetId) continue;
    const inlog = (c.evidence as { inlog?: unknown }).inlog;
    if (inlog) {
      await client.query(
        `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty)
         VALUES ($1, 'inlog', $2, $3, 'vastgesteld')
         ON CONFLICT (asset_id, key) DO UPDATE SET value = EXCLUDED.value, observed_at = EXCLUDED.observed_at, certainty = EXCLUDED.certainty`,
        [assetId, JSON.stringify(inlog), now],
      );
    } else {
      await client.query(`DELETE FROM asset_attribute WHERE asset_id = $1 AND key = 'inlog'`, [assetId]);
    }
  }

  // Doorstuurwebsites (nexpitch.com -> www.nexpitch.com): onthouden bij de website die
  // doorstuurt, zodat het dashboard ze als één website toont. Alleen na een volledige scan.
  if (!partial && report.websiteAliassen) {
    for (const a of report.assets.filter((x) => x.type === 'website')) {
      const assetId = assetIds.get(assetKey('website', a.value));
      if (!assetId) continue;
      const doel = report.websiteAliassen[a.value];
      if (doel) {
        await client.query(
          `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty)
           VALUES ($1, 'web.zelfde_als', $2, $3, 'vastgesteld')
           ON CONFLICT (asset_id, key) DO UPDATE SET value = EXCLUDED.value, observed_at = EXCLUDED.observed_at, certainty = EXCLUDED.certainty`,
          [assetId, JSON.stringify(doel), now],
        );
      } else {
        await client.query(`DELETE FROM asset_attribute WHERE asset_id = $1 AND key = 'web.zelfde_als'`, [assetId]);
      }
    }
  }

  // Verwante domeinen ("Hoort dit ook bij jullie?") bij het domein zelf. Alleen als de
  // scanner ze deze keer echt naliep; anders blijft de vorige stand staan.
  const domeinAssetId = assetIds.get(assetKey('domein', report.domain));
  if (domeinAssetId && report.verwanteDomeinen) {
    await client.query(
      `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty)
       VALUES ($1, 'domein.verwant', $2, $3, 'vastgesteld')
       ON CONFLICT (asset_id, key) DO UPDATE SET value = EXCLUDED.value, observed_at = EXCLUDED.observed_at, certainty = EXCLUDED.certainty`,
      [domeinAssetId, JSON.stringify(report.verwanteDomeinen), now],
    );
  }

  // Nagemaakte domeinen en de MX-uitkomst bij het domein, voor het overzicht
  // E-mailbescherming. Alleen als de check deze keer echt lukte.
  const nagemaakt = report.checks.find((c) => c.checkKey === 'mail.nagemaakt');
  if (domeinAssetId && nagemaakt && (nagemaakt.outcome === 'ok' || nagemaakt.outcome === 'finding')) {
    await client.query(
      `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty)
       VALUES ($1, 'domein.nagemaakt', $2, $3, 'mogelijk')
       ON CONFLICT (asset_id, key) DO UPDATE SET value = EXCLUDED.value, observed_at = EXCLUDED.observed_at, certainty = EXCLUDED.certainty`,
      [domeinAssetId, JSON.stringify({ gecontroleerd: nagemaakt.evidence.gecontroleerd, nagemaakt: nagemaakt.evidence.nagemaakt }), now],
    );
  }
  // Oordelen van de klant ("van ons" / "niet van ons") toepassen; veranderingen melden.
  const nagemaaktVeranderd =
    nagemaakt && (nagemaakt.outcome === 'ok' || nagemaakt.outcome === 'finding') && Array.isArray(nagemaakt.evidence.nagemaakt)
      ? await pasNagemaaktOordelenToe(client, job.organizationId, nagemaakt.evidence.nagemaakt as NagemaaktDomein[], now)
      : [];


  // 4. Bewaking: wat is er anders dan normaal? ----------------------------------------
  const bewaking = await bewaakScan(client, { id: job.id, organizationId: job.organizationId }, report, assetIds, opts);

  // 5. Score en afronden -----------------------------------------------------------
  const eerdere = await one<{ n: number }>(
    client,
    "SELECT count(*)::int AS n FROM scan WHERE domain_id = $1 AND status = 'klaar' AND id <> $2",
    [job.domainId, job.id],
  );
  const s = report.score;
  // Een hercontrole draait maar een paar checks; die score zegt niets over het geheel.
  if (!partial) await client.query(
    `INSERT INTO score_snapshot (scan_id, urgency, band, coverage_pct, model_version, detail)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (scan_id) DO UPDATE SET urgency = EXCLUDED.urgency, band = EXCLUDED.band,
       coverage_pct = EXCLUDED.coverage_pct, model_version = EXCLUDED.model_version, detail = EXCLUDED.detail, created_at = now()`,
    [job.id, s.urgency, s.band.key, s.coverage.pct, s.modelVersion, JSON.stringify(s)],
  );
  await client.query(
    `UPDATE scan SET status = 'klaar', finished_at = $2, scanner_version = $3, error = NULL,
            max_level = $4 WHERE id = $1`,
    [job.id, now, report.scannerVersion, report.maxLevel],
  );

  // 5. Checklist: afgevinkte acties bevestigen of terugzetten op "nog niet opgelost".
  const checklist = await verifyChecklistAfterScan(client, job.organizationId, job.id);

  return { assets: assetIds.size, checks: report.checks.length, nieuw, bijgewerkt, opgelost: toResolve.length, urgency: s.urgency,
    eerste: !partial && (eerdere?.n ?? 0) === 0, acties: s.actionCount, herinneringen, nagemaaktVeranderd, bewaking,
    uitstel: { uitstelVerlopen: checklist.uitstelVerlopen, uitstelBijnaVerlopen: checklist.uitstelBijnaVerlopen } };
}

async function storeVulns(client: pg.PoolClient, findingId: string, f: Finding): Promise<void> {
  await client.query('DELETE FROM finding_vuln WHERE finding_id = $1', [findingId]);
  for (const v of f.vulns ?? []) {
    if (!/^CVE-\d{4}-\d{4,}$/.test(v.cveId)) continue;
    await client.query(
      `INSERT INTO vuln AS x (cve_id, cvss, in_kev, epss, ransomware) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (cve_id) DO UPDATE SET cvss = coalesce(EXCLUDED.cvss, x.cvss), in_kev = x.in_kev OR EXCLUDED.in_kev,
         epss = coalesce(EXCLUDED.epss, x.epss), ransomware = x.ransomware OR EXCLUDED.ransomware, updated_at = now()`,
      [v.cveId, v.cvss ?? null, v.inKev ?? false, v.epss ?? null, v.ransomware ?? false],
    );
    await client.query('INSERT INTO finding_vuln (finding_id, cve_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [findingId, v.cveId]);
  }
}

/**
 * Oude e-mailassets (één per MX-server) samenvoegen in het asset van hun maildienst:
 * bevindingen verhuizen mee (behalve een dubbele), het oude asset is daarna verdwenen.
 */
export async function voegMailserversSamen(client: pg.PoolClient, organizationId: string, domainId: string, doelId: string, hosts: string[]): Promise<void> {
  if (!hosts.length) return;
  const oud = await many<{ id: string }>(
    client,
    `SELECT id FROM asset WHERE organization_id = $1 AND domain_id = $2 AND type = 'mailserver' AND value = ANY($3::text[]) AND id <> $4`,
    [organizationId, domainId, hosts, doelId],
  );
  if (!oud.length) return;
  const ids = oud.map((r) => r.id);
  await client.query(
    `UPDATE finding f SET asset_id = $1 WHERE f.asset_id = ANY($2::uuid[])
       AND NOT EXISTS (SELECT 1 FROM finding g WHERE g.asset_id = $1 AND g.fingerprint = f.fingerprint)`,
    [doelId, ids],
  );
  await client.query(`UPDATE asset SET status = 'verdwenen' WHERE id = ANY($1::uuid[])`, [ids]);
}

/**
 * Een domein dat bezoekers naar de klant doorstuurt, maar waarvan de klant zei "niet van ons":
 * dat kan onschuldig zijn, maar oplichters doen het ook om betrouwbaar over te komen.
 * Alleen als het enige bewijs het doorsturen was (staat het op het certificaat van de klant,
 * of stuurt de klant er zelf naartoe, dan is "niet van ons" eerder een vergissing).
 */
export function doorstuurBevindingen(domain: string, verwant: VerwantDomein[], afgewezen: Set<string>): Finding[] {
  const asset = { type: 'domein' as const, value: domain, source: 'opgegeven', visibility: 'primair' as const };
  return verwant
    .filter((v) => afgewezen.has(v.domein) && v.bewijs.length > 0 && v.bewijs.every((b) => b.soort === 'verwijst-terug'))
    .map((v) => ({
      key: 'lookalike.doorsturen',
      checkKey: 'domein.verwant',
      asset,
      certainty: 'mogelijk' as const,
      fingerprint: fingerprint('domein', domain, 'lookalike.doorsturen', v.domein),
      title: `${v.domein} is niet van jullie, maar stuurt bezoekers door naar jullie website`,
      detail:
        `Jullie gaven aan dat ${v.domein} niet van jullie is. Toch stuurt het bezoekers door naar jullie website. ` +
        'Dat kan onschuldig zijn, bijvoorbeeld een oud-medewerker of bureau dat het ooit voor jullie registreerde. ' +
        'Maar oplichters doen dit ook: eerst doorsturen om betrouwbaar over te komen, later nepmail of een nepsite. ' +
        'Zoek uit wie het domein heeft (via de registrar). Wordt het misbruikt, meld het dan bij de registrar en bij de Fraudehelpdesk.',
    }));
}

/** Platformnaam zoals de scanner die zag, ingekort tot wat de kolom toestaat. */
function platformOf(f: { platform?: string }): string | null {
  return f.platform ? f.platform.slice(0, 100) : null;
}
