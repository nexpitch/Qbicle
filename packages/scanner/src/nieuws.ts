import { buildCpe, VulnDb } from '@qbicle/devices';
import { PRODUCTS, productByKey, type ProductDef } from './kennis/software.ts';

/**
 * Dreigingsnieuws: "Raakt dit nieuws jou?"
 *
 * Komt er een lek op de CISA-lijst van actief misbruikte kwetsbaarheden (KEV),
 * dan kijken we of die software zichtbaar draait bij een klant. Alleen door de
 * versie die we al passief zagen te vergelijken met het versiebereik uit NVD.
 * We proberen het lek nooit uit.
 *
 * Uitkomsten:
 * - geraakt:       de zichtbare versie valt in het kwetsbare bereik;
 * - mogelijk:      het product draait, maar de versie is verborgen, de server is een
 *                  distributie die fixes terugzet, of NVD noemt (nog) geen bereik;
 * - niet_geraakt:  het product draait in een versie buiten het kwetsbare bereik;
 * - niet_gezien:   we zien dit product nergens. Dat is geen garantie: software kan
 *                  verborgen zijn of op een plek draaien die wij van buiten niet zien.
 */

export type NieuwsUitkomst = 'geraakt' | 'mogelijk' | 'niet_geraakt' | 'niet_gezien';

/** Een regel uit de KEV-catalogus, in onze woorden. */
export interface KevItem {
  cveId: string;
  leverancier: string;
  product: string;
  naam: string;
  beschrijving: string;
  actie: string;
  /** Datum waarop CISA het lek op de lijst zette (YYYY-MM-DD). */
  toegevoegd: string;
  ransomware: boolean;
}

/** Leest de KEV-catalogus (JSON-feed van CISA). Onbekende of kapotte regels slaan we over. */
export function parseKev(doc: unknown): KevItem[] {
  const items = (doc as { vulnerabilities?: unknown[] } | null)?.vulnerabilities;
  if (!Array.isArray(items)) throw new Error('Geen KEV-catalogus: veld "vulnerabilities" ontbreekt.');
  const out: KevItem[] = [];
  for (const raw of items) {
    const v = raw as Record<string, unknown>;
    const cveId = typeof v.cveID === 'string' ? v.cveID.trim() : '';
    const toegevoegd = typeof v.dateAdded === 'string' ? v.dateAdded.slice(0, 10) : '';
    if (!/^CVE-\d{4}-\d{4,}$/.test(cveId) || !/^\d{4}-\d{2}-\d{2}$/.test(toegevoegd)) continue;
    const s = (k: string, max: number) => (typeof v[k] === 'string' ? (v[k] as string).trim().slice(0, max) : '');
    out.push({
      cveId,
      leverancier: s('vendorProject', 200),
      product: s('product', 200),
      naam: s('vulnerabilityName', 300),
      beschrijving: s('shortDescription', 1500),
      actie: s('requiredAction', 600),
      toegevoegd,
      ransomware: v.knownRansomwareCampaignUse === 'Known',
    });
  }
  return out;
}

/** Leest het antwoord van de EPSS-API van FIRST ({ data: [{ cve, epss, percentile }] }). */
export function parseEpss(doc: unknown): Map<string, number> {
  const data = (doc as { data?: unknown[] } | null)?.data;
  const out = new Map<string, number>();
  if (!Array.isArray(data)) return out;
  for (const raw of data) {
    const r = raw as Record<string, unknown>;
    const v = Number(r.epss);
    if (typeof r.cve === 'string' && Number.isFinite(v) && v >= 0 && v <= 1) out.set(r.cve, v);
  }
  return out;
}

/**
 * Welke KEV-namen bij welk product uit onze herkenning horen. Bewust smal: liever
 * een lek missen in dit nieuwsoverzicht dan een klant onterecht ongerust maken.
 * Plug-ins (bijvoorbeeld van WordPress) vallen hier niet onder: die zien we niet.
 */
