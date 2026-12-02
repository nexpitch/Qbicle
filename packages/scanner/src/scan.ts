import type { Asset, Finding } from '@qbicle/score';
import { BUITEN_SCORE_CHECKS, score, type ScoreResult } from '@qbicle/score';
import { caaCheck, dnssecCheck } from './checks/dns.ts';
import { dkimCheck } from './checks/dkim.ts';
import { mtaStsCheck } from './checks/mtasts.ts';
import { dmarcCheck } from './checks/dmarc.ts';
import { mailAssetValue, mailGroepen, mxCheck, type MailGroep, type MxRecord } from './checks/mx.ts';
import { lookalikeCheck } from './checks/nagemaakt.ts';
import { domeinVerloopCheck } from './checks/domeinverloop.ts';
import { subdomeinOvernameCheck, subdomeinWebsiteCheck, webInlogCheck } from './checks/subdomein.ts';
import { spfCheck } from './checks/spf.ts';
import { softwareCheck } from './checks/software.ts';
import { certificateCheck, tlsVersionsCheck } from './checks/tls.ts';
import { toegankelijkheidCheck } from './checks/toegankelijkheid.ts';
import { vindbaarheidAan, vindbaarheidCheck } from './checks/vindbaarheid.ts';
import {
  cookiesCheck,
  fetchChain,
  headersCheck,
  httpsRedirectCheck,
  securityTxtCheck,
  versionDisclosureCheck,
} from './checks/web.ts';
import { normalizeDomain, organizationalDomain } from './domain.ts';
import { assignOwners, hostingPerAsset } from './eigenaar.ts';
import { vindVerwanteDomeinen, type VerwantDomein } from './verwant.ts';
import { vindSubdomeinen, type SubdomeinWaarneming } from './subdomeinen.ts';
import { fingerprint } from './fingerprint.ts';
import { isPublicIp } from './ip.ts';
import { SCANNER_VERSION, type Net } from './net.ts';
import type { Check, CheckContext, CheckOutput, CheckResult, DkimExtra, Level } from './types.ts';

/** Alle checks in deze versie, in rapportvolgorde. */
export const CHECKS: Check[] = [
  mxCheck,
  spfCheck,
  dmarcCheck,
  dkimCheck,
  mtaStsCheck,
  dnssecCheck,
  caaCheck,
  domeinVerloopCheck,
  certificateCheck,
  tlsVersionsCheck,
  httpsRedirectCheck,
  headersCheck,
  cookiesCheck,
  versionDisclosureCheck,
  softwareCheck,
  securityTxtCheck,
  webInlogCheck,
  toegankelijkheidCheck,
  // Vindbaar voor zoekmachines en AI: achter vlag QBICLE_VINDBAARHEID (standaard uit).
  ...(vindbaarheidAan() ? [vindbaarheidCheck] : []),
  lookalikeCheck,
  subdomeinOvernameCheck,
  subdomeinWebsiteCheck,
];

export interface ScanOptions {
  net: Net;
  /** Hoogste niveau dat mag draaien. 2 bestaat niet: actief testen doet deze scanner nooit. */
  maxLevel?: Level;
  now?: Date;
  /** Domeinen die niet gescand willen worden. */
  optOut?: Set<string>;
  checks?: Check[];
  /** Wordt aangeroepen zodra een check klaar is (voor live voortgang). Mag niet gooien. */
  onCheck?: (result: CheckResult) => void;
  /**
   * Openbare certificaatlogboeken: namen onder het domein (zie ct.ts). Zonder deze
   * functie gebruiken we alleen de vaste lijst; null = het logboek antwoordde niet.
   */
  ct?: (domein: string) => Promise<{ namen: string[] } | null>;
  /**
   * Tweede bron voor subdomeinen (achter vlag QBICLE_SHODAN_DNS): openbare DNS-gegevens van Shodan.
   * Alleen meegegeven voor domeinen die bij een klant bevestigd zijn. null = geen antwoord.
   */
  extraSubdomeinen?: (domein: string) => Promise<{ namen: string[] } | null>;
  /** false: geen andere domeinen van de klant zoeken (de gratis check doet alleen het opgegeven domein). */
  verwant?: boolean;
  /**
   * Extra DKIM-namen per maildomein: door de klant opgegeven of gezien in de DMARC-rapporten
   * (Mail namens jou). Zonder deze functie alleen de vaste lijst met bekende namen.
   */
  dkimSelectors?: (domein: string) => Promise<DkimExtra[]>;
}

