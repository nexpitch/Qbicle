import { isPublicIp } from '../ip.ts';
import type { TlsInfo } from '../net.ts';
import type { Check, CheckContext, FindingDraft } from '../types.ts';
import { isNullMx, mailTarget, measuredOnNote } from './maildomain.ts';
import { dmarcStandVan } from './nagemaakt.ts';

/**
 * MTA-STS (RFC 8461) en TLS-rapportage (RFC 8460): gaat mail náár jullie altijd versleuteld?
 *
 * Zonder MTA-STS kan iemand die tussen twee mailservers zit de versleuteling weghalen
 * en mail meelezen. Met MTA-STS zegt het domein: "lever alleen versleuteld af, en alleen
 * bij deze mailservers".
 *
 * Wat we meer doen dan "staat het aan?":
 * - We vergelijken de toegestane mailservers in het beleid met de echte MX-records.
 *   Staat het beleid op afdwingen en ontbreekt er een mailserver, dan weigeren
 *   verzenders die MTA-STS volgen mail aan jullie. Dat is de duurste fout, en die zie
 *   je zelf niet (de verzender krijgt de foutmelding, niet jij).
 * - We controleren het certificaat van mta-sts.<domein>: zonder geldig certificaat
 *   negeren verzenders het beleid stilletjes.
 * - We maken het beleid en de twee DNS-regels kant-en-klaar uit de echte MX-records.
 *
 * Alleen DNS, één TLS-verbinding en één GET naar https://mta-sts.<domein> (niveau 1).
 * We maken geen verbinding met de mailservers zelf (geen SMTP-probes, scangrenzen).
 */

export type MtaStsMode = 'enforce' | 'testing' | 'none';

export interface MtaStsPolicy {
  version: string | null;
  mode: MtaStsMode | null;
  mx: string[];
  maxAge: number | null;
  /** Wat niet klopt aan het bestand, in gewone taal. Leeg = in orde. */
  fouten: string[];
}

/** Beleid lezen volgens RFC 8461 §3.2: regels "sleutel: waarde". Onbekende sleutels negeren we. */
export function parseMtaStsPolicy(body: string): MtaStsPolicy {
  let version: string | null = null;
  let mode: MtaStsMode | null = null;
  let maxAge: number | null = null;
  const mx: string[] = [];
  const fouten: string[] = [];
  let modeRuw: string | null = null;
  for (const line of body.split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    const k = line.slice(0, i).trim().toLowerCase();
    const v = line.slice(i + 1).trim();
    if (k === 'version' && version === null) version = v;
    else if (k === 'mode' && modeRuw === null) modeRuw = v.toLowerCase();
    else if (k === 'max_age' && maxAge === null) maxAge = /^\d{1,10}$/.test(v) ? Number(v) : NaN;
    else if (k === 'mx' && v) mx.push(v.toLowerCase().replace(/\.$/, ''));
  }
  if (modeRuw === 'enforce' || modeRuw === 'testing' || modeRuw === 'none') mode = modeRuw;
  if (version !== 'STSv1') fouten.push('de regel "version: STSv1" ontbreekt of klopt niet');
  if (mode === null) fouten.push(modeRuw ? `"mode: ${modeRuw}" bestaat niet (kies enforce, testing of none)` : 'de regel "mode:" ontbreekt');
  if (maxAge === null || Number.isNaN(maxAge)) fouten.push('de regel "max_age:" ontbreekt of is geen getal');
  else if (maxAge > 31_557_600) fouten.push('"max_age" is langer dan één jaar (het maximum)');
  if (mode !== 'none' && mx.length === 0) fouten.push('er staat geen enkele "mx:"-regel in, dus geen mailserver is toegestaan');
  return { version, mode, mx, maxAge: maxAge !== null && Number.isNaN(maxAge) ? null : maxAge, fouten };
}

/** RFC 8461 §4.1: exacte naam, of "*.voorbeeld.nl" voor precies één label ervoor. */
export function mxPastBijPatroon(host: string, patroon: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  const p = patroon.toLowerCase().replace(/\.$/, '');
  if (p.startsWith('*.')) {
    const rest = p.slice(2);
    if (!h.endsWith(`.${rest}`)) return false;
    const label = h.slice(0, h.length - rest.length - 1);
    return label.length > 0 && !label.includes('.');
  }
  return h === p;
}

export function mxNietInBeleid(mxHosts: string[], patronen: string[]): string[] {
  return mxHosts.filter((h) => !patronen.some((p) => mxPastBijPatroon(h, p)));
}

