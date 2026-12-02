import {
  heeftDistro,
  leesSoftware,
  parseEpss,
  parseKev,
  productByKey,
  productVoorKev,
  raaktInstallatie,
  type KevItem,
  type NieuwsUitkomst,
} from '@qbicle/scanner';
import type { Ernst } from './bewaking-regels.ts';
import { many, one, type Queryable } from './db.ts';

/**
 * Dreigingsnieuws: "Raakt dit nieuws jou?"
 *
 * 1. `haalDreigingenOp`: dagelijks de CISA KEV-lijst (actief misbruikte lekken) en
 *    EPSS (kans op misbruik) ophalen. Bestaande lekken bij klanten krijgen zo direct
 *    het label "wordt actief misbruikt", wat hun urgentie verhoogt. Nieuwe lekken in
 *    software die we van buiten herkennen, bewaren we met het versiebereik uit NVD.
 * 2. `toetsDreigingen`: per klant de laatst geziene software (uit de bewaking)
 *    vergelijken met die lekken. Raakt het een klant, dan komt er een signaal in de
 *    bewaking en een mail. Alleen versies vergelijken; we proberen nooit iets uit.
 */

/** Hoe lang een lek "nieuws" is: daarna is het gewoon een lek dat de wekelijkse scan meeneemt. */
export const NIEUWS_DAGEN = 30;

export interface NieuwsBronnen {
  kev(): Promise<unknown>;
  /** NVD CVE API 2.0 voor één CVE, of null. */
  nvd(cveId: string): Promise<unknown | null>;
  /** EPSS-API voor hooguit 100 CVE's tegelijk, of null. */
  epss(cveIds: string[]): Promise<unknown | null>;
}

export const KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
export const NVD_URL = 'https://services.nvd.nist.gov/rest/json/cves/2.0';
export const EPSS_URL = 'https://api.first.org/data/v1/epss';