const KEV_PRODUCTEN: { key: string; leverancier: RegExp; product: RegExp }[] = [
  { key: 'php', leverancier: /^php$/i, product: /^php(\s|$)/i },
  { key: 'apache-httpd', leverancier: /^apache$/i, product: /^http\s*server$/i },
  { key: 'tomcat', leverancier: /^apache$/i, product: /^tomcat$/i },
  { key: 'nginx', leverancier: /^(nginx|f5)$/i, product: /^nginx$/i },
  { key: 'openssl', leverancier: /^openssl$/i, product: /^openssl$/i },
  { key: 'iis', leverancier: /^microsoft$/i, product: /internet information services|\biis\b/i },
  { key: 'wordpress', leverancier: /^wordpress$/i, product: /^wordpress$/i },
  { key: 'drupal', leverancier: /^drupal$/i, product: /^drupal(\s+core)?$/i },
  { key: 'joomla', leverancier: /^joomla!?$/i, product: /^joomla!?$/i },
  { key: 'typo3', leverancier: /^typo3$/i, product: /^typo3/i },
  { key: 'magento', leverancier: /^(magento|adobe)$/i, product: /^(magento|commerce|magento open source)$/i },
  { key: 'shopware', leverancier: /^shopware/i, product: /^shopware$/i },
  { key: 'prestashop', leverancier: /^prestashop$/i, product: /^prestashop$/i },
  { key: 'jquery', leverancier: /^jquery$/i, product: /^jquery$/i },
  { key: 'jquery-ui', leverancier: /^jquery$/i, product: /^jquery\s*ui$/i },
];

/** Ons product bij een KEV-regel, of null als we dit product niet van buiten herkennen. */
export function productVoorKev(item: Pick<KevItem, 'leverancier' | 'product'>): ProductDef | null {
  const hit = KEV_PRODUCTEN.find((m) => m.leverancier.test(item.leverancier) && m.product.test(item.product));
  return hit ? (productByKey(hit.key) ?? null) : null;
}

/** "WordPress 6.4.2" uit de bewaking terug naar product en versie. */
export function leesSoftware(regel: string): { product: ProductDef; versie: string | null } | null {
  const m = regel.trim().match(/^(.*?)(?:\s+(\d[\w.\-+~]*))?$/);
  if (!m) return null;
  const naam = m[1]!.trim();
  const product = PRODUCTS.find((p) => p.name.toLowerCase() === naam.toLowerCase());
  return product ? { product, versie: m[2] ?? null } : null;
}

const DISTRO_KEYS = new Set(['ubuntu', 'debian', 'rhel', 'centos', 'centos-stream']);

/** Laat de software op dit asset zien dat het een distributie is die fixes terugzet? */
export function heeftDistro(software: string[]): boolean {
  return software.some((s) => {
    const l = leesSoftware(s);
    return Boolean(l && DISTRO_KEYS.has(l.product.key));
  });
}

/** Staat er in het NVD-record een kwetsbaar CPE-bereik voor dit product? */
function nvdKentProduct(nvd: unknown, p: ProductDef): boolean {
  if (!p.cpe) return false;
  const want = `${p.cpe.vendor}:${p.cpe.product}`.toLowerCase();
  for (const v of (nvd as { vulnerabilities?: { cve?: { configurations?: { nodes?: { cpeMatch?: { vulnerable?: boolean; criteria?: string }[] }[] }[] } }[] } | null)
    ?.vulnerabilities ?? []) {
    for (const c of v.cve?.configurations ?? []) {
      for (const n of c.nodes ?? []) {
        for (const m of n.cpeMatch ?? []) {
          const parts = (m.criteria ?? '').split(':');
          if (m.vulnerable && `${parts[3]}:${parts[4]}`.toLowerCase() === want) return true;
        }
      }
    }
  }
  return false;
}

/**
 * Raakt dit lek deze ene zichtbare installatie? `nvd` is het NVD-antwoord voor
 * dit CVE (API 2.0), of null als we het niet konden ophalen.
 */
export function raaktInstallatie(
  cveId: string,
  nvd: unknown | null,
  product: ProductDef,
  versie: string | null,
  distro: boolean,
): Exclude<NieuwsUitkomst, 'niet_gezien'> {
  if (!versie || !product.cpe || !nvd || !nvdKentProduct(nvd, product)) return 'mogelijk';
  const db = new VulnDb();
  db.addNvd(nvd);
  const hits = db.match([
    {
      assetKey: 'website',
      kind: 'software',
      vendor: product.cpe.vendor,
      product: product.name,
      version: versie,
      rawVersion: versie,
      cpe: buildCpe('a', product.cpe.vendor, product.cpe.product, versie),
      cpeCertainty: 'vastgesteld',
      sourceId: 'bewaking',
    },
  ]);
  const hit = hits.find((h) => h.cve.id === cveId);
  if (!hit) return 'niet_geraakt';
  // Een distributie (Ubuntu, Debian, Red Hat) zet fixes terug zonder het nummer te verhogen.
  return hit.certainty === 'vastgesteld' && !distro ? 'geraakt' : 'mogelijk';
}
