import type { CtWaarneming, ScanReport } from '@qbicle/scanner';

/**
 * Bewaking, het rekenwerk (pure functies, geen database).
 *
 * 1. `waarnemingen(report)`: per asset de feiten die de scan echt kon zien.
 *    Een check die niet lukte (unknown, error) levert geen feit op. Zo telt
 *    "niet gemeten" nooit als een verandering.
 * 2. `vergelijk(feit, normaal, nu)`: is de nieuwe waarde afwijkend van wat normaal
 *    is voor dit asset? Normaal = de waarden uit de laatste waarnemingen. Een waarde
 *    die recent al eens voorkwam (bijvoorbeeld wisselende adressen van een CDN) is
 *    normaal en geeft geen signaal.
 * 3. `beoordeel(...)`: maakt van een verandering een signaal in gewone taal: hoe
 *    ernstig, wat er gebeurde, en wat de klant nu moet doen.
 *
 * Grenzen: dit werkt alleen op wat de passieve scan van buitenaf ziet (DNS, één
 * TLS-verbinding, de homepage) en op openbare certificaatlogboeken. Geen poortscans,
 * geen inlogpogingen.
 */

export type FeitWaarde = string | string[];
export type Feiten = Record<string, FeitWaarde>;
export type Ernst = 'crit' | 'warn' | 'info';

export interface AssetRef {
  type: string;
  value: string;
}

export interface Waarneming {
  asset: AssetRef;
  feiten: Feiten;
}

/**
 * Hoeveel vorige waarnemingen samen "normaal" bepalen. Met een dagelijkse ronde is
 * dat ongeveer een week: wisselende adressen van een CDN tellen dan als normaal.
 */
export const NORMAAL_VENSTER = 7;