export interface WebsiteNote {
  host: string;
  status: 'gevonden' | 'geen-adres' | 'intern-adres' | 'onbekend';
  addresses: string[];
}

export interface ScanReport {
  scannerVersion: string;
  domain: string;
  startedAt: string;
  finishedAt: string;
  maxLevel: Level;
  assets: Asset[];
  websites: WebsiteNote[];
  checks: CheckResult[];
  findings: Finding[];
  /**
   * Websites die alleen doorsturen naar een andere website van hetzelfde domein
   * (bijvoorbeeld nexpitch.com naar www.nexpitch.com): asset-waarde -> de website
   * waar bezoekers uitkomen. Die beoordelen we één keer, bij de bestemming.
   */
  websiteAliassen?: Record<string, string>;
  score: ScoreResult;
  /**
   * Andere domeinen die aantoonbaar bij de klant horen en waar iets aan hangt
   * ("Hoort dit ook bij jullie?"). Ontbreekt als we het niet hebben nagelopen
   * (niveau 0 of geen website); dan blijft de vorige stand staan.
   */
  verwanteDomeinen?: VerwantDomein[];
  /**
   * Subdomeinen onder het domein (portaal.x.nl). Ontbreekt als we ze niet hebben
   * gezocht; dan blijft de vorige stand staan.
   */
  subdomeinen?: SubdomeinWaarneming;
}

export class OptOutError extends Error {}
/** Het domein bestaat niet, of DNS werkt niet: dan zeggen we niets, in plaats van alles "ontbreekt". */
export class DomainNotFoundError extends Error {}
/** De DNS-opzoeking van Qbicle zelf werkte niet: geen oordeel over het domein, later opnieuw proberen. */
export class DnsUnavailableError extends Error {}

/**
 * Bestaat www alleen via een wildcard-record (*.domein)? Dan is het geen eigen
 * website maar een bijproduct, vooral bij subdomeinen als invoer. We vergelijken
 * met een naam die zeker niet bestaat.
 */
async function wwwIsWildcard(net: Net, domain: string): Promise<boolean> {
  const probe = `qbicle-${Math.random().toString(36).slice(2, 10)}.${domain}`;
  try {
    const [wild, www] = await Promise.all([net.resolveAddresses(probe), net.resolveAddresses(`www.${domain}`)]);
    if (wild.length === 0) return false;
    const w = new Set(wild);
    return www.length > 0 && www.every((a) => w.has(a));
  } catch {
    return false;
  }
}

/** Website-kandidaten: het hoofddomein en www. Subdomeinen via CT-logs volgen in een latere fase. */
async function discoverWebsites(net: Net, domain: string): Promise<WebsiteNote[]> {
  const hosts = [domain];
  if (!domain.startsWith('www.') && !(await wwwIsWildcard(net, domain))) hosts.push(`www.${domain}`);
  return Promise.all(
    hosts.map(async (host): Promise<WebsiteNote> => {
      try {
        const addresses = await net.resolveAddresses(host);
        if (addresses.length === 0) return { host, status: 'geen-adres', addresses };
        if (!addresses.every(isPublicIp)) return { host, status: 'intern-adres', addresses };
        return { host, status: 'gevonden', addresses };
      } catch {
        return { host, status: 'onbekend', addresses: [] };
      }
    }),
  );
}

/**
 * Houdt de belangrijkste regel uit het ontwerp af: een check die faalt of
 * zichzelf tegenspreekt, levert nooit stilzwijgend "in orde" op.
 */
export function normalizeOutput(out: CheckOutput): CheckOutput {
  const findings = out.findings ?? [];
  if (out.outcome === 'ok' && findings.length > 0) return { ...out, outcome: 'finding' };
  if (out.outcome === 'finding' && findings.length === 0) {
    return { ...out, outcome: 'error', message: out.message ?? 'De check meldde een bevinding zonder details.' };
  }
  if (out.outcome !== 'ok' && out.outcome !== 'finding' && findings.length > 0) {
    // Bevindingen bij unknown/error/n.v.t. zijn tegenstrijdig; niet meetellen.
    return { ...out, findings: [] };
  }
  return out;
}

