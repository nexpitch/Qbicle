import { organizationalDomain } from '../domain.ts';
import { herkenInlog, inlogOmschrijving, type InlogPagina } from '../inlog.ts';
import { isPublicIp } from '../ip.ts';
import type { HttpResponse } from '../net.ts';
import type { Check, CheckContext, CheckOutput, FindingDraft } from '../types.ts';
import { fetchChain } from './web.ts';

/**
 * Controles per subdomein en inlogpagina's.
 *
 * Scangrens: alleen DNS en één bezoek aan de homepage, zoals een gewone bezoeker.
 * We claimen nooit zelf een naam bij een dienst om iets te bewijzen, vullen geen
 * formulieren in en proberen geen wachtwoorden.
 */

interface Dienst {
  naam: string;
  /** Eindigt het doel van de CNAME hierop, dan hoort het bij deze dienst. */
  doel: RegExp;
  /** nxdomain: de naam bij de dienst bestaat niet meer. tekst: de dienst zegt op de pagina dat er niets is. */
  bewijs: { soort: 'nxdomain' } | { soort: 'tekst'; tekst: RegExp };
  /** Zeker overneembaar, of alleen in sommige gevallen. */
  zekerheid: 'vastgesteld' | 'mogelijk';
}

/**
 * Diensten waar een vergeten verwijzing door een ander geclaimd kan worden.
 * Eigen selectie op basis van openbaar bekende gevallen; we houden hem bewust kort
 * en alleen met duidelijke kenmerken.
 */