const KLAAR = new Set(['ok', 'finding', 'not_applicable']);
const uniekGesorteerd = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))].sort();
const host = (websiteValue: string) => websiteValue.replace(/^https?:\/\//, '').replace(/\/.*$/, '');

/** Haalt per asset de vergelijkbare feiten uit een scanrapport. */
export function waarnemingen(report: ScanReport): Waarneming[] {
  const per = new Map<string, Waarneming>();
  const get = (a: AssetRef) => {
    const k = `${a.type}|${a.value}`;
    if (!per.has(k)) per.set(k, { asset: { type: a.type, value: a.value }, feiten: {} });
    return per.get(k)!.feiten;
  };
  for (const a of report.assets) get(a);

  for (const c of report.checks) {
    if (!KLAAR.has(c.outcome)) continue;
    const f = get(c.asset);
    const e = c.evidence as Record<string, any>;
    switch (c.checkKey) {
      case 'mail.spf': {
        const records = Array.isArray(e.records) ? (e.records as string[]) : null;
        if (records) f['mail.spf'] = records.length ? uniekGesorteerd(records.map((r) => r.replace(/\s+/g, ' ').toLowerCase())) : ['geen'];
        if (Array.isArray(e.mx)) f['mail.mx'] = e.mx.length ? uniekGesorteerd((e.mx as string[]).map((m) => m.toLowerCase().replace(/\.$/, ''))) : ['geen'];
        break;
      }
      case 'mail.dmarc': {
        const records = Array.isArray(e.records) ? e.records : [];
        const tags = (e.tags ?? {}) as Record<string, string>;
        const p = (e.effectivePolicy as string | undefined) ?? tags.p;
        f['mail.dmarc'] = records.length === 0 ? 'geen' : typeof p === 'string' ? p.toLowerCase() : 'onbekend';
        break;
      }
      case 'mail.dkim': {
        const found = Array.isArray(e.found) ? (e.found as { selector: string; revoked: boolean }[]) : [];
        f['mail.dkim'] = uniekGesorteerd(found.filter((x) => !x.revoked).map((x) => x.selector));
        break;
      }
      case 'dns.dnssec':
        if (typeof e.hasDs === 'boolean') f['dns.dnssec'] = e.bogus ? 'kapot' : e.hasDs && e.validated ? 'aan' : 'uit';
        // Nameservers: alleen als het opvragen lukte en er antwoord was (leeg = niet gemeten, geen feit).
        if (Array.isArray(e.ns) && e.ns.length) f['dns.ns'] = uniekGesorteerd((e.ns as string[]).map((h) => h.toLowerCase().replace(/\.$/, '')));
        break;
      case 'dns.caa': {
        const recs = Array.isArray(e.records) ? (e.records as { tag: string; value: string }[]) : [];
        f['dns.caa'] = uniekGesorteerd(recs.filter((r) => r.tag === 'issue' || r.tag === 'issuewild').map((r) => r.value.toLowerCase()));
        break;
      }
      case 'tls.certificate': {
        const cert = e.cert as { issuer?: string | null; fingerprint256?: string } | null | undefined;
        if (cert?.issuer) f['tls.uitgever'] = cert.issuer;
        if (cert?.fingerprint256) f['tls.certificaat'] = cert.fingerprint256;
        break;
      }
      case 'web.https_redirect':
        if (c.outcome === 'ok' || c.outcome === 'finding') f['web.https'] = c.outcome === 'ok' ? 'ja' : 'nee';
        break;
      case 'web.headers': {
        const h = (e.headers ?? null) as Record<string, string | null> | null;
        if (h) f['web.headers'] = uniekGesorteerd(Object.entries(h).filter(([, v]) => v).map(([k]) => k));
        break;
      }
      case 'web.software': {
        const sw = Array.isArray(e.software) ? (e.software as { product: string; version: string | null }[]) : null;
        if (sw) f['web.software'] = uniekGesorteerd(sw.map((s) => (s.version ? `${s.product} ${s.version}` : s.product)));
        const hosting = e.hosting as { naam?: string } | null | undefined;
        if (hosting?.naam) f['web.hosting'] = hosting.naam;
        break;
      }
    }
  }

  // Websites en hun adressen: alleen als het opzoeken van alle websites lukte.
  const domein = report.assets.find((a) => a.type === 'domein');
  if (domein && report.websites.length && report.websites.every((w) => w.status !== 'onbekend')) {
    get(domein)['dns.websites'] = uniekGesorteerd(report.websites.filter((w) => w.status === 'gevonden').map((w) => w.host));
    for (const w of report.websites.filter((w) => w.status === 'gevonden')) {
      get({ type: 'website', value: `https://${w.host}` })['web.adressen'] = uniekGesorteerd(w.addresses);
    }
  }
  return [...per.values()].filter((w) => Object.keys(w.feiten).length > 0);
}

/**
 * Feiten uit de openbare certificaatlogboeken, voor het domein-asset: welke namen
 * onder het domein een geldig certificaat hebben, en wie die uitgaf. Geen antwoord
 * van het logboek = geen feit (dus nooit een vals "verdwenen").
 */
export function ctFeiten(ct: CtWaarneming | null | undefined): Feiten {
  if (!ct) return {};
  const namen = uniekGesorteerd(ct.namen);
  // Een lege lijst is bijna altijd een hapering van het logboek (crt.sh geeft dan "[]"),
  // geen echte toestand. Dus: geen feit. Anders lijkt de volgende echte lijst "nieuw".
  if (!namen.length) return {};
  return { 'ct.namen': namen, 'ct.uitgevers': uniekGesorteerd(ct.uitgevers) };
}

/**
 * Feiten uit een bron die soms maar een deel teruggeeft (de certificaatlogboeken). Daar
 * telt een waarde pas als nieuw als hij in geen enkele waarneming in het venster voorkwam.
 */
const VERZAMEL_FEITEN = new Set(['ct.namen', 'ct.uitgevers']);

const sleutel = (v: FeitWaarde) => JSON.stringify(v);

/**
 * Is `nu` afwijkend van normaal? Geeft de laatste normale waarde terug (voor "was"),
 * of null als er niets bijzonders is: geen eerdere meting (leerscan), of de waarde
 * kwam in het venster al eens voor.
 */
export function vergelijk(normaal: (FeitWaarde | undefined)[], nu: FeitWaarde | undefined): FeitWaarde | null {
  if (nu === undefined) return null;
  const eerder = normaal.filter((v): v is FeitWaarde => v !== undefined);
  if (eerder.length === 0) return null;
  if (eerder.some((v) => sleutel(v) === sleutel(nu))) return null;
  return eerder[0]!;
}

/**
 * Als vergelijk, maar voor een lijst uit een bron die soms een deel teruggeeft: alleen
 * waarden die in geen enkele eerdere waarneming stonden, zijn nieuw. Geeft dan alles wat
 * eerder gezien is terug (voor "was"), anders null.
 */
export function vergelijkVerzameling(normaal: (FeitWaarde | undefined)[], nu: FeitWaarde | undefined): FeitWaarde | null {
  if (nu === undefined) return null;
  const eerder = normaal.filter((v): v is FeitWaarde => v !== undefined);
  if (eerder.length === 0) return null;
  const gezien = new Set(eerder.flatMap((v) => (Array.isArray(v) ? v : [v])));
  const nuLijst = Array.isArray(nu) ? nu : [nu];
  if (nuLijst.every((x) => gezien.has(x))) return null;
  return [...gezien].sort();
}

export interface Signaal {
  feit: string;
  ernst: Ernst;
  titel: string;
  uitleg: string;
  watNu: string;
  voor: FeitWaarde;
  na: FeitWaarde;
}

const lijst = (v: FeitWaarde) => (Array.isArray(v) ? v : [v]);
const tekst = (v: FeitWaarde) => {
  const l = lijst(v).filter((x) => x !== 'geen');
  return l.length ? l.join(', ') : 'niets';
};
const erbij = (voor: FeitWaarde, na: FeitWaarde) => lijst(na).filter((x) => !lijst(voor).includes(x));
const eraf = (voor: FeitWaarde, na: FeitWaarde) => lijst(voor).filter((x) => !lijst(na).includes(x));

/** Grofweg de partij achter een servernaam: de laatste twee delen (outlook.com, google.com). */
const partij = (h: string) => h.split('.').slice(-2).join('.');
/** Partij achter een nameserver: de naam zonder extensie (TransIP gebruikt transip.net, .nl én .eu). */
const nsPartij = (h: string) => h.split('.').slice(-2, -1)[0] ?? h;

const DMARC_STERKTE: Record<string, number> = { geen: 0, onbekend: 0, none: 1, quarantine: 2, reject: 3 };
const DMARC_UITLEG: Record<string, string> = {
  geen: 'geen DMARC',
  onbekend: 'onduidelijk beleid',
  none: 'alleen meekijken (p=none)',
  quarantine: 'verdachte mail naar spam (p=quarantine)',
  reject: 'nep-mail weigeren (p=reject)',
};

/** CAA-waarden en hoe de uitgever in het certificaat heet. Alleen bekende partijen. */
const CAA_UITGEVERS: Record<string, string[]> = {
  'letsencrypt.org': ['letsencrypt'],
  'pki.goog': ['google'],
  'amazon.com': ['amazon'],
  'amazontrust.com': ['amazon'],
  'awstrust.com': ['amazon'],
  'sectigo.com': ['sectigo', 'comodo'],
  'comodoca.com': ['sectigo', 'comodo'],
  'digicert.com': ['digicert'],
  'globalsign.com': ['globalsign'],
  'zerossl.com': ['zerossl'],
  'ssl.com': ['sslcom'],
  'buypass.com': ['buypass'],
  'harica.gr': ['harica'],
  'certum.pl': ['certum', 'asseco'],
  'entrust.net': ['entrust'],
  'microsoft.com': ['microsoft'],
};

/**
 * Staat de CAA-regel deze uitgever zeker niet toe? Alleen "ja" als we alle
 * CAA-waarden kennen; bij een onbekende waarde zeggen we niets (geen valse alarmen).
 */
export function uitgeverNietToegestaan(uitgever: string, caa: string[]): boolean {
  if (caa.length === 0) return false;
  const u = uitgever.toLowerCase().replace(/[^a-z0-9]/g, '');
  const bekend = caa.map((c) => CAA_UITGEVERS[c.split(';')[0]!.trim()]);
  if (bekend.some((b) => !b)) return false;
  return !bekend.some((b) => b!.some((k) => u.includes(k)));
}

const NIET_HERKEND = 'Herken je dit niet? Klik op "Dit herken ik niet" en neem vandaag contact op met wie je domein of DNS beheert.';
const WEL_HERKEND = 'Weet je hiervan (een bewuste wijziging door jou, je IT-partner of webbouwer)? Klik op "Dit klopt".';

/**
 * Maakt van één afwijking een signaal. `context` bevat de andere veranderingen op
 * hetzelfde asset in dezelfde scan, zodat combinaties zwaarder wegen (nieuwe adressen
 * én een andere certificaatuitgever lijkt meer op een overname dan elk apart).
 */
export function beoordeel(
  feit: string,
  voor: FeitWaarde,
  na: FeitWaarde,
  asset: AssetRef,
  context: { veranderd: Set<string>; feiten: Feiten; caa?: FeitWaarde | undefined },
): Signaal | null {
  const naam = asset.type === 'website' ? host(asset.value) : asset.value;
  const s = (ernst: Ernst, titel: string, uitleg: string, watNu: string): Signaal => ({ feit, ernst, titel, uitleg, watNu, voor, na });

  switch (feit) {
    case 'mail.mx': {
      const nieuw = erbij(voor, na).filter((x) => x !== 'geen');
      const oudePartijen = new Set(lijst(voor).map(partij));
      const anderePartij = nieuw.length > 0 && nieuw.every((h) => !oudePartijen.has(partij(h)));
      if (lijst(na).includes('geen')) {
        return s('crit', `${naam} ontvangt geen mail meer`, `De mailservers (MX-records) van ${naam} zijn weg. Was: ${tekst(voor)}. Mail aan jullie adressen komt nu waarschijnlijk niet meer aan.`, `Controleer of je nog mail ontvangt. ${NIET_HERKEND}`);
      }
      if (anderePartij) {
        return s('crit', `De mail van ${naam} gaat naar een andere partij`, `De mailservers zijn veranderd van ${tekst(voor)} naar ${tekst(na)}. Is dit geen bewuste overstap, dan kan iemand jullie mail omleiden en meelezen.`, `${WEL_HERKEND} ${NIET_HERKEND}`);
      }
      return s('warn', `De mailservers van ${naam} zijn aangepast`, `Was: ${tekst(voor)}. Nu: ${tekst(na)}. Het blijft dezelfde maildienst.`, WEL_HERKEND);
    }
    case 'mail.spf': {
      const n = lijst(na).join(' ');
      if (/(^|\s)\+?all(\s|$)/.test(n.replace(/[~?-]all/g, ''))) {
        return s('crit', `Iedereen mag nu mail versturen namens ${naam}`, `Het SPF-record eindigt op "+all". Daarmee mag elke server ter wereld mailen als ${naam}. Dat is vrijwel altijd een fout of misbruik.`, `Laat dit vandaag herstellen door wie je DNS beheert. ${NIET_HERKEND}`);
      }
      if (lijst(na).includes('geen')) {
        return s('warn', `${naam} zegt niet meer wie er namens jullie mag mailen`, 'Het SPF-record is verdwenen. Nep-mail uit jullie naam valt daardoor minder op.', `${WEL_HERKEND} Anders: laat het SPF-record terugzetten.`);
      }
      return s('warn', `Gewijzigd wie er namens ${naam} mag mailen`, `Het SPF-record is aangepast. Nieuw: ${tekst(na)}.`, `Hoort hier een nieuwe dienst bij (nieuwsbrief, boekhouding, webshop)? ${WEL_HERKEND} ${NIET_HERKEND}`);
    }
    case 'mail.dmarc': {
      const v = DMARC_STERKTE[String(voor)] ?? 0;
      const w = DMARC_STERKTE[String(na)] ?? 0;
      const van = DMARC_UITLEG[String(voor)] ?? String(voor);
      const naar = DMARC_UITLEG[String(na)] ?? String(na);
      if (w > v) return s('info', `De bescherming tegen nep-mail van ${naam} is sterker geworden`, `Van ${van} naar ${naar}. Goed bezig.`, 'Niets te doen.');
      if (w === v) return s('info', `Het DMARC-record van ${naam} is aangepast`, `Van ${van} naar ${naar}.`, 'Niets te doen.');
      return s(v >= 2 && w <= 1 ? 'crit' : 'warn', `De bescherming tegen nep-mail van ${naam} is zwakker geworden`, `Van ${van} naar ${naar}. Criminelen kunnen nu makkelijker mail sturen die van jullie lijkt te komen.`, `${WEL_HERKEND} ${NIET_HERKEND}`);
    }
    case 'mail.dkim': {
      if (lijst(na).length === 0) return s('warn', `De mailhandtekening (DKIM) van ${naam} is verdwenen`, `Was: ${tekst(voor)}. Zonder handtekening komt jullie mail vaker in spam en is nep-mail moeilijker te herkennen.`, `${WEL_HERKEND} Anders: laat de DKIM-sleutel terugzetten bij je maildienst.`);
      if (eraf(voor, na).length === 0) return s('info', `Nieuwe mailhandtekening (DKIM) voor ${naam}`, `Erbij: ${erbij(voor, na).join(', ')}. Dat hoort vaak bij een nieuwe dienst die namens jullie mailt.`, 'Niets te doen als je de dienst kent.');
      return s('info', `De mailhandtekeningen (DKIM) van ${naam} zijn gewisseld`, `Was: ${tekst(voor)}. Nu: ${tekst(na)}.`, 'Meestal een gewone vernieuwing. Niets te doen.');
    }
    case 'dns.dnssec':
      if (na === 'kapot') return s('crit', `De DNS-beveiliging van ${naam} is kapot`, 'DNSSEC klopt niet meer. Veel bezoekers en mailservers kunnen jullie domein nu niet vinden.', 'Laat dit vandaag herstellen door wie je DNS beheert.');
      if (na === 'aan') return s('info', `DNSSEC staat nu aan voor ${naam}`, 'Het domein is beter beschermd tegen vervalste DNS-antwoorden.', 'Niets te doen.');
      return s('warn', `DNSSEC staat niet meer aan voor ${naam}`, 'De DNS-beveiliging is uitgezet. Dat gebeurt vaak bij een verhuizing naar een andere DNS-partij.', `${WEL_HERKEND} Anders: vraag je DNS-beheerder DNSSEC weer aan te zetten.`);
    case 'dns.ns': {
      const oudePartijen = new Set(lijst(voor).map(nsPartij));
      const nieuw = erbij(voor, na);
      if (nieuw.length && nieuw.every((h) => !oudePartijen.has(nsPartij(h))) && lijst(na).every((h) => !oudePartijen.has(nsPartij(h)))) {
        return s(
          'crit',
          `De DNS van ${naam} wordt nu bij een andere partij beheerd`,
          `De nameservers zijn veranderd van ${tekst(voor)} naar ${tekst(na)}. Wie de nameservers beheert, bepaalt waar je website en mail naartoe gaan. Is dit geen bewuste verhuizing, dan kan iemand je domein hebben overgenomen.`,
          `${WEL_HERKEND} ${NIET_HERKEND}`,
        );
      }
      if (nieuw.some((h) => !oudePartijen.has(nsPartij(h)))) {
        return s('warn', `Er beheert een extra partij de DNS van ${naam}`, `Erbij: ${nieuw.join(', ')}. Was: ${tekst(voor)}. Dat hoort soms bij een verhuizing of een extra beschermlaag.`, `${WEL_HERKEND} ${NIET_HERKEND}`);
      }
      return s('info', `De nameservers van ${naam} zijn aangepast`, `Was: ${tekst(voor)}. Nu: ${tekst(na)}. Het blijft dezelfde DNS-partij.`, 'Niets te doen.');
    }
    case 'dns.caa':
      if (lijst(na).length === 0) return s('warn', `Elke partij mag weer certificaten uitgeven voor ${naam}`, `De CAA-regel is weg. Was: ${tekst(voor)}.`, `${WEL_HERKEND} Anders: laat de CAA-regel terugzetten.`);
      return s('info', `Gewijzigd wie certificaten mag uitgeven voor ${naam}`, `Was: ${tekst(voor)}. Nu: ${tekst(na)}.`, 'Niets te doen als je IT-partner dit deed.');
    case 'dns.websites': {
      const nieuw = erbij(voor, na);
      const weg = eraf(voor, na);
      if (nieuw.length) return s('warn', `Nieuwe website zichtbaar: ${nieuw.join(', ')}`, `Onder ${naam} is ${nieuw.length === 1 ? 'een website' : 'zijn websites'} bijgekomen die eerder niet bestond${nieuw.length === 1 ? '' : 'en'}. We controleren ${nieuw.length === 1 ? 'hem' : 'ze'} voortaan mee.`, 'Hoort dit bij jullie (nieuwe site, webshop, testomgeving)? Klik op "Dit klopt". Ken je het niet, vraag dan wie je domein beheert wie dit heeft aangemaakt.');
      return s('info', `Website niet meer te vinden: ${weg.join(', ')}`, 'Deze naam heeft geen adres meer. Vaak is dat een opgeruimde oude site.', 'Klopt het niet en hoort de site online te zijn? Neem contact op met je webbouwer.');
    }
    case 'web.adressen': {
      const metUitgever = context.veranderd.has('tls.uitgever');
      if (metUitgever) return s('crit', `${naam} wijst naar een andere server met een ander certificaat`, `De website draait nu op ${tekst(na)} (was ${tekst(voor)}) en heeft tegelijk een certificaat van een andere uitgever. Is dit geen geplande verhuizing, dan kan iemand de website of het domein hebben overgenomen.`, `${WEL_HERKEND} ${NIET_HERKEND}`);
      if (context.veranderd.has('web.hosting')) return null; // hosting-signaal zegt het al
      return s('info', `${naam} heeft een nieuw serveradres`, `Was: ${tekst(voor)}. Nu: ${tekst(na)}. Bij dezelfde hostingpartij; dat gebeurt geregeld bij onderhoud.`, 'Niets te doen.');
    }
    case 'web.hosting':
      return s('warn', `${naam} draait bij een andere partij`, `Was: ${tekst(voor)}. Nu: ${tekst(na)}.`, `Is de website verhuisd? ${WEL_HERKEND} ${NIET_HERKEND}`);
    case 'tls.uitgever': {
      const caa = context.caa ? lijst(context.caa) : [];
      const nietToegestaan = uitgeverNietToegestaan(String(na), caa);
      if (nietToegestaan) return s('crit', `${naam} heeft een certificaat van een uitgever die niet is toegestaan`, `Nieuwe uitgever: ${tekst(na)}. Volgens jullie CAA-regel mogen alleen ${caa.join(', ')} certificaten uitgeven.`, `Laat je IT-partner of webbouwer dit vandaag uitzoeken. ${NIET_HERKEND}`);
      if (context.veranderd.has('web.adressen')) return null; // zit al in het adressen-signaal
      return s('warn', `${naam} heeft een certificaat van een andere uitgever`, `Was: ${tekst(voor)}. Nu: ${tekst(na)}.`, `Meestal door een nieuwe hosting of beschermlaag. ${WEL_HERKEND}`);
    }
    case 'tls.certificaat':
      // Vernieuwing bij dezelfde uitgever is normaal (Let's Encrypt elke 60-90 dagen).
      if (context.veranderd.has('tls.uitgever')) return null;
      return s('info', `Het certificaat van ${naam} is vernieuwd`, 'Zelfde uitgever, nieuw certificaat. Dit is normaal onderhoud.', 'Niets te doen.');
    case 'web.https':
      if (na === 'nee') return s('warn', `${naam} stuurt bezoekers niet meer naar de beveiligde versie`, 'Wie http:// intypt, blijft op een onbeveiligde verbinding. Dit gebeurt vaak na een verhuizing of nieuwe site.', 'Vraag je webbouwer de doorverwijzing naar https terug te zetten.');
      return s('info', `${naam} stuurt bezoekers nu naar de beveiligde versie`, 'Goed bezig.', 'Niets te doen.');
    case 'web.headers': {
      const weg = eraf(voor, na);
      if (weg.length) return s('warn', `${naam} mist beveiligingsinstellingen die er eerst wel waren`, `Verdwenen: ${weg.join(', ')}. Dat gebeurt bij een nieuwe site of hosting, maar soms ook als een site is vervangen.`, `${WEL_HERKEND} Anders: vraag je webbouwer wat er veranderd is.`);
      return s('info', `${naam} heeft extra beveiligingsinstellingen`, `Erbij: ${erbij(voor, na).join(', ')}.`, 'Niets te doen.');
    }
    case 'ct.namen': {
      const nieuw = erbij(voor, na);
      if (!nieuw.length) return null; // verlopen certificaten zijn geen nieuws
      const een = nieuw.length === 1;
      const opsomming = nieuw.slice(0, 5).join(', ') + (nieuw.length > 5 ? ` en nog ${nieuw.length - 5}` : '');
      return s(
        'warn',
        een ? `Nieuw certificaat voor ${nieuw[0]}` : `Nieuwe certificaten voor ${nieuw.length} namen onder ${naam}`,
        `In de openbare certificaatlogboeken staat ${een ? 'een nieuw certificaat' : 'nieuwe certificaten'} voor ${opsomming}. ` +
          `Iemand heeft dus een beveiligde verbinding voor ${een ? 'deze naam' : 'deze namen'} aangevraagd. Dat hoort meestal bij een nieuwe website, webshop of dienst. ` +
          'Deed niemand van jullie dit, dan kan iemand anders controle hebben over (een deel van) je domein.',
        `Is dit van jullie? ${WEL_HERKEND} ${NIET_HERKEND}`,
      );
    }
    case 'ct.uitgevers': {
      const nieuw = erbij(voor, na);
      if (!nieuw.length) return null;
      const caa = context.caa ? lijst(context.caa) : [];
      const verboden = nieuw.filter((u) => uitgeverNietToegestaan(u, caa));
      if (verboden.length) {
        return s('crit', `Certificaat voor ${naam} van een uitgever die niet is toegestaan`, `In de openbare logboeken staat een certificaat van ${verboden.join(', ')}. Volgens jullie CAA-regel mogen alleen ${caa.join(', ')} certificaten uitgeven.`, `Laat je IT-partner dit vandaag uitzoeken. ${NIET_HERKEND}`);
      }
      return s('info', `Nieuwe certificaatuitgever voor ${naam}: ${nieuw.join(', ')}`, `Er is een certificaat uitgegeven door een partij die we eerder niet zagen. Was: ${tekst(voor)}. Dat gebeurt vaak bij een nieuwe dienst of hostingpartij.`, 'Niets te doen als je de dienst kent.');
    }
    case 'web.software': {
      const nieuw = erbij(voor, na);
      const weg = eraf(voor, na);
      const product = (x: string) => x.replace(/\s+[\d.]+.*$/, '');
      const oudeProducten = new Set(lijst(voor).map(product));
      const vreemd = nieuw.filter((x) => !oudeProducten.has(product(x)));
      if (vreemd.length && lijst(voor).length) return s('warn', `Andere software zichtbaar op ${naam}`, `Nieuw: ${vreemd.join(', ')}${weg.length ? `. Niet meer gezien: ${weg.join(', ')}` : ''}. Een nieuwe site is normaal; een onverwachte wissel kan betekenen dat de site is vervangen.`, `${WEL_HERKEND} Anders: vraag je webbouwer wat er veranderd is.`);
      return s('info', `Software op ${naam} is bijgewerkt`, `Nu: ${tekst(na)}${weg.length ? ` (was ${weg.join(', ')})` : ''}.`, 'Niets te doen. We kijken of de nieuwe versie bij is.');
    }
  }
  return null;
}

const ERNST_ORDE: Record<Ernst, number> = { crit: 0, warn: 1, info: 2 };
export const sorteerSignalen = <T extends { ernst: Ernst }>(xs: T[]) => [...xs].sort((a, b) => ERNST_ORDE[a.ernst] - ERNST_ORDE[b.ernst]);

/** Alle signalen voor één asset: huidige feiten tegen de eerdere waarnemingen (nieuwste eerst). */
export function signalenVoorAsset(asset: AssetRef, nu: Feiten, eerder: Feiten[], extra: { caa?: FeitWaarde | undefined } = {}): Signaal[] {
  const afwijkingen = new Map<string, FeitWaarde>();
  for (const [feit, waarde] of Object.entries(nu)) {
    // Per feit de laatste NORMAAL_VENSTER waarnemingen waarin het echt gemeten is: een check of
    // bron die even niets gaf, maakt het venster niet leeg (en "niets weten" is geen normaal).
    const venster = eerder.map((f) => f[feit]).filter((v): v is FeitWaarde => v !== undefined).slice(0, NORMAAL_VENSTER);
    const voor = VERZAMEL_FEITEN.has(feit) ? vergelijkVerzameling(venster, waarde) : vergelijk(venster, waarde);
    if (voor !== null) afwijkingen.set(feit, voor);
  }
  const veranderd = new Set(afwijkingen.keys());
  const out: Signaal[] = [];
  for (const [feit, voor] of afwijkingen) {
    const s = beoordeel(feit, voor, nu[feit]!, asset, { veranderd, feiten: nu, caa: extra.caa });
    if (s) out.push(s);
  }
  return sorteerSignalen(out);
}