async function runCheck(check: Check, ctx: CheckContext): Promise<CheckResult> {
  const t0 = Date.now();
  let out: CheckOutput;
  try {
    out = normalizeOutput(await check.run(ctx));
  } catch (e) {
    out = {
      outcome: 'error',
      evidence: { error: (e as { code?: string }).code ?? String((e as Error).message ?? e) },
      message: 'Deze controle kon niet worden uitgevoerd. Dat zegt niets over of het in orde is.',
    };
  }
  const findings: Finding[] = (out.findings ?? []).map(({ discriminator, ...f }) => ({
    ...f,
    checkKey: check.key,
    asset: ctx.asset,
    fingerprint: fingerprint(ctx.asset.type, ctx.asset.value, f.key, discriminator),
  }));
  return {
    checkKey: check.key,
    level: check.level,
    group: check.group,
    title: check.title,
    asset: ctx.asset,
    outcome: out.outcome,
    findings,
    evidence: out.evidence ?? {},
    message: out.message,
    durationMs: Date.now() - t0,
  };
}

export async function scanDomain(input: string, opts: ScanOptions): Promise<ScanReport> {
  const domain = normalizeDomain(input);
  if (opts.optOut?.has(domain)) {
    throw new OptOutError(`${domain} heeft gevraagd niet gescand te worden.`);
  }
  let exists: boolean;
  try {
    exists = await opts.net.domainExists(domain);
  } catch (e) {
    throw new DnsUnavailableError(
      `Qbicle kon ${domain} nu niet opzoeken in DNS (${(e as { code?: string }).code ?? 'storing'}). ` +
        'Dit ligt aan onze kant, niet aan je domein. We proberen het automatisch opnieuw; je kunt ook zelf opnieuw proberen.',
    );
  }
  if (!exists) {
    throw new DomainNotFoundError(`${domain} bestaat niet in DNS. Controleer de spelling.`);
  }
  const maxLevel: Level = opts.maxLevel ?? 1;
  const orgDomain = organizationalDomain(domain);
  const now = opts.now ?? new Date();
  const startedAt = new Date().toISOString();
  const checks = (opts.checks ?? CHECKS).filter((c) => c.level <= maxLevel);

  const cache = new Map<string, Promise<unknown>>();
  const memo = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    if (!cache.has(key)) cache.set(key, fn());
    return cache.get(key) as Promise<T>;
  };

  const extra = opts.dkimSelectors ? { dkimExtra: opts.dkimSelectors } : {};
  const domainAsset: Asset = { type: 'domein', value: domain, source: 'opgegeven', visibility: 'primair' };
  const needsWeb = checks.some((c) => c.appliesTo === 'website');
  const websites = needsWeb ? await discoverWebsites(opts.net, domain) : [];
  const webAssets: Asset[] = websites
    .filter((w) => w.status === 'gevonden')
    .map((w) => ({ type: 'website', value: `https://${w.host}`, source: 'dns', visibility: 'primair' }));

  // Is DNSSEC kapot, dan geven gewone resolvers geen antwoord en lijkt alles
  // "ontbreekt". Alleen de DNSSEC-check is dan te vertrouwen.
  const dnssecStatus = checks.some((c) => c.key === 'dns.dnssec')
    ? await memo(`dnssec:${orgDomain}`, () => opts.net.dnssec(orgDomain)).catch(() => null)
    : null;
  const bogus = dnssecStatus?.bogus === true;

  const aliassen = webAssets.length > 1 && !bogus ? await vindWebsiteAliassen(webAssets, { domain, orgDomain, net: opts.net, now, memo }) : {};

  // Subdomeinen: alleen als er subdomeincontroles mee draaien. De gevonden websites
  // (hoofddomein en www) zijn er al en komen niet nog eens als subdomein.
  const needsSub = checks.some((c) => c.appliesTo === 'subdomein') && !bogus;
  const subdomeinen = needsSub
    ? await vindSubdomeinen(opts.net, domain, {
        ctNamen: opts.ct ? await opts.ct(domain).then((w) => w?.namen ?? null).catch(() => null) : undefined,
        shodanNamen: opts.extraSubdomeinen ? await opts.extraSubdomeinen(domain).then((w) => w?.namen ?? null).catch(() => null) : undefined,
        uitsluiten: websites.filter((w) => w.status === 'gevonden').map((w) => w.host),
      }).catch(() => undefined)
    : undefined;
  const subAssets: Asset[] = (subdomeinen?.subdomeinen ?? []).map((s) => ({
    type: 'subdomein',
    value: s.naam,
    source: s.bronnen.includes('certificaat') ? 'certificaatlogboek' : s.bronnen.includes('shodan') ? 'shodan-dns' : 'dns',
    visibility: 'primair',
  }));

  const jobs: Promise<CheckResult>[] = [];
  for (const check of checks) {
    if (bogus && check.key !== 'dns.dnssec') {
      jobs.push(Promise.resolve(bogusResult(check, domainAsset)));
    } else if (check.appliesTo === 'subdomein') {
      if (subAssets.length === 0) jobs.push(Promise.resolve(geenSubdomeinResult(check, domainAsset, subdomeinen)));
      for (const asset of subAssets) jobs.push(runCheck(check, { domain, orgDomain, asset, net: opts.net, now, memo, ...extra }));
    } else if (check.appliesTo === 'domein') {
      jobs.push(runCheck(check, { domain, orgDomain, asset: domainAsset, net: opts.net, now, memo, ...extra }));
    } else if (webAssets.length > 0) {
      for (const asset of webAssets) {
        const doel = aliassen[asset.value];
        jobs.push(
          doel && !EIGEN_CHECKS_ALIAS.has(check.key)
            ? Promise.resolve(aliasResult(check, asset, doel))
            : runCheck(check, { domain, orgDomain, asset, net: opts.net, now, memo, ...extra }),
        );
      }
    } else {
      jobs.push(Promise.resolve(noWebsiteResult(check, domainAsset, websites)));
    }
  }
  const done = await Promise.all(
    jobs.map((j) =>
      j.then((r) => {
        try {
          opts.onCheck?.(r);
        } catch {
          // voortgang is bijzaak; de scan gaat door
        }
        return r;
      }),
    ),
  );
  // Eigenaar per bevinding uit het hostingtype (platform, hosting, eigen server).
  const hosting = hostingPerAsset(done);
  const results = done.map((r) => ({ ...r, findings: assignOwners(r.findings, hosting) }));
  const findings = results.flatMap((r) => r.findings);
  const mailAssets = mailserverAssets(domain, results);
  const verwanteDomeinen = opts.verwant !== false && maxLevel >= 1 && webAssets.length > 0 && !bogus
    ? await vindVerwanteDomeinen(opts.net, domain, results).catch(() => undefined)
    : undefined;

  return {
    scannerVersion: SCANNER_VERSION,
    domain,
    startedAt,
    finishedAt: new Date().toISOString(),
    maxLevel,
    assets: [domainAsset, ...webAssets, ...mailAssets, ...subAssets],
    websites,
    checks: results,
    findings,
    score: score({ findings, outcomes: results.filter((r) => !BUITEN_SCORE_CHECKS.has(r.checkKey)).map((r) => r.outcome) }),
    ...(verwanteDomeinen ? { verwanteDomeinen } : {}),
    ...(subdomeinen ? { subdomeinen } : {}),
    ...(webAssets.length > 0 && !bogus ? { websiteAliassen: aliassen } : {}),
  };
}