/** De echte bronnen, via fetch. NVD vraagt zonder sleutel hooguit 5 verzoeken per 30 seconden. */
export function webBronnen(opts: { fetch?: typeof fetch; nvdApiKey?: string; wacht?: (ms: number) => Promise<void> } = {}): NieuwsBronnen {
  const f = opts.fetch ?? fetch;
  const wacht = opts.wacht ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const json = async (url: string, headers: Record<string, string> = {}) => {
    const res = await f(url, { headers: { accept: 'application/json', 'user-agent': 'qbicle-dreigingsnieuws', ...headers }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`${new URL(url).host}: HTTP ${res.status}`);
    return res.json();
  };
  return {
    kev: () => json(KEV_URL),
    async nvd(cveId) {
      await wacht(opts.nvdApiKey ? 700 : 6500);
      try {
        return await json(`${NVD_URL}?cveId=${encodeURIComponent(cveId)}`, opts.nvdApiKey ? { apiKey: opts.nvdApiKey } : {});
      } catch {
        return null;
      }
    },
    async epss(cveIds) {
      try {
        return await json(`${EPSS_URL}?cve=${cveIds.map(encodeURIComponent).join(',')}`);
      } catch {
        return null;
      }
    },
  };
}

async function bronStand(q: Queryable, bron: 'kev' | 'epss' | 'nvd', r: { aantal?: number; fout?: string }) {
  await q.query(
    `INSERT INTO kennis_bron AS k (bron, opgehaald_at, gelukt_at, aantal, fout)
     VALUES ($1, now(), CASE WHEN $3::text IS NULL THEN now() END, $2, $3)
     ON CONFLICT (bron) DO UPDATE SET opgehaald_at = now(),
       gelukt_at = CASE WHEN EXCLUDED.fout IS NULL THEN now() ELSE k.gelukt_at END,
       aantal = coalesce(EXCLUDED.aantal, k.aantal), fout = EXCLUDED.fout`,
    [bron, r.aantal ?? null, r.fout?.slice(0, 500) ?? null],
  );
}

const cvssUit = (nvd: unknown): number | null => {
  const m = (nvd as { vulnerabilities?: { cve?: { metrics?: Record<string, { cvssData?: { baseScore?: number } }[]> } }[] } | null)?.vulnerabilities?.[0]?.cve?.metrics;
  const v = (m?.cvssMetricV40 ?? m?.cvssMetricV31 ?? m?.cvssMetricV30 ?? m?.cvssMetricV2)?.[0]?.cvssData?.baseScore;
  return typeof v === 'number' ? v : null;
};

export interface OphaalResultaat {
  kev: number;
  /** Lekken in herkenbare software uit de laatste NIEUWS_DAGEN dagen. */
  relevant: number;
  nieuw: string[];
  /** Bestaande lekken bij klanten die nu als "actief misbruikt" bekend zijn. */
  kevBijgewerkt: number;
  epss: number;
}

export async function haalDreigingenOp(q: Queryable, bronnen: NieuwsBronnen, now = new Date()): Promise<OphaalResultaat> {
  let items: KevItem[];
  try {
    items = parseKev(await bronnen.kev());
  } catch (err) {
    await bronStand(q, 'kev', { fout: err instanceof Error ? err.message : String(err) });
    throw err;
  }
  await bronStand(q, 'kev', { aantal: items.length });

  // Lekken die al bij klanten gekoppeld zijn: nu actief misbruikt (tilt de urgentie op).
  const kevIds = items.map((i) => i.cveId);
  const bij = await q.query(`UPDATE vuln SET in_kev = true, updated_at = now() WHERE cve_id = ANY($1::text[]) AND NOT in_kev`, [kevIds]);

  const grens = new Date(now.getTime() - NIEUWS_DAGEN * 86400000).toISOString().slice(0, 10);
  const relevant = items.filter((i) => i.toegevoegd >= grens).map((i) => ({ i, p: productVoorKev(i) })).filter((x) => x.p);
  const bekend = new Map(
    (await many<{ cve_id: string; heeft_nvd: boolean }>(q, `SELECT cve_id, nvd IS NOT NULL AS heeft_nvd FROM dreiging WHERE cve_id = ANY($1::text[])`, [relevant.map((x) => x.i.cveId)])).map((r) => [r.cve_id, r.heeft_nvd]),
  );
  const nieuw: string[] = [];
  let nvdFout = 0;
  for (const { i, p } of relevant) {
    const isNieuw = !bekend.has(i.cveId);
    // NVD alleen ophalen als we het bereik nog niet hebben (vaak pas na een paar dagen compleet).
    const nvd = bekend.get(i.cveId) ? undefined : await bronnen.nvd(i.cveId);
    if (nvd === null) nvdFout++;
    await q.query(
      `INSERT INTO dreiging AS d (cve_id, leverancier, product, naam, beschrijving, actie, toegevoegd, ransomware, product_key, nvd)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (cve_id) DO UPDATE SET naam = EXCLUDED.naam, beschrijving = EXCLUDED.beschrijving, actie = EXCLUDED.actie,
         ransomware = EXCLUDED.ransomware, nvd = coalesce(EXCLUDED.nvd, d.nvd), opgehaald_at = now()`,
      [i.cveId, i.leverancier, i.product, i.naam || `${i.leverancier} ${i.product}`, i.beschrijving, i.actie, i.toegevoegd, i.ransomware, p!.key, nvd ? JSON.stringify(nvd) : null],
    );
    await q.query(
      `INSERT INTO vuln AS v (cve_id, cvss, in_kev, ransomware) VALUES ($1, $2, true, $3)
       ON CONFLICT (cve_id) DO UPDATE SET in_kev = true, ransomware = EXCLUDED.ransomware, cvss = coalesce(EXCLUDED.cvss, v.cvss), updated_at = now()`,
      [i.cveId, nvd ? cvssUit(nvd) : null, Boolean(i.ransomware)],
    );
    if (isNieuw) nieuw.push(i.cveId);
  }
  if (relevant.some((x) => !bekend.get(x.i.cveId))) await bronStand(q, 'nvd', nvdFout ? { fout: `${nvdFout} lek(ken) zonder versiebereik` } : { aantal: relevant.length });

  // EPSS: kans op misbruik in de komende 30 dagen, voor alle lekken die we kennen.
  const cves = (await many<{ cve_id: string }>(q, `SELECT cve_id FROM vuln ORDER BY in_kev DESC, updated_at DESC LIMIT 2000`)).map((r) => r.cve_id);
  let epssN = 0;
  let epssFout = false;
  for (let k = 0; k < cves.length; k += 100) {
    const doc = await bronnen.epss(cves.slice(k, k + 100));
    if (doc === null) {
      epssFout = true;
      continue;
    }
    const m = parseEpss(doc);
    for (const [cve, v] of m) {
      await q.query(`UPDATE vuln SET epss = $2, updated_at = now() WHERE cve_id = $1`, [cve, v]);
      await q.query(`UPDATE dreiging SET epss = $2 WHERE cve_id = $1`, [cve, v]);
      epssN++;
    }
  }
  if (cves.length) await bronStand(q, 'epss', epssFout ? { aantal: epssN, fout: 'Niet alle kansen konden worden opgehaald.' } : { aantal: epssN });

  return { kev: items.length, relevant: relevant.length, nieuw, kevBijgewerkt: bij.rowCount ?? 0, epss: epssN };
}

// --- Toetsen per klant -------------------------------------------------------------

interface DreigingRow {
  cve_id: string;
  naam: string;
  beschrijving: string;
  toegevoegd: string;
  ransomware: boolean;
  product_key: string;
  nvd: unknown | null;
  epss: string | null;
}

export interface ToetsAsset {
  assetId: string;
  label: string;
  software: string | null;
  uitkomst: NieuwsUitkomst;
}

const ORDE: Record<NieuwsUitkomst, number> = { geraakt: 0, mogelijk: 1, niet_geraakt: 2, niet_gezien: 3 };

/** Per asset de laatst geziene software: raakt dit lek? Pure functie. */
export function toetsLek(
  d: { cveId: string; productKey: string; nvd: unknown | null },
  websites: { assetId: string; label: string; software: string[] }[],
): { uitkomst: NieuwsUitkomst; assets: ToetsAsset[] } {
  const product = productByKey(d.productKey);
  const assets: ToetsAsset[] = [];
  if (product) {
    for (const w of websites) {
      const distro = heeftDistro(w.software);
      for (const regel of w.software) {
        const l = leesSoftware(regel);
        if (!l || l.product.key !== product.key) continue;
        assets.push({ assetId: w.assetId, label: w.label, software: regel, uitkomst: raaktInstallatie(d.cveId, d.nvd, product, l.versie, distro) });
      }
    }
  }
  assets.sort((a, b) => ORDE[a.uitkomst] - ORDE[b.uitkomst]);
  return { uitkomst: assets[0]?.uitkomst ?? 'niet_gezien', assets };
}

const WIE: Record<string, string> = { hosting: 'je hostingpartij', webbouwer: 'je webbouwer', leverancier: 'je leverancier' };

/** Het signaal in gewone taal. Pure functie. */
export function nieuwsSignaal(
  d: { cveId: string; productKey: string; ransomware: boolean; nvd: unknown | null },
  a: ToetsAsset,
): { ernst: Ernst; titel: string; uitleg: string; watNu: string } | null {
  if (a.uitkomst !== 'geraakt' && a.uitkomst !== 'mogelijk') return null;
  const p = productByKey(d.productKey);
  const naam = p?.name ?? d.productKey;
  const wie = WIE[p?.wie ?? ''] ?? 'je IT-partner';
  const gijzel = d.ransomware ? ' Criminelen gebruiken dit lek ook om bedrijven met gijzelsoftware plat te leggen.' : '';
  if (a.uitkomst === 'geraakt') {
    return {
      ernst: 'crit',
      titel: `Een lek in ${naam} op ${a.label} wordt nu actief misbruikt`,
      uitleg: `Sinds kort misbruiken criminelen een lek in ${naam} (${d.cveId}). Jullie website ${a.label} draait ${a.software}, en die versie is kwetsbaar.${gijzel}`,
      watNu: `Laat ${wie} ${naam} vandaag bijwerken naar de nieuwste versie. Daarna controleren we het opnieuw.`,
    };
  }
  const l = a.software ? leesSoftware(a.software) : null;
  const reden = !l?.versie
    ? 'de website laat de versie niet zien'
    : !d.nvd
      ? 'de officiële lijst met kwetsbare versies is nog niet compleet'
      : 'de server zet beveiligingsfixes terug zonder het versienummer te veranderen';
  return {
    ernst: 'warn',
    titel: `Raakt het nieuwe lek in ${naam} jullie? Laat het nakijken`,
    uitleg: `Sinds kort misbruiken criminelen een lek in ${naam} (${d.cveId}). Jullie website ${a.label} draait ${a.software ?? naam}. Van buiten kunnen we niet met zekerheid zien of jullie versie kwetsbaar is: ${reden}.${gijzel}`,
    watNu: `Vraag ${wie} vandaag of ${naam} is bijgewerkt naar de nieuwste versie. Is dat zo, klik dan op "Dit klopt".`,
  };
}

export interface ToetsResultaat {
  organizationId: string;
  melden: { id: string; ernst: Ernst; titel: string }[];
}

const websiteLabel = (v: string) => v.replace(/^https?:\/\//, '').replace(/\/.*$/, '');

/** Toetst alle recente lekken bij alle klanten (of één klant). Draait na `haalDreigingenOp`. */
export async function toetsDreigingen(q: Queryable, opts: { organizationId?: string; now?: Date } = {}): Promise<ToetsResultaat[]> {
  const now = opts.now ?? new Date();
  const grens = new Date(now.getTime() - NIEUWS_DAGEN * 86400000).toISOString().slice(0, 10);
  const lekken = await many<DreigingRow>(
    q,
    `SELECT cve_id, naam, beschrijving, toegevoegd::text, ransomware, product_key, nvd, epss::text FROM dreiging WHERE toegevoegd >= $1 ORDER BY toegevoegd DESC`,
    [grens],
  );
  if (!lekken.length) return [];
  const orgs = opts.organizationId
    ? [opts.organizationId]
    : (await many<{ id: string }>(q, `SELECT DISTINCT a.organization_id AS id FROM asset_waarneming w JOIN asset a ON a.id = w.asset_id`)).map((r) => r.id);

  const out: ToetsResultaat[] = [];
  for (const org of orgs) {
    const rows = await many<{ asset_id: string; value: string; software: string[] | null }>(
      q,
      `SELECT DISTINCT ON (w.asset_id) w.asset_id, a.value, w.feiten -> 'web.software' AS software
         FROM asset_waarneming w JOIN asset a ON a.id = w.asset_id
        WHERE a.organization_id = $1 AND a.type = 'website' AND w.feiten ? 'web.software'
        ORDER BY w.asset_id, w.observed_at DESC`,
      [org],
    );
    const websites = rows.map((r) => ({ assetId: r.asset_id, label: websiteLabel(r.value), software: Array.isArray(r.software) ? r.software : [] }));
    const melden: ToetsResultaat['melden'] = [];
    for (const d of lekken) {
      const t = toetsLek({ cveId: d.cve_id, productKey: d.product_key, nvd: d.nvd }, websites);
      const vorige = await one<{ uitkomst: NieuwsUitkomst }>(q, `SELECT uitkomst FROM dreiging_toets WHERE organization_id = $1 AND cve_id = $2`, [org, d.cve_id]);
      await q.query(
        `INSERT INTO dreiging_toets (organization_id, cve_id, uitkomst, assets, getoetst_at) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (organization_id, cve_id) DO UPDATE SET uitkomst = EXCLUDED.uitkomst, assets = EXCLUDED.assets, getoetst_at = EXCLUDED.getoetst_at`,
        [org, d.cve_id, t.uitkomst, JSON.stringify(t.assets), now],
      );
      const feit = `nieuws.${d.cve_id}`;
      // Niet meer geraakt (bijgewerkt)? Dan is een open nieuwssignaal vanzelf opgelost.
      for (const a of t.assets.filter((x) => x.uitkomst === 'niet_geraakt')) {
        await q.query(
          `UPDATE bewaking_signaal SET status = 'vanzelf_hersteld', afgehandeld_at = $3 WHERE asset_id = $1 AND feit = $2 AND status IN ('nieuw', 'niet_herkend')`,
          [a.assetId, feit, now],
        );
      }
      if (vorige?.uitkomst === t.uitkomst) continue; // al gemeld (of al als niet relevant gezien)
      for (const a of t.assets) {
        const s = nieuwsSignaal({ cveId: d.cve_id, productKey: d.product_key, ransomware: d.ransomware, nvd: d.nvd }, a);
        if (!s) continue;
        const r = await one<{ id: string }>(
          q,
          `INSERT INTO bewaking_signaal AS x (organization_id, asset_id, feit, ernst, titel, uitleg, wat_nu, voor, na, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, $8, $9)
           ON CONFLICT (asset_id, feit) WHERE status IN ('nieuw', 'niet_herkend') DO UPDATE SET
             titel = EXCLUDED.titel, uitleg = EXCLUDED.uitleg, wat_nu = EXCLUDED.wat_nu, na = EXCLUDED.na, gemaild_at = NULL,
             ernst = CASE WHEN x.status = 'niet_herkend' OR EXCLUDED.ernst = 'crit' THEN 'crit' ELSE EXCLUDED.ernst END
           RETURNING id`,
          [org, a.assetId, feit, s.ernst, s.titel, s.uitleg, s.watNu, JSON.stringify(a.software ?? ''), now],
        );
        melden.push({ id: r!.id, ernst: s.ernst, titel: s.titel });
      }
    }
    if (melden.length) out.push({ organizationId: org, melden: melden.sort((a, b) => (a.ernst === b.ernst ? 0 : a.ernst === 'crit' ? -1 : 1)) });
  }
  return out;
}

// --- Wat de klant ziet ---------------------------------------------------------------

export interface NieuwsItem {
  cveId: string;
  naam: string;
  productNaam: string;
  toegevoegd: string;
  ransomware: boolean;
  epss: number | null;
  uitkomst: NieuwsUitkomst;
  assets: ToetsAsset[];
}

export interface Dreigingsnieuws {
  /** Laatste keer dat de KEV-lijst lukte; null = nog nooit (dan is de agent niet actief). */
  stand: Date | null;
  items: NieuwsItem[];
}

export async function dreigingsnieuwsVoor(q: Queryable, organizationId: string, now = new Date()): Promise<Dreigingsnieuws> {
  const stand = await one<{ gelukt_at: Date | null }>(q, `SELECT gelukt_at FROM kennis_bron WHERE bron = 'kev'`);
  const grens = new Date(now.getTime() - NIEUWS_DAGEN * 86400000).toISOString().slice(0, 10);
  const rows = await many<{ cve_id: string; naam: string; product_key: string; toegevoegd: string; ransomware: boolean; epss: string | null; uitkomst: NieuwsUitkomst | null; assets: ToetsAsset[] | null }>(
    q,
    `SELECT d.cve_id, d.naam, d.product_key, d.toegevoegd::text, d.ransomware, d.epss::text, t.uitkomst, t.assets
       FROM dreiging d LEFT JOIN dreiging_toets t ON t.cve_id = d.cve_id AND t.organization_id = $1
      WHERE d.toegevoegd >= $2 ORDER BY d.toegevoegd DESC, d.cve_id LIMIT 50`,
    [organizationId, grens],
  );
  const items = rows
    .map((r) => ({
      cveId: r.cve_id,
      naam: r.naam,
      productNaam: productByKey(r.product_key)?.name ?? r.product_key,
      toegevoegd: r.toegevoegd,
      ransomware: r.ransomware,
      epss: r.epss === null ? null : Number(r.epss),
      uitkomst: r.uitkomst ?? 'niet_gezien',
      assets: r.assets ?? [],
    }))
    .sort((a, b) => ORDE[a.uitkomst] - ORDE[b.uitkomst] || b.toegevoegd.localeCompare(a.toegevoegd));
  return { stand: stand?.gelukt_at ?? null, items };
}