/** De TXT-regel op _mta-sts.<domein>: "v=STSv1; id=...". */
export function parseStsRecord(txt: string): { id: string | null } | null {
  const t = txt.trim();
  if (!/^v=STSv1\s*(;|$)/i.test(t)) return null;
  const id = /(?:^|;)\s*id=([A-Za-z0-9]{1,32})\s*(;|$)/.exec(t)?.[1] ?? null;
  return { id };
}

/** De TXT-regel op _smtp._tls.<domein>: "v=TLSRPTv1; rua=mailto:...". */
export function parseTlsRptRecord(txt: string): { rua: string[] } | null {
  const t = txt.trim();
  if (!/^v=TLSRPTv1\s*(;|$)/i.test(t)) return null;
  const rua = /(?:^|;)\s*rua=([^;]+)/i.exec(t)?.[1];
  return { rua: rua ? rua.split(',').map((x) => x.trim()).filter(Boolean) : [] };
}

/** Kant-en-klaar voorstel uit de echte MX-records: eerst meekijken (testing), daarna afdwingen. */
export function mtaStsVoorstel(domain: string, mxHosts: string[], now: Date, rua?: string) {
  const hosts = [...new Set(mxHosts.map((h) => h.toLowerCase().replace(/\.$/, '')))].sort();
  const id = now.toISOString().slice(0, 10).replace(/-/g, '') + '01';
  const beleid = (mode: 'testing' | 'enforce') =>
    ['version: STSv1', `mode: ${mode}`, ...hosts.map((h) => `mx: ${h}`), `max_age: ${mode === 'testing' ? 604800 : 1209600}`, ''].join('\n');
  return {
    beleidsUrl: `https://mta-sts.${domain}/.well-known/mta-sts.txt`,
    beleidTesting: beleid('testing'),
    beleidEnforce: beleid('enforce'),
    stsRegel: { naam: `_mta-sts.${domain}`, waarde: `v=STSv1; id=${id}` },
    tlsRptRegel: { naam: `_smtp._tls.${domain}`, waarde: `v=TLSRPTv1; rua=${rua ?? `mailto:tls-rapport@${domain}`}` },
  };
}

function lijst(xs: string[]): string {
  if (xs.length <= 1) return xs.join('');
  return `${xs.slice(0, -1).join(', ')} en ${xs[xs.length - 1]}`;
}

async function dmarcStand(ctx: CheckContext, name: string, orgDomain: string) {
  for (const n of [...new Set([name, orgDomain])]) {
    const txt = await ctx.net.resolveTxt(`_dmarc.${n}`).catch(() => null);
    const stand = dmarcStandVan(txt);
    if (stand !== 'geen') return stand;
  }
  return 'geen' as const;
}