/**
 * Checks die bij een doorstuurwebsite over die naam zelf gaan: het certificaat
 * (de browser maakt eerst verbinding met deze naam) en de doorverwijzing naar https.
 * Al het andere (headers, cookies, software, security.txt) zou de pagina van de
 * bestemming nog een keer beoordelen en dezelfde bevindingen dubbel tellen.
 */
const EIGEN_CHECKS_ALIAS = new Set(['tls.certificate', 'web.https_redirect']);

/** Welke websites sturen (via https) door naar een andere gevonden website van hetzelfde domein? */
async function vindWebsiteAliassen(webAssets: Asset[], base: Omit<CheckContext, 'asset'>): Promise<Record<string, string>> {
  const byHost = new Map(webAssets.map((a) => [new URL(a.value).hostname, a.value]));
  const uit: Record<string, string> = {};
  for (const a of webAssets) {
    const host = new URL(a.value).hostname;
    try {
      // Zelfde memo-sleutel als de websitechecks: geen extra verzoeken.
      const chain = await fetchChain({ ...base, asset: a }, `https://${host}/`);
      if (chain.leftDomainTo || chain.final.status >= 300) continue;
      const eind = new URL(chain.final.url).hostname;
      const doel = byHost.get(eind);
      if (eind !== host && doel && !uit[doel]) uit[a.value] = doel;
    } catch {
      // Niet bereikbaar: dan weten we het niet en beoordelen we hem gewoon apart.
    }
  }
  return uit;
}