export const DIENSTEN: Dienst[] = [
  { naam: 'Microsoft Azure', doel: /\.(azurewebsites\.net|cloudapp\.net|cloudapp\.azure\.com|trafficmanager\.net|blob\.core\.windows\.net|azure-api\.net|azurehdinsight\.net|azureedge\.net|azurecontainer\.io)$/, bewijs: { soort: 'nxdomain' }, zekerheid: 'vastgesteld' },
  { naam: 'AWS Elastic Beanstalk', doel: /\.elasticbeanstalk\.com$/, bewijs: { soort: 'nxdomain' }, zekerheid: 'vastgesteld' },
  { naam: 'Amazon S3', doel: /(^|\.)s3([.-][a-z0-9-]+)*\.amazonaws\.com$/, bewijs: { soort: 'tekst', tekst: /NoSuchBucket|The specified bucket does not exist/ }, zekerheid: 'vastgesteld' },
  { naam: 'GitHub Pages', doel: /\.github\.io$/, bewijs: { soort: 'tekst', tekst: /There isn't a GitHub Pages site here/ }, zekerheid: 'vastgesteld' },
  { naam: 'Bitbucket', doel: /\.bitbucket\.io$/, bewijs: { soort: 'tekst', tekst: /Repository not found/ }, zekerheid: 'vastgesteld' },
  { naam: 'Pantheon', doel: /\.pantheonsite\.io$/, bewijs: { soort: 'tekst', tekst: /The gods are wise, but do not know of the site which you seek/ }, zekerheid: 'vastgesteld' },
  { naam: 'Surge', doel: /\.surge\.sh$/, bewijs: { soort: 'tekst', tekst: /project not found/ }, zekerheid: 'vastgesteld' },
  { naam: 'Ghost', doel: /\.ghost\.io$/, bewijs: { soort: 'tekst', tekst: /Failed to resolve DNS path for this host/ }, zekerheid: 'vastgesteld' },
  { naam: 'Tumblr', doel: /(^|\.)domains\.tumblr\.com$/, bewijs: { soort: 'tekst', tekst: /Whatever you were looking for doesn't currently exist at this address/ }, zekerheid: 'vastgesteld' },
  { naam: 'ReadMe', doel: /\.readme\.io$/, bewijs: { soort: 'tekst', tekst: /Project doesnt exist\.\.\. yet!/ }, zekerheid: 'vastgesteld' },
  { naam: 'Help Scout', doel: /\.helpscoutdocs\.com$/, bewijs: { soort: 'tekst', tekst: /No settings were found for this company/ }, zekerheid: 'vastgesteld' },
  { naam: 'Heroku', doel: /\.(herokuapp\.com|herokudns\.com)$/, bewijs: { soort: 'tekst', tekst: /No such app|herokucdn\.com\/error-pages\/no-such-app/ }, zekerheid: 'mogelijk' },
  { naam: 'Shopify', doel: /\.myshopify\.com$/, bewijs: { soort: 'tekst', tekst: /Sorry, this shop is currently unavailable/ }, zekerheid: 'mogelijk' },
  { naam: 'WordPress.com', doel: /\.wordpress\.com$/, bewijs: { soort: 'tekst', tekst: /Do you want to register/ }, zekerheid: 'mogelijk' },
];

async function haalPagina(ctx: CheckContext, host: string): Promise<{ res: HttpResponse; doorNaar: string | null } | null> {
  for (const start of [`https://${host}/`, `http://${host}/`]) {
    try {
      const chain = await fetchChain(ctx, start);
      return { res: chain.final, doorNaar: chain.leftDomainTo };
    } catch {
      // volgende proberen
    }
  }
  return null;
}

/** Vergeten subdomeinen die een ander kan overnemen. */
export const subdomeinOvernameCheck: Check = {
  key: 'subdomein.overname',
  level: 1,
  group: 'domein',
  appliesTo: 'subdomein',
  title: 'Vergeten verwijzingen die een ander kan overnemen',
  async run(ctx): Promise<CheckOutput> {
    const naam = ctx.asset.value;
    const cname = (await ctx.memo(`cname:${naam}`, () => ctx.net.resolveCname(naam)))[0]?.toLowerCase().replace(/\.$/, '');
    if (!cname) return { outcome: 'not_applicable', evidence: { cname: null }, message: `${naam} verwijst niet door naar een andere dienst.` };
    const doelOrg = organizationalDomain(cname);
    const eigen = organizationalDomain(ctx.domain);
    const evidence: Record<string, unknown> = { cname };

    // 1. Bekende dienst waar de naam niet meer bestaat.
    const dienst = DIENSTEN.find((d) => d.doel.test(cname));
    if (dienst) {
      evidence.dienst = dienst.naam;
      let vrij = false;
      if (dienst.bewijs.soort === 'nxdomain') {
        vrij = (await ctx.net.domainExists(cname).catch(() => null)) === false;
      } else {
        const p = await haalPagina(ctx, naam);
        vrij = Boolean(p && dienst.bewijs.tekst.test(p.res.body ?? ''));
      }
      if (vrij) {
        return overname(naam, cname, evidence, {
          zekerheid: dienst.zekerheid,
          titel: `${naam} wijst nog naar ${dienst.naam}, maar daar is niets meer`,
          uitleg: `Een ander kan die plek bij ${dienst.naam} claimen en dan een nepsite op ${naam} zetten, op jullie naam.`,
        });
      }
      return { outcome: 'ok', evidence, message: `${naam} wijst naar ${dienst.naam} en daar draait nog iets.` };
    }

    // 2. Het domein waar de verwijzing naartoe wijst, bestaat helemaal niet meer: iedereen kan het registreren.
    if (doelOrg !== eigen && doelOrg.includes('.')) {
      const bestaat = await ctx.net.domainExists(doelOrg).catch(() => null);
      if (bestaat === false) {
        return overname(naam, cname, evidence, {
          zekerheid: 'vastgesteld',
          titel: `${naam} wijst naar ${doelOrg}, maar dat domein bestaat niet meer`,
          uitleg: `Iedereen kan ${doelOrg} nu registreren. Wie dat doet, kan op ${naam} een eigen website of mail zetten, op jullie naam.`,
        });
      }
    }

    // 3. Het doel antwoordt niet meer: een oude verwijzing, opruimen.
    const doelAdressen = await ctx.net.resolveAddresses(cname).catch(() => null);
    if (doelAdressen && doelAdressen.length === 0 && (await ctx.net.domainExists(cname).catch(() => true)) === false) {
      evidence.doelBestaat = false;
      const f: FindingDraft = {
        key: 'subdomein.dode_verwijzing',
        certainty: 'vastgesteld',
        title: `${naam} wijst naar een naam die niet meer bestaat`,
        detail: `${naam} verwijst in DNS naar ${cname}, maar die naam bestaat niet meer. Het is een oude verwijzing. Haal het DNS-record weg als niemand ${naam} nog gebruikt.`,
      };
      return { outcome: 'finding', findings: [f], evidence };
    }
    return { outcome: 'ok', evidence, message: `${naam} wijst naar ${cname}; dat ziet er in orde uit.` };
  },
};

function overname(naam: string, cname: string, evidence: Record<string, unknown>, o: { zekerheid: 'vastgesteld' | 'mogelijk'; titel: string; uitleg: string }): CheckOutput {
  return {
    outcome: 'finding',
    evidence,
    findings: [
      {
        key: 'subdomein.overname',
        certainty: o.zekerheid,
        title: o.titel,
        detail:
          `${o.uitleg} Zo’n site kan wachtwoorden of betalingen ophalen en lijkt helemaal echt, want het adres klopt. ` +
          `Haal het DNS-record voor ${naam} weg (het wijst naar ${cname}), of zet de dienst weer aan als jullie hem nog gebruiken. ` +
          'We hebben dit alleen bekeken, niet uitgeprobeerd.',
      },
    ],
  };
}

/** Bevindingen bij een inlogpagina. Een gewone inlog (webmail, websitebeheer) is geen bevinding. */
function inlogBevindingen(host: string, p: InlogPagina): FindingDraft[] {
  const uit: FindingDraft[] = [];
  if (p.soort === 'beheer') {
    uit.push({
      key: 'inlog.beheer_open',
      certainty: 'vastgesteld',
      title: `Het beheerscherm van ${p.product ?? 'een systeem'} op ${host} is voor iedereen bereikbaar`,
      detail:
        'Via dit scherm kun je het hele systeem besturen. Aanvallers proberen zulke schermen de hele dag met gestolen of geraden wachtwoorden, ' +
        'en lekken in beheerschermen worden snel misbruikt. Zet het alleen open voor jullie eigen netwerk of achter een VPN, en zet tweestapsverificatie aan als het kan.',
    });
  }
  if (p.soort === 'op-afstand') {
    uit.push({
      key: 'inlog.op_afstand',
      certainty: 'vastgesteld',
      title: `Op ${host} loggen medewerkers van buitenaf in (${p.product})`,
      detail:
        'Dat is normaal, maar dit soort inlogportalen is een favoriet doelwit: aanvallers misbruiken nieuwe lekken vaak binnen een paar dagen. ' +
        'Zorg dat updates meteen worden geïnstalleerd en dat tweestapsverificatie aanstaat. Of tweestapsverificatie aanstaat, kunnen we van buitenaf niet zien.',
    });
  }
  if (!p.https && p.soort !== 'sso') {
    uit.push({
      key: 'inlog.zonder_https',
      certainty: 'vastgesteld',
      title: `Wachtwoorden op ${host} gaan onversleuteld over internet`,
      detail: `De inlogpagina op ${host} werkt zonder beveiligde verbinding (https). Wie meekijkt op hetzelfde netwerk, bijvoorbeeld een openbare wifi, kan het wachtwoord lezen. Zet https aan en stuur bezoekers er automatisch naartoe.`,
    });
  }
  return uit;
}

/** Wat draait er op een subdomein, en is het een inlogpagina? */
export const subdomeinWebsiteCheck: Check = {
  key: 'subdomein.website',
  level: 1,
  group: 'website',
  appliesTo: 'subdomein',
  title: 'Wat draait er op subdomeinen (en is het een inlogpagina?)',
  async run(ctx): Promise<CheckOutput> {
    const naam = ctx.asset.value;
    const adressen = await ctx.memo(`addr:${naam}`, () => ctx.net.resolveAddresses(naam)).catch(() => [] as string[]);
    if (adressen.length === 0) return { outcome: 'not_applicable', evidence: { website: false }, message: `${naam} antwoordt niet op een adres.` };
    if (!adressen.every(isPublicIp)) return { outcome: 'not_applicable', evidence: { website: false, intern: true }, message: `${naam} wijst naar een intern adres; dat is van buitenaf niet te bereiken.` };
    const p = await haalPagina(ctx, naam);
    if (!p) return { outcome: 'not_applicable', evidence: { website: false }, message: `Op ${naam} draait geen website die antwoordt.` };
    const inlog = herkenInlog({ url: p.res.url, status: p.res.status, headers: p.res.headers, body: p.res.body ?? '', doorNaar: p.doorNaar });
    const titel = (p.res.body ?? '').match(/<title[^>]*>([^<]{1,120})<\/title>/i)?.[1]?.trim() ?? null;
    const evidence = { website: true, status: p.res.status, url: p.res.url, titel, doorNaar: p.doorNaar, inlog };
    const findings = inlog ? inlogBevindingen(naam, inlog) : [];
    return {
      outcome: findings.length ? 'finding' : 'ok',
      findings,
      evidence,
      message: inlog ? `${inlogOmschrijving(inlog)} op ${naam}.` : `Op ${naam} draait een website.`,
    };
  },
};

/** Inlogpagina op de gewone website (homepage, of de bekende WordPress-inlog als de site WordPress is). */
export const webInlogCheck: Check = {
  key: 'web.inlog',
  level: 1,
  group: 'website',
  appliesTo: 'website',
  title: 'Inlogpagina’s en beheerschermen op de website',
  async run(ctx): Promise<CheckOutput> {
    const start = ctx.asset.value.endsWith('/') ? ctx.asset.value : `${ctx.asset.value}/`;
    const chain = await fetchChain(ctx, start);
    const home = chain.final;
    let inlog = herkenInlog({ url: home.url, status: home.status, headers: home.headers, body: home.body ?? '', doorNaar: chain.leftDomainTo });
    if (!inlog && /\/wp-content\//.test(home.body ?? '')) {
      // WordPress heeft altijd dezelfde inlog; die bezoeken we zoals een gewone bezoeker.
      const url = new URL('/wp-login.php', home.url).toString();
      const res = await ctx.memo(`get:${url}`, () => ctx.net.httpGet(url)).catch(() => null);
      if (res && res.status === 200) inlog = herkenInlog({ url, status: res.status, headers: res.headers, body: res.body ?? '' });
    }
    if (!inlog) return { outcome: 'ok', evidence: { inlog: null }, message: 'Geen inlogpagina gevonden op de website.' };
    const host = new URL(ctx.asset.value).hostname;
    const findings = inlogBevindingen(host, inlog);
    return { outcome: findings.length ? 'finding' : 'ok', findings, evidence: { inlog }, message: `${inlogOmschrijving(inlog)} op ${host}.` };
  },
};
