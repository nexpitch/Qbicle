import { kind, kinderen, leesXml, tekstVan, XmlFout } from './xml.ts';

/**
 * Een geaggregeerd DMARC-rapport (RFC 7489 bijlage C, en DMARCbis/2.0). Alleen tellingen per
 * verzendende server: geen mailinhoud en geen persoonsgegevens van ontvangers. Forensische
 * rapporten (ruf, met kopregels of inhoud van echte mail) lezen we bewust NIET.
 */

export type Beleid = 'none' | 'quarantine' | 'reject';
export type Uitslag = 'pass' | 'fail' | 'none' | 'softfail' | 'neutral' | 'temperror' | 'permerror' | 'policy';

export interface RapportRij {
  ip: string;
  aantal: number;
  /** Wat de ontvanger deed: afgeleverd, in spam of geweigerd. */
  behandeling: Beleid;
  /** DMARC-uitslag per methode, na alignment (policy_evaluated). */
  dkim: 'pass' | 'fail';
  spf: 'pass' | 'fail';
  /** Domein in de Van-regel. */
  vanDomein: string;
  envelopVan: string | null;
  /** Domeinen die DKIM tekenden (d=), met uitslag. */
  dkimHandtekeningen: { domein: string; selector: string | null; uitslag: string }[];
  spfDomein: string | null;
  spfUitslag: string | null;
  /** Reden bij afwijken van het beleid (forwarded, mailing_list, local_policy, ...). */
  redenen: string[];
}

export interface DmarcRapport {
  /** Wie het rapport stuurde, bijv. google.com of Outlook.com. */
  rapporteur: string;
  rapporteurAdres: string | null;
  rapportId: string;
  begin: Date;
  eind: Date;
  domein: string;
  beleid: {
    p: Beleid | null;
    sp: Beleid | null;
    pct: number | null;
    adkim: 'r' | 's' | null;
    aspf: 'r' | 's' | null;
  };
  rijen: RapportRij[];
}

export class RapportFout extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RapportFout';
  }
}

const BELEID = new Set(['none', 'quarantine', 'reject']);
const beleid = (s: string): Beleid | null => (BELEID.has(s.toLowerCase()) ? (s.toLowerCase() as Beleid) : null);
const IP = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-fA-F:.]{2,45})$/;
const DOMEIN = /^[a-z0-9._-]{1,253}$/;

function domeinOf(s: string): string {
  const d = s.trim().toLowerCase().replace(/\.$/, '');
  return DOMEIN.test(d) ? d : '';
}

function tijd(s: string): Date {
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) throw new RapportFout('Ongeldige periode in rapport.');
  return new Date(n * 1000);
}

/** Maximaal aantal rijen per rapport; grote ontvangers sturen er soms duizenden. */
export const MAX_RIJEN = 20_000;

export function leesRapport(xml: string): DmarcRapport {
  let wortel;
  try {
    wortel = leesXml(xml);
  } catch (err) {
    throw new RapportFout(err instanceof XmlFout ? err.message : 'Onleesbare XML.');
  }
  if (wortel.naam !== 'feedback') throw new RapportFout(`Geen DMARC-rapport (begint met <${wortel.naam}>).`);
  const meta = kind(wortel, 'report_metadata');
  const pol = kind(wortel, 'policy_published');
  const periode = kind(meta, 'date_range');
  const domein = domeinOf(tekstVan(pol, 'domain'));
  if (!meta || !pol || !domein) throw new RapportFout('Rapport mist metadata of domein.');
  const rapportId = tekstVan(meta, 'report_id').slice(0, 200);
  if (!rapportId) throw new RapportFout('Rapport zonder id.');
  const records = kinderen(wortel, 'record');
  if (records.length > MAX_RIJEN) throw new RapportFout('Rapport met te veel rijen.');
  const pct = tekstVan(pol, 'pct');
  const rijen: RapportRij[] = [];
  for (const r of records) {
    const row = kind(r, 'row');
    const ev = kind(row, 'policy_evaluated');
    const id = kind(r, 'identifiers');
    const auth = kind(r, 'auth_results');
    const ip = tekstVan(row, 'source_ip');
    const aantal = Number(tekstVan(row, 'count'));
    if (!IP.test(ip) || !Number.isInteger(aantal) || aantal < 0) continue;
    const spfAuth = kinderen(auth, 'spf')[0];
    rijen.push({
      ip,
      aantal,
      behandeling: beleid(tekstVan(ev, 'disposition')) ?? 'none',
      dkim: tekstVan(ev, 'dkim').toLowerCase() === 'pass' ? 'pass' : 'fail',
      spf: tekstVan(ev, 'spf').toLowerCase() === 'pass' ? 'pass' : 'fail',
      vanDomein: domeinOf(tekstVan(id, 'header_from')) || domein,
      envelopVan: domeinOf(tekstVan(id, 'envelope_from')) || null,
      dkimHandtekeningen: kinderen(auth, 'dkim')
        .slice(0, 10)
        .map((d) => ({ domein: domeinOf(tekstVan(d, 'domain')), selector: tekstVan(d, 'selector').slice(0, 100) || null, uitslag: tekstVan(d, 'result').toLowerCase().slice(0, 20) }))
        .filter((d) => d.domein),
      spfDomein: spfAuth ? domeinOf(tekstVan(spfAuth, 'domain')) || null : null,
      spfUitslag: spfAuth ? tekstVan(spfAuth, 'result').toLowerCase().slice(0, 20) || null : null,
      redenen: kinderen(ev, 'reason')
        .map((x) => tekstVan(x, 'type').toLowerCase().slice(0, 40))
        .filter(Boolean),
    });
  }
  const adkim = tekstVan(pol, 'adkim').toLowerCase();
  const aspf = tekstVan(pol, 'aspf').toLowerCase();
  return {
    rapporteur: tekstVan(meta, 'org_name').slice(0, 200) || 'onbekend',
    rapporteurAdres: tekstVan(meta, 'email').slice(0, 200) || null,
    rapportId,
    begin: tijd(tekstVan(periode, 'begin')),
    eind: tijd(tekstVan(periode, 'end')),
    domein,
    beleid: {
      p: beleid(tekstVan(pol, 'p')),
      sp: beleid(tekstVan(pol, 'sp')),
      pct: pct && Number.isFinite(Number(pct)) ? Math.max(0, Math.min(100, Number(pct))) : null,
      adkim: adkim === 's' || adkim === 'r' ? adkim : null,
      aspf: aspf === 's' || aspf === 'r' ? aspf : null,
    },
    rijen,
  };
}

/** Kwam de mail goed door DMARC? (één van beide gealigneerd geslaagd) */
export const geslaagd = (r: Pick<RapportRij, 'dkim' | 'spf'>): boolean => r.dkim === 'pass' || r.spf === 'pass';

/**
 * Is dit een forensisch rapport (ruf / ARF auth-failure)? Die bevatten kopregels of inhoud
 * van echte mail en persoonsgegevens: we gooien ze direct weg, zonder iets te bewaren.
 */
export function isForensisch(b: { onderwerp: string; tekst: string; bijlagen: { naam: string; type: string }[] }): boolean {
  if (b.bijlagen.some((x) => x.type === 'message/feedback-report' || x.type === 'message/rfc822-headers' || x.type === 'text/rfc822-headers')) return true;
  if (/feedback-type:\s*auth-failure/i.test(b.tekst)) return true;
  return /^\s*(fwd?:\s*)?(dmarc\s+)?(forensic|failure)\s+report/i.test(b.onderwerp);
}