function aliasResult(check: Check, asset: Asset, doel: string): CheckResult {
  return {
    checkKey: check.key,
    level: check.level,
    group: check.group,
    title: check.title,
    asset,
    outcome: 'ok',
    findings: [],
    evidence: { zelfdeAls: doel },
    message: `${asset.value.replace(/^https:\/\//, '')} stuurt door naar ${doel.replace(/^https:\/\//, '')}. Dit beoordelen we daar, zodat het niet dubbel telt.`,
    durationMs: 0,
  };
}

/** Per maildienst één e-mailasset (niet één per MX-record), zodat het overzicht rustig blijft. */
function mailserverAssets(domain: string, results: CheckResult[]): Asset[] {
  return mailAssetGroepen(domain, results).map((g) => ({ type: 'mailserver', value: g.value, source: 'dns', visibility: 'primair' }));
}

/** De maildiensten met hun MX-records uit de MX-controle van een scan. */
export function mailGroepenUit(results: Pick<CheckResult, 'checkKey' | 'outcome' | 'evidence'>[]): MailGroep[] {
  const ev = results.find((r) => r.checkKey === 'mail.mx' && r.outcome === 'ok')?.evidence;
  if (!ev) return [];
  const recs = Array.isArray(ev.mxRecords)
    ? (ev.mxRecords as MxRecord[])
    : Array.isArray(ev.mx)
      ? (ev.mx as string[]).map((h) => ({ host: String(h), priority: null }))
      : [];
  return mailGroepen(recs);
}

/** E-mailassets met hun waarde: op het domein waar de mail echt staat (bij www: het hoofddomein). */
export function mailAssetGroepen(domain: string, results: Pick<CheckResult, 'checkKey' | 'outcome' | 'evidence'>[]): (MailGroep & { value: string })[] {
  const ev = results.find((r) => r.checkKey === 'mail.mx' && r.outcome === 'ok')?.evidence;
  const op = typeof ev?.measuredOn === 'string' ? ev.measuredOn : domain;
  return mailGroepenUit(results).map((g) => ({ ...g, value: mailAssetValue(op, g.key) }));
}

function bogusResult(check: Check, asset: Asset): CheckResult {
  return {
    checkKey: check.key,
    level: check.level,
    group: check.group,
    title: check.title,
    asset,
    outcome: 'unknown',
    findings: [],
    evidence: { reason: 'dnssec-bogus' },
    message: `Door de DNSSEC-fout geven veel resolvers geen antwoord voor ${asset.value}, dus dit is niet gecontroleerd.`,
    durationMs: 0,
  };
}

function geenSubdomeinResult(check: Check, asset: Asset, w: SubdomeinWaarneming | undefined): CheckResult {
  return {
    checkKey: check.key,
    level: check.level,
    group: check.group,
    title: check.title,
    asset,
    outcome: w ? 'not_applicable' : 'unknown',
    findings: [],
    evidence: { subdomeinen: 0 },
    message: w ? `We vonden geen subdomeinen onder ${asset.value}.` : `We konden de subdomeinen van ${asset.value} niet opzoeken.`,
    durationMs: 0,
  };
}

function noWebsiteResult(check: Check, asset: Asset, websites: WebsiteNote[]): CheckResult {
  const internal = websites.some((w) => w.status === 'intern-adres');
  const unknown = websites.some((w) => w.status === 'onbekend');
  return {
    checkKey: check.key,
    level: check.level,
    group: check.group,
    title: check.title,
    asset,
    // Kon de DNS-opvraging niet, dan weten we het niet; anders is er gewoon geen website.
    outcome: unknown && !internal ? 'unknown' : 'not_applicable',
    findings: [],
    evidence: { websites },
    message: internal
      ? 'De website wijst naar een intern of gereserveerd adres; daar maakt Qbicle geen verbinding mee.'
      : unknown
        ? `We konden niet vaststellen of er een website op ${asset.value} draait.`
        : `Op ${asset.value} en op www draait geen website.`,
    durationMs: 0,
  };
}