export const mtaStsCheck: Check = {
  key: 'mail.mtasts',
  level: 1,
  group: 'e-mail',
  appliesTo: 'domein',
  title: 'MTA-STS: komt mail aan jullie altijd versleuteld binnen?',
  async run(ctx) {
    const target = await mailTarget(ctx);
    const d = target.name;
    const note = measuredOnNote(ctx.domain, target);
    let mxRecs: { exchange: string; priority: number }[];
    try {
      mxRecs = await ctx.memo(`mx:${d}`, () => ctx.net.resolveMx(d));
    } catch {
      return { outcome: 'unknown', message: `We konden de mailservers van ${d} nu niet opzoeken, dus MTA-STS is niet gecontroleerd.` };
    }
    if (mxRecs.length === 0 || isNullMx(mxRecs)) {
      return {
        outcome: 'not_applicable',
        evidence: { measuredOn: d, mx: [] },
        message: `${d} ontvangt geen mail, dus MTA-STS is hier niet nodig.${note}`,
      };
    }
    const mxHosts = mxRecs.map((m) => m.exchange.toLowerCase().replace(/\.$/, ''));
    const voorstel = mtaStsVoorstel(d, mxHosts, ctx.now);
    const [stsTxt, rptTxt] = await Promise.all([
      ctx.net.resolveTxt(`_mta-sts.${d}`).catch(() => null),
      ctx.net.resolveTxt(`_smtp._tls.${d}`).catch(() => null),
    ]);
    if (stsTxt === null) {
      return { outcome: 'unknown', evidence: { measuredOn: d, mx: mxHosts }, message: `We konden _mta-sts.${d} nu niet opzoeken, dus MTA-STS is niet gecontroleerd.` };
    }
    const stsRecords = stsTxt.filter((t) => /^v=STSv1/i.test(t.trim()));
    const tlsRpt = rptTxt?.map(parseTlsRptRecord).find((x) => x !== null) ?? null;
    const evidence: Record<string, unknown> = {
      measuredOn: d,
      mx: mxHosts,
      stsRecords,
      tlsRpt: rptTxt === null ? 'onbekend' : tlsRpt,
      voorstel,
    };
    const findings: FindingDraft[] = [];
    const rptFinding = (): FindingDraft | null =>
      rptTxt !== null && !tlsRpt
        ? {
            key: 'tlsrpt.missing',
            certainty: 'vastgesteld',
            title: 'Je krijgt geen melding als versleuteld afleveren mislukt',
            detail: `Er staat geen TLS-rapportageregel op _smtp._tls.${d}. Mailservers die jullie mail niet versleuteld kunnen afleveren, laten dat dan aan niemand weten. Met de regel krijg je dagelijks een kort rapport.`,
          }
        : null;

    if (stsRecords.length === 0) {
      evidence.dmarc = await dmarcStand(ctx, d, target.orgDomain);
      if (evidence.dmarc !== 'reject' && evidence.dmarc !== 'quarantine') {
        return {
          outcome: 'not_applicable',
          evidence,
          message: `MTA-STS staat niet aan op ${d}. Dat is de stap ná nepmail tegenhouden: zet eerst DMARC op streng, daarna helpt MTA-STS tegen meelezen onderweg.${note}`,
        };
      }
      findings.push({
        key: 'mtasts.missing',
        certainty: 'vastgesteld',
        title: 'Mail aan jullie kan onderweg onversleuteld gaan',
        detail: `Nepmail uit jullie naam houd je al tegen. De volgende stap is MTA-STS: daarmee leveren andere mailservers mail aan ${d} alleen nog versleuteld af, en alleen bij jullie eigen mailservers (${lijst(mxHosts.slice(0, 3))}). Het beleid en de regels staan voor je klaar.${note}`,
      });
      return { outcome: 'finding', evidence, findings };
    }

    const sts = stsRecords.length === 1 ? parseStsRecord(stsRecords[0]!) : null;
    if (stsRecords.length > 1 || !sts?.id) {
      findings.push({
        key: 'mtasts.policy_invalid',
        certainty: 'vastgesteld',
        title: 'De MTA-STS-regel in DNS klopt niet',
        detail:
          stsRecords.length > 1
            ? `Er staan ${stsRecords.length} MTA-STS-regels op _mta-sts.${d}. Verzenders negeren MTA-STS dan helemaal. Laat er één over.`
            : `De regel op _mta-sts.${d} mist een geldige "id=" (letters en cijfers, hooguit 32). Verzenders negeren MTA-STS dan.`,
      });
      const r = rptFinding();
      if (r) findings.push(r);
      return { outcome: 'finding', evidence, findings };
    }

    // Het beleid ophalen: geldig certificaat, status 200, geen doorverwijzing (RFC 8461 §3.3).
    const host = `mta-sts.${d}`;
    const url = voorstel.beleidsUrl;
    let tls: TlsInfo | null = null;
    let body: string | null = null;
    let probleem: string | null = null;
    // Eerst het adres: bestaat de naam, en is het een openbaar adres (nooit iets interns benaderen)?
    const adressen = await ctx.net.resolveAddresses(host).catch(() => null);
    if (adressen === null) {
      return {
        outcome: 'unknown',
        evidence,
        message: `MTA-STS staat aan, maar we konden ${host} nu niet opzoeken. Dat kan aan onze kant liggen; het is dus niet gecontroleerd.`,
      };
    }
    if (adressen.length === 0) probleem = `het webadres ${host} bestaat niet`;
    else if (!adressen.some(isPublicIp)) probleem = `het webadres ${host} wijst naar een intern adres dat van buiten niet bereikbaar is`;
    if (!probleem) {
      try {
        tls = await ctx.memo(`tls:${host}`, () => ctx.net.tlsHandshake(host, 443));
      } catch (e) {
        return {
          outcome: 'unknown',
          evidence: { ...evidence, error: (e as { code?: string }).code ?? String(e) },
          message: `MTA-STS staat aan, maar we konden ${host} nu niet bereiken om het beleid te lezen. Dat kan aan onze kant liggen; het is dus niet gecontroleerd.`,
        };
      }
    }
    if (!probleem && tls && (!tls.authorized || !tls.nameMatches)) {
      probleem = `het certificaat van ${host} is niet geldig${tls.authorizationError ? ` (${tls.authorizationError})` : ''}`;
    }
    if (!probleem) {
      try {
        const res = await ctx.net.httpGet(url);
        evidence.status = res.status;
        if (res.status >= 300 && res.status < 400) probleem = `${url} stuurt door naar een ander adres, en dat mag niet bij MTA-STS`;
        else if (res.status !== 200) probleem = `${url} geeft foutcode ${res.status}`;
        else body = res.body;
      } catch (e) {
        return {
          outcome: 'unknown',
          evidence: { ...evidence, error: (e as { code?: string }).code ?? String(e) },
          message: `MTA-STS staat aan, maar het beleid op ${url} kwam nu niet binnen. Dat kan aan onze kant liggen; het is dus niet gecontroleerd.`,
        };
      }
    }
    if (probleem || body === null) {
      findings.push({
        key: 'mtasts.policy_unreachable',
        certainty: 'vastgesteld',
        title: 'MTA-STS staat aan, maar verzenders kunnen het beleid niet lezen',
        detail: `In DNS staat dat MTA-STS aan is, maar ${probleem ?? 'het beleid is niet te lezen'}. Verzenders negeren MTA-STS dan, dus het beschermt nu niets.`,
      });
      const r = rptFinding();
      if (r) findings.push(r);
      return { outcome: 'finding', evidence, findings };
    }

    const beleid = parseMtaStsPolicy(body);
    evidence.beleid = beleid;
    if (beleid.fouten.length > 0) {
      findings.push({
        key: 'mtasts.policy_invalid',
        certainty: 'vastgesteld',
        title: 'Het MTA-STS-beleid bevat een fout',
        detail: `In ${url} klopt iets niet: ${lijst(beleid.fouten)}. Verzenders negeren het beleid dan, of weigeren in het ergste geval mail.`,
      });
    } else if (beleid.mode !== 'none') {
      const mist = mxNietInBeleid(mxHosts, beleid.mx);
      evidence.mxNietInBeleid = mist;
      if (mist.length > 0) {
        const afdwingen = beleid.mode === 'enforce';
        findings.push({
          key: afdwingen ? 'mtasts.mx_mismatch' : 'mtasts.mx_mismatch_testing',
          certainty: 'vastgesteld',
          title: afdwingen ? 'Mail aan jullie kan geweigerd worden: een mailserver ontbreekt in MTA-STS' : 'Een mailserver ontbreekt in het MTA-STS-beleid',
          detail: afdwingen
            ? `Jullie mail komt binnen via ${lijst(mist)}, maar die staat niet in het MTA-STS-beleid, terwijl het beleid op afdwingen staat. Verzenders die MTA-STS volgen (zoals Gmail en Outlook) weigeren dan mail aan jullie. Jij ziet daar niets van: de verzender krijgt de foutmelding. Zet de mailserver in het beleid of zet het beleid terug op testing.`
            : `Jullie mail komt binnen via ${lijst(mist)}, maar die staat niet in het MTA-STS-beleid. Het beleid staat op testing, dus er gaat nu niets mis. Zet je het op afdwingen zonder dit te herstellen, dan wordt mail aan jullie geweigerd.`,
        });
      } else if (beleid.mode === 'testing') {
        findings.push({
          key: 'mtasts.testing',
          certainty: 'vastgesteld',
          title: 'MTA-STS kijkt alleen mee en dwingt nog niets af',
          detail: `Het beleid staat op testing: verzenders melden problemen, maar leveren mail ook onversleuteld af. ${tlsRpt ? 'Laten de TLS-rapporten twee weken geen fouten zien, zet dan "mode: enforce".' : 'Zet eerst TLS-rapportage aan, dan zie je of afdwingen veilig kan.'}`,
        });
      }
    } else {
      findings.push({
        key: 'mtasts.mode_none',
        certainty: 'vastgesteld',
        title: 'MTA-STS staat uitgeschakeld',
        detail: `Het beleid in ${url} staat op "mode: none". Dat is de stand om MTA-STS uit te zetten; het beschermt dan niets.`,
      });
    }
    const r = rptFinding();
    if (r) findings.push(r);
    if (findings.length > 0) return { outcome: 'finding', evidence, findings };
    return {
      outcome: 'ok',
      evidence,
      message: `MTA-STS staat op afdwingen en alle mailservers staan in het beleid: mail aan ${d} komt altijd versleuteld binnen.${note}`,
    };
  },
};
