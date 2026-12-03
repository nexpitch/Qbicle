import { createHash } from 'node:crypto';
import { inflateRawSync, inflateSync } from 'node:zlib';
import type { GoogleUitkomst, M365Uitkomst } from '@qbicle/koppelingen';
import { PlatformError } from './errors.ts';

/**
 * Bewijs in de kluis van Qbicle Audit (Erik, 3-12-2026): antwoorden van de
 * verkoper controleren met
 *  1. documenten (pdf, afbeelding, Word, Excel) per onderwerp;
 *  2. een koppeling alleen-lezen met Microsoft 365 of Google Workspace van de
 *     verkoper (MFA, beheerders, vergeten accounts, doorsturen);
 *  3. bij maatwerk: een lijst van gebruikte bibliotheken (SBOM of lockbestand),
 *     zonder broncode, getoetst op bekende kwetsbaarheden en licenties.
 *
 * Regels: alleen lezen, nooit iets wijzigen. Van de koppeling bewaren we alleen
 * de uitkomst per controle, zonder namen of mailadressen. Van een lijst met
 * bibliotheken bewaren we alleen naam, versie en licentie; het bestand zelf niet.
 * Pure functies: geen database, geen netwerk (OSV-aanroep krijgt fetch mee).
 */

/**
 * Vragenlijst en Bewijs staan achter een vlag (werkregel: nieuwe functies standaard uit):
 * QBICLE_AUDIT_KLUIS=aan, of een lijst organisatie-id's (bèta), kommagescheiden.
 */
export function auditKluisAan(organizationId: string, env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.QBICLE_AUDIT_KLUIS ?? '').trim();
  if (v === 'aan') return true;
  return v.split(',').map((x) => x.trim()).filter(Boolean).includes(organizationId);
}

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
export const MAX_DOCUMENTEN_PER_DEAL = 50;
export const MAX_MANIFEST_BYTES = 3 * 1024 * 1024;
export const MAX_BIBLIOTHEKEN_PER_DEAL = 20;
export const MAX_PAKKETTEN = 5000;

// --- Documenten -------------------------------------------------------------

export interface GecontroleerdDocument {
  bestand: Buffer;
  mime: string;
  naam: string;
  sha256: string;
}

const SOORTEN: { ext: RegExp; mime: string; magic: (b: Buffer) => boolean }[] = [
  { ext: /\.pdf$/i, mime: 'application/pdf', magic: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { ext: /\.png$/i, mime: 'image/png', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: /\.jpe?g$/i, mime: 'image/jpeg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  // Office zonder macro's (docx/xlsx zijn zip-bestanden; docm/xlsm weigeren we via de extensie).
  { ext: /\.docx$/i, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', magic: (b) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) },
  { ext: /\.xlsx$/i, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', magic: (b) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) },
];

export function veiligeBestandsnaam(naam: string | null | undefined, standaard: string): string {
  const n = (naam ?? '').split(/[\\/]/).pop()!.replace(/[^\w .()-]+/g, '_').replace(/^\.+/, '').slice(0, 120);
  return n || standaard;
}

/**
 * Office-bestanden zijn zip-archieven. We weigeren archieven met macro's (vbaProject.bin),
 * ingesloten objecten of ActiveX, relaties naar buiten (TargetMode="External"), externe
 * koppelingen en webquery's in Excel (connections, externalLinks, queryTables), velden die
 * iets ophalen of starten in Word (INCLUDEPICTURE, INCLUDETEXT, LINK, IMPORT, DDE, DDEAUTO) en
 * DDE-formules in Excel. Wat we niet volledig kunnen lezen (te groot, ZIP64, onbekende
 * compressie), weigeren we. Geen virusscan: dat blijft een aparte stap.
 */
export function officeRisico(buf: Buffer): string | null {
  // Einde van de centrale map zoeken (laatste 64 kB).
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  const ongeldig = 'Het bestand is geen geldig Office-bestand.';
  if (eocd < 0) return ongeldig;
  const aantal = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);
  // Geen ZIP64 en geen gekke aantallen: dan kunnen we niet alles controleren, dus weigeren.
  if (aantal > 5000 || aantal === 0xffff || pos === 0xffffffff) return ongeldig;
  const gezien = new Set<string>();
  let uitgepakt = 0;
  const deadline = Date.now() + MAX_CONTROLE_MS;
  for (let n = 0; n < aantal; n++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) return 'Het bestand is geen geldig Office-bestand.';
    const methode = buf.readUInt16LE(pos + 10);
    const gecomprimeerd = buf.readUInt32LE(pos + 20);
    const ongecomprimeerd = buf.readUInt32LE(pos + 24);
    const naamLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const lokaal = buf.readUInt32LE(pos + 42);
    const naam = buf.subarray(pos + 46, pos + 46 + naamLen).toString('utf8').toLowerCase();
    if (gecomprimeerd === 0xffffffff || ongecomprimeerd === 0xffffffff || lokaal === 0xffffffff) return ongeldig;
    if (gezien.has(naam)) return ongeldig;
    gezien.add(naam);
    // De naam in de lokale kop moet dezelfde zijn als in de centrale map (anders leest Office iets anders dan wij).
    if (lokaal + 30 > buf.length || buf.readUInt32LE(lokaal) !== 0x04034b50) return ongeldig;
    const lokaalNaamLen = buf.readUInt16LE(lokaal + 26);
    if (buf.subarray(lokaal + 30, lokaal + 30 + lokaalNaamLen).toString('utf8').toLowerCase() !== naam) return ongeldig;
    if (/vbaproject\.bin$|vbadata\.xml$|\/embeddings\/|oleobject|\/activex\//.test(naam)) return INGESLOTEN;
    if (/^xl\/connections\.xml$|^xl\/externallinks\/|^xl\/querytables\//.test(naam)) return NAAR_BUITEN;
    // Lijst van toegestane onderdelen: al het andere (altChunk als .rtf/.mht/.html, geneste docx) weigeren we.
    if (!toegestaanOnderdeel(naam)) return INGESLOTEN;
    const inhoud = naam.endsWith('.rels') || /^(word|xl)\/.+\.xml$/.test(naam);
    if (inhoud) {
      // Te groot om te controleren = weigeren, niet overslaan.
      const max = naam.endsWith('.rels') ? 1_000_000 : 20_000_000;
      if (ongecomprimeerd >= max || gecomprimeerd >= max) return ongeldig;
      const start = lokaal + 30 + lokaalNaamLen + buf.readUInt16LE(lokaal + 28);
      if (start + gecomprimeerd > buf.length) return ongeldig;
      const data = buf.subarray(start, start + gecomprimeerd);
      let xml = '';
      try {
        if (methode !== 0 && methode !== 8) return ongeldig;
        xml = methode === 0 ? data.toString('utf8') : inflateRawSync(data, { maxOutputLength: max }).toString('utf8');
      } catch {
        return ongeldig;
      }
      uitgepakt += xml.length;
      if (uitgepakt > 40_000_000) return ongeldig;
      // Alleen UTF-8: een andere codering (UTF-16, BOM, nulbytes, encoding="...") kunnen we niet betrouwbaar lezen, dus weigeren.
      if (!alleenUtf8(xml)) return ongeldig;
      // Tekenverwijzingen (&#69;) en CDATA eerst omzetten, zoals Word en Excel het lezen.
      xml = normaliseerXml(xml);
      if (/TargetMode\s*=\s*["']External["']/i.test(xml)) return NAAR_BUITEN;
      if (naam.endsWith('.rels') && /relationships\/afchunk/i.test(xml)) return INGESLOTEN;
      if (naam.startsWith('word/') && /\b(INCLUDEPICTURE|INCLUDETEXT|LINK|IMPORT|DDE|DDEAUTO)\b/i.test(veldcodes(xml))) return NAAR_BUITEN;
      if (naam.startsWith('xl/') && heeftDdeFormule(xml)) return NAAR_BUITEN;
    }
    if (Date.now() > deadline) return TE_LANG;
    pos += 46 + naamLen + extraLen + commentLen;
  }
  return null;
}

/** Geen UTF-16 (BOM of nulbytes) en geen XML-declaratie met een andere codering dan UTF-8. */
function alleenUtf8(xml: string): boolean {
  if (xml.includes('\u0000') || xml.startsWith('\uFFFD') || xml.startsWith('\uFFFE')) return false;
  const decl = /^\uFEFF?\s*<\?xml[^>]{0,200}?encoding\s*=\s*["']([^"']{1,40})["']/.exec(xml.slice(0, 300));
  return !decl || /^utf-?8$/i.test(decl[1]!);
}

/** CDATA-randen weg en numerieke tekenverwijzingen omzetten (lineair). Ongeldige verwijzing: laten staan. */
function normaliseerXml(xml: string): string {
  return xml
    .replaceAll('<![CDATA[', '')
    .replaceAll(']]>', '')
    .replace(/&#(x[0-9a-f]{1,6}|[0-9]{1,7});/gi, (m, c: string) => {
      const n = c[0] === 'x' || c[0] === 'X' ? parseInt(c.slice(1), 16) : parseInt(c, 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    });
}

const INGESLOTEN = 'Upload Word- of Excel-bestanden zonder macro’s of ingesloten objecten (sla op als pdf als je twijfelt).';

/**
 * Onderdelen die in een gewoon Word- of Excel-bestand horen: xml en relaties, afbeeldingen,
 * ingesloten lettertypen en printerinstellingen. Mappen (naam eindigt op /) zijn leeg.
 */
function toegestaanOnderdeel(naam: string): boolean {
  if (naam.endsWith('/')) return true;
  if (/\.(xml|rels)$/.test(naam)) return true;
  if (/^(word|xl|docprops)\/(media\/)?[^/]+\.(png|jpe?g|gif|emf|wmf|bmp|tiff?)$/.test(naam)) return true;
  if (/^word\/fonts\/[^/]+\.odttf$/.test(naam)) return true;
  if (/^(word|xl)\/printersettings\/printersettings\d+\.bin$/.test(naam)) return true;
  return false;
}

/** Een controle mag niet langer duren dan dit; daarna weigeren we (fail closed). */
export const MAX_CONTROLE_MS = 2_000;
/** Langere regels in een lockbestand slaan we over (een echte regel is veel korter). */
const MAX_REGEL = 1_000;
const TE_LANG = 'Dit bestand kunnen we niet op tijd controleren. Sla het op als pdf (of maak het kleiner) en upload dat.';

/**
 * Veldcodes in Word (w:instrText en w:instr="…", met elk voorvoegsel), samengevoegd omdat Word ze over
 * meerdere stukjes tekst verdeelt. Lineair: alleen indexOf, elke positie hooguit één keer bekeken.
 */
export function veldcodes(xml: string): string {
  const delen: string[] = [];
  let i = 0;
  for (;;) {
    i = xml.indexOf('instr', i);
    if (i < 0) break;
    let j = i + 5;
    if (xml.startsWith('Text', j)) {
      // <x:instrText ...>inhoud</x:instrText>
      const gt = xml.indexOf('>', j);
      if (gt < 0) break;
      const lt = xml.indexOf('<', gt);
      if (lt < 0) break;
      if (xml[gt - 1] !== '/') delen.push(xml.slice(gt + 1, lt));
      i = lt;
      continue;
    }
    // x:instr = "inhoud"
    while (xml[j] === ' ' || xml[j] === '\t' || xml[j] === '\n' || xml[j] === '\r') j++;
    if (xml[j] !== '=') {
      i = j;
      continue;
    }
    j++;
    while (xml[j] === ' ' || xml[j] === '\t' || xml[j] === '\n' || xml[j] === '\r') j++;
    const q = xml[j];
    if (q !== '"' && q !== "'") {
      i = j;
      continue;
    }
    const eind = xml.indexOf(q, j + 1);
    if (eind < 0) break;
    delen.push(xml.slice(j + 1, eind));
    i = eind + 1;
  }
  return delen.join('') + ' ' + delen.join(' ');
}

/** DDE in een Excel-formule (cmd|' /c …'!A0): per <f>-inhoud een | en daarna een !. Lineair. */
export function heeftDdeFormule(xml: string): boolean {
  const kop = /<(?:[A-Za-z_][\w.-]{0,30}:)?f[\s>]/g;
  for (let m = kop.exec(xml); m; m = kop.exec(xml)) {
    const gt = xml.indexOf('>', m.index);
    if (gt < 0) return false;
    const lt = xml.indexOf('<', gt);
    const inhoud = xml.slice(gt + 1, lt < 0 ? xml.length : lt);
    const pijp = inhoud.indexOf('|');
    if (pijp >= 0 && inhoud.indexOf('!', pijp) > pijp) return true;
    if (lt < 0) return false;
    kop.lastIndex = lt;
  }
  return false;
}

const NAAR_BUITEN = 'Dit bestand haalt iets van internet of start iets zodra je het opent (bijvoorbeeld een sjabloon, koppeling of veld). Sla het op als pdf en upload dat.';

/**
 * Pdf: weigeren als er iets in zit dat bij openen kan draaien of iets ophaalt (JavaScript,
 * starten van programma's, ingesloten bestanden, formulieren die versturen, links naar
 * andere bestanden). Namen met #-codes (/J#61vaScript) en gecomprimeerde objectstromen
 * lezen we ook. /OpenAction zelf is normaal (bijvoorbeeld "open op pagina 1"); alleen met
 * JavaScript erachter weigeren we, en dat vangt de JavaScript-controle.
 */
export function pdfRisico(buf: Buffer): string | null {
  const ongeldig = 'Het bestand is geen geldige pdf.';
  const nietTeLezen = 'Deze pdf kunnen we niet volledig controleren. Druk hem opnieuw af als pdf en upload dat.';
  const ruw = buf.toString('latin1');
  const decodeer = (t: string) => t.replace(/#([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  const delen = [ruw];
  let uitgepakt = 0;
  let objStms = 0;
  // Lineair: elk sleutelwoord "stream" één keer, en terug naar het begin van zijn object (nooit verder
  // dan het einde van de vorige stroom). Geen regex die bij elke "<<" vooruit zoekt.
  let pos = 0;
  let vorigeEind = 0;
  const deadline = Date.now() + MAX_CONTROLE_MS;
  for (;;) {
    const i = ruw.indexOf('stream', pos);
    if (i < 0) break;
    if (ruw.startsWith('end', i - 3)) {
      pos = i + 6;
      continue;
    }
    let data = i + 6;
    if (ruw[data] === '\r') data++;
    if (ruw[data] !== '\n') {
      pos = i + 6;
      continue;
    }
    data++;
    // Alleen terugzoeken binnen het stuk sinds de vorige stroom: opgeteld lineair.
    const o = ruw.slice(vorigeEind, i).lastIndexOf('obj');
    const objBegin = o < 0 ? vorigeEind : vorigeEind + o;
    if (Date.now() > deadline) return TE_LANG;
    const dict = decodeer(ruw.slice(objBegin, i));
    const eind = ruw.indexOf('endstream', data);
    if (eind < 0) return ongeldig;
    pos = vorigeEind = eind + 9;
    // Een objectstroom herkennen we aan /ObjStm of aan /First (lezers kijken alleen naar /N en /First;
    // /N alleen komt ook in kleurprofielen voor).
    const metNaam = /\/ObjStm\b/.test(dict);
    if (!metNaam && !/\/First\b/.test(dict)) continue;
    if (metNaam) objStms++;
    // Alleen een objectstroom met precies een directe /FlateDecode en zonder parameters kunnen we lezen.
    // Een ander filter, een filterlijst, een verwijzing (9 0 R) of een predictor: weigeren.
    if (/\/DecodeParms\b|\/DP\b/.test(dict)) return nietTeLezen;
    const filters = dict.match(/\/Filter\b/g)?.length ?? 0;
    if (filters > 1 || (filters === 1 && !/\/Filter\s*\/FlateDecode\b/.test(dict))) return nietTeLezen;
    if (!/\/Filter\b/.test(dict)) continue; // ongecomprimeerd: staat al in de ruwe tekst
    try {
      const s = inflateSync(buf.subarray(data, eind), { maxOutputLength: 10_000_000 }).toString('latin1');
      uitgepakt += s.length;
      if (uitgepakt > 40_000_000) return ongeldig;
      delen.push(s);
    } catch {
      return ongeldig;
    }
  }
  const tekst = decodeer(delen.join('\n'));
  // Elke objectstroom die in het bestand genoemd wordt, moeten we ook echt gelezen hebben.
  const genoemd = (decodeer(ruw).match(/\/ObjStm\b/g) ?? []).length;
  if (genoemd !== objStms) return nietTeLezen;
  if (/\/(JavaScript|JS|Launch|EmbeddedFiles?|RichMedia|SubmitForm|ImportData|GoToR|GoToE|XFA)\b/.test(tekst)) {
    return 'Deze pdf bevat iets dat bij openen kan draaien of iets ophaalt (bijvoorbeeld JavaScript of een ingesloten bestand). Druk hem opnieuw af als pdf en upload dat.';
  }
  return null;
}

/** Controleert soort (op inhoud én extensie) en grootte. Gooit een fout in gewone taal. */
export function controleerDocument(base64: unknown, bestandsnaam: unknown): GecontroleerdDocument {
  if (typeof base64 !== 'string' || !/^[A-Za-z0-9+/=\s]+$/.test(base64)) throw new PlatformError('ongeldige_invoer', 'Kies een bestand.');
  const buf = Buffer.from(base64, 'base64');
  if (buf.length === 0) throw new PlatformError('ongeldige_invoer', 'Het bestand is leeg.');
  if (buf.length > MAX_DOCUMENT_BYTES) throw new PlatformError('ongeldige_invoer', 'Het bestand is groter dan 5 MB.');
  const naam = veiligeBestandsnaam(typeof bestandsnaam === 'string' ? bestandsnaam : null, 'document');
  const soort = SOORTEN.find((s) => s.ext.test(naam));
  if (!soort || !soort.magic(buf)) throw new PlatformError('ongeldige_invoer', 'Upload een pdf, afbeelding (png of jpg), Word- of Excel-bestand zonder macro’s.');
  const risico = soort.ext.source.includes('x$') ? officeRisico(buf) : soort.mime === 'application/pdf' ? pdfRisico(buf) : null;
  if (risico) throw new PlatformError('ongeldige_invoer', risico);
  return { bestand: buf, mime: soort.mime, naam, sha256: createHash('sha256').update(buf).digest('hex') };
}

// --- Koppeling: één taal voor Microsoft 365 en Google -----------------------

export type KluisControleCode = 'mfa' | 'beheerders' | 'vergeten' | 'doorsturen' | 'oud.inloggen';
export type KluisStand = 'in_orde' | 'aandacht' | 'niet_gecontroleerd';

export const KLUIS_CONTROLE_TITEL: Record<KluisControleCode, string> = {
  mfa: 'MFA voor iedereen',
  beheerders: 'Beheerders: aantal en MFA',
  vergeten: 'Gasten, oud-medewerkers en vergeten accounts',
  doorsturen: 'Mail automatisch doorsturen naar buiten',
  'oud.inloggen': 'Oude inlogmethoden zonder MFA',
};

export interface KluisControle {
  code: KluisControleCode;
  titel: string;
  stand: KluisStand;
  zin: string;
}

/** Mailadressen en accountnamen eruit: de koper krijgt aantallen, geen personen. */
export function zonderPersonen(t: string): string {
  return t.replace(/[^\s,;:()]+@[^\s,;:()]+/g, 'een account').replace(/\s+/g, ' ').trim().slice(0, 400);
}

const M365_CODE: Record<string, KluisControleCode> = {
  'mfa.iedereen': 'mfa',
  beheerders: 'beheerders',
  'gasten.vergeten': 'vergeten',
  doorsturen: 'doorsturen',
  'oud.inloggen': 'oud.inloggen',
};

export function kluisControlesM365(u: Pick<M365Uitkomst, 'controles'>): KluisControle[] {
  return u.controles
    .filter((c) => M365_CODE[c.code])
    .map((c) => {
      const code = M365_CODE[c.code]!;
      return { code, titel: KLUIS_CONTROLE_TITEL[code], stand: c.stand, zin: zonderPersonen(c.stand === 'niet_gecontroleerd' && c.reden ? `${c.zin} ${c.reden}` : c.zin) };
    });
}

export function kluisControlesGoogle(u: Pick<GoogleUitkomst, 'bevindingen' | 'dekking'>): KluisControle[] {
  const accountsGelezen = u.dekking.some((d) => d.onderdeel === 'accounts' && d.status === 'gecontroleerd');
  const gmailGelezen = u.dekking.some((d) => /gmail|doorsturen/i.test(d.onderdeel) && d.status === 'gecontroleerd');
  const heeft = (code: string) => u.bevindingen.find((b) => b.code === code);
  const regel = (code: KluisControleCode, stand: KluisStand, zin: string): KluisControle => ({ code, titel: KLUIS_CONTROLE_TITEL[code], stand, zin: zonderPersonen(zin) });
  const uit: KluisControle[] = [];
  const nietGelezen = 'We konden de accounts niet lezen.';
  const mfaFout = heeft('gw.2sv.accounts') ?? heeft('gw.2sv.beheerders');
  uit.push(!accountsGelezen ? regel('mfa', 'niet_gecontroleerd', nietGelezen) : mfaFout ? regel('mfa', 'aandacht', mfaFout.titel) : heeft('gw.2sv.ok') ? regel('mfa', 'in_orde', heeft('gw.2sv.ok')!.titel) : regel('mfa', 'niet_gecontroleerd', 'Google gaf geen uitkomst over tweestapsverificatie.'));
  const beh = heeft('gw.2sv.beheerders') ?? heeft('gw.beheerders.een');
  uit.push(!accountsGelezen ? regel('beheerders', 'niet_gecontroleerd', nietGelezen) : beh ? regel('beheerders', 'aandacht', beh.titel) : regel('beheerders', 'in_orde', 'Meer dan één beheerder, allemaal met tweestapsverificatie.'));
  const slapend = heeft('gw.accounts.slapend');
  uit.push(!accountsGelezen ? regel('vergeten', 'niet_gecontroleerd', nietGelezen) : slapend ? regel('vergeten', 'aandacht', slapend.titel) : regel('vergeten', 'in_orde', 'Geen accounts die lang niet zijn gebruikt.'));
  const door = heeft('gw.gmail.doorsturen');
  uit.push(door ? regel('doorsturen', 'aandacht', door.titel) : gmailGelezen ? regel('doorsturen', 'in_orde', 'Automatisch doorsturen naar buiten is niet toegestaan.') : regel('doorsturen', 'niet_gecontroleerd', 'De Gmail-instellingen voor doorsturen konden we niet lezen.'));
  return uit;
}

// --- Claims van de verkoper naast de koppeling ------------------------------

/** Welke vraag (dealvragenlijst.ts) door welke controle wordt getoetst, en welk antwoord "goed" claimt. */
export const CLAIM_TOETS: { vraag: string; controle: KluisControleCode; claimtGoed: string[]; domein: 'toegang' }[] = [
  { vraag: 'toegang-mfa', controle: 'mfa', claimtGoed: ['iedereen-mail', 'iedereen-alles'], domein: 'toegang' },
  { vraag: 'toegang-beheerders', controle: 'beheerders', claimtGoed: ['paar-persoonlijk', 'apart-account'], domein: 'toegang' },
  { vraag: 'toegang-vertrek', controle: 'vergeten', claimtGoed: ['checklist', 'checklist-controle'], domein: 'toegang' },
];

export interface ClaimToets {
  vraag: string;
  controle: KluisControleCode;
  uitkomst: 'bevestigd' | 'tegengesproken' | 'niet te toetsen';
  /** true = de verkoper zei dat het op orde is. Alleen dan is "tegengesproken" een rode vlag. */
  claimtGoed: boolean;
  tekst: string;
}

export function toetsClaims(antwoorden: Record<string, string>, controles: KluisControle[]): ClaimToets[] {
  const uit: ClaimToets[] = [];
  for (const t of CLAIM_TOETS) {
    const c = controles.find((x) => x.code === t.controle);
    const antwoord = antwoorden[t.vraag];
    if (!c || !antwoord || antwoord === 'weet-niet') continue;
    const claimtGoed = t.claimtGoed.includes(antwoord);
    if (c.stand === 'niet_gecontroleerd') {
      uit.push({ vraag: t.vraag, controle: t.controle, claimtGoed, uitkomst: 'niet te toetsen', tekst: `${c.titel}: de koppeling kon dit niet lezen.` });
    } else if (claimtGoed && c.stand === 'aandacht') {
      uit.push({ vraag: t.vraag, controle: t.controle, claimtGoed, uitkomst: 'tegengesproken', tekst: `${c.titel}: de verkoper zegt dat dit op orde is, de koppeling ziet: ${c.zin}` });
    } else if (claimtGoed && c.stand === 'in_orde') {
      uit.push({ vraag: t.vraag, controle: t.controle, claimtGoed, uitkomst: 'bevestigd', tekst: `${c.titel}: bevestigd door de koppeling.` });
    } else if (!claimtGoed) {
      uit.push({ vraag: t.vraag, controle: t.controle, claimtGoed, uitkomst: c.stand === 'aandacht' ? 'bevestigd' : 'tegengesproken', tekst: c.stand === 'aandacht' ? `${c.titel}: de verkoper gaf dit eerlijk aan; de koppeling ziet hetzelfde.` : `${c.titel}: beter dan de verkoper zei; de koppeling ziet dat het op orde is.` });
    }
  }
  return uit;
}

// --- Bibliotheken (SBOM of lockbestand, zonder broncode) ---------------------

export type Ecosysteem = 'npm' | 'Packagist' | 'PyPI' | 'Go' | 'RubyGems' | 'Maven' | 'NuGet';

export interface Pakket {
  ecosysteem: Ecosysteem;
  naam: string;
  versie: string | null;
  licentie: string | null;
}

export interface Manifest {
  soort: string;
  pakketten: Pakket[];
}

const PURL_ECO: Record<string, Ecosysteem> = { npm: 'npm', composer: 'Packagist', pypi: 'PyPI', golang: 'Go', gem: 'RubyGems', maven: 'Maven', nuget: 'NuGet' };

function uitPurl(purl: unknown): { ecosysteem: Ecosysteem; naam: string; versie: string | null } | null {
  if (typeof purl !== 'string' || purl.length > 500) return null;
  const m = purl.match(/^pkg:([a-z]+)\/(.+?)(?:@([^?#]+))?(?:[?#].*)?$/);
  if (!m || !PURL_ECO[m[1]!]) return null;
  // Een kapotte %-code: dit pakket overslaan, geen serverfout.
  const decode = (x: string) => {
    try {
      return decodeURIComponent(x);
    } catch {
      return null;
    }
  };
  const naam = decode(m[2]!)?.replace(/^%40/, '@');
  const versie = m[3] ? decode(m[3]) : null;
  if (!naam || (m[3] && versie === null)) return null;
  const eco = PURL_ECO[m[1]!]!;
  return { ecosysteem: eco, naam: eco === 'Maven' ? naam.replace('/', ':') : naam, versie };
}

const licentieVan = (x: unknown): string | null => {
  if (typeof x === 'string') return x.slice(0, 80);
  if (Array.isArray(x)) {
    const l = x
      .map((y) => (typeof y === 'string' ? y : y?.license?.id ?? y?.license?.name ?? y?.expression ?? null))
      .filter((y): y is string => typeof y === 'string');
    return l.length ? l.join(' OR ').slice(0, 80) : null;
  }
  return null;
};

const schoneVersie = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim().replace(/^[v=]/, '').slice(0, 60) : null);

/**
 * Leest een SBOM (CycloneDX of SPDX, JSON) of een lockbestand. Bewust geen
 * bestanden met broncode: alleen lijsten van wat er gebruikt wordt.
 */
export function leesManifest(naam: string, tekst: string): Manifest {
  const n = naam.toLowerCase();
  const pakketten: Pakket[] = [];
  const zet = (p: Pakket) => {
    if (pakketten.length < MAX_PAKKETTEN && p.naam && p.naam.length <= 200) pakketten.push(p);
  };
  // Per regel lezen, met een grens op de regellengte en op de tijd: nooit een reguliere expressie over het hele bestand.
  const regels = function* () {
    const deadline = Date.now() + MAX_CONTROLE_MS;
    let i = 0;
    for (const regel of tekst.split('\n')) {
      if ((++i & 1023) === 0 && Date.now() > deadline) throw new PlatformError('ongeldige_invoer', `${naam} kunnen we niet op tijd lezen. Upload een SBOM (CycloneDX of SPDX).`);
      if (regel.length <= MAX_REGEL) yield regel.endsWith('\r') ? regel.slice(0, -1) : regel;
    }
  };
  const json = () => {
    try {
      return JSON.parse(tekst) as any;
    } catch {
      throw new PlatformError('ongeldige_invoer', `${naam} is geen geldig JSON-bestand.`);
    }
  };
  let soort: string;
  if (n.endsWith('.json') && /"bomFormat"\s*:\s*"CycloneDX"/.test(tekst)) {
    soort = 'CycloneDX SBOM';
    for (const c of json().components ?? []) {
      const p = uitPurl(c?.purl);
      if (p) zet({ ...p, versie: p.versie ?? schoneVersie(c?.version), licentie: licentieVan(c?.licenses) });
    }
  } else if (n.endsWith('.json') && /"spdxVersion"/.test(tekst)) {
    soort = 'SPDX SBOM';
    for (const pk of json().packages ?? []) {
      const ref = (pk?.externalRefs ?? []).find((r: any) => r?.referenceType === 'purl');
      const p = uitPurl(ref?.referenceLocator);
      const lic = [pk?.licenseConcluded, pk?.licenseDeclared].find((x) => typeof x === 'string' && x !== 'NOASSERTION' && x !== 'NONE');
      if (p) zet({ ...p, versie: p.versie ?? schoneVersie(pk?.versionInfo), licentie: lic ?? null });
    }
  } else if (n.endsWith('package-lock.json')) {
    soort = 'npm (package-lock.json)';
    const j = json();
    for (const [pad, info] of Object.entries<any>(j.packages ?? {})) {
      if (!pad) continue;
      const naamPk = pad.split('node_modules/').pop()!;
      zet({ ecosysteem: 'npm', naam: naamPk, versie: schoneVersie(info?.version), licentie: licentieVan(info?.license) });
    }
    if (!j.packages) for (const [naamPk, info] of Object.entries<any>(j.dependencies ?? {})) zet({ ecosysteem: 'npm', naam: naamPk, versie: schoneVersie(info?.version), licentie: null });
  } else if (n.endsWith('package.json')) {
    soort = 'npm (package.json, zonder vaste versies)';
    const j = json();
    for (const [naamPk, v] of Object.entries<any>({ ...(j.dependencies ?? {}), ...(j.devDependencies ?? {}) })) zet({ ecosysteem: 'npm', naam: naamPk, versie: schoneVersie(String(v).replace(/^[\^~>=<\s]+/, '')), licentie: null });
  } else if (n.endsWith('composer.lock')) {
    soort = 'PHP (composer.lock)';
    const j = json();
    for (const pk of [...(j.packages ?? []), ...(j['packages-dev'] ?? [])]) zet({ ecosysteem: 'Packagist', naam: String(pk?.name ?? ''), versie: schoneVersie(pk?.version), licentie: licentieVan(pk?.license) });
  } else if (n.endsWith('requirements.txt')) {
    soort = 'Python (requirements.txt)';
    for (const regel of regels()) {
      const m = regel.trim().match(/^([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?\s*(?:==\s*([^\s;#]+))?/);
      if (m && !regel.trim().startsWith('#') && !regel.trim().startsWith('-')) zet({ ecosysteem: 'PyPI', naam: m[1]!, versie: schoneVersie(m[2]), licentie: null });
    }
  } else if (n.endsWith('go.mod')) {
    soort = 'Go (go.mod)';
    for (const regel of regels()) {
      const m = regel.match(/^[ \t]*(?:require[ \t]+)?([a-z0-9.-]+\.[a-z]{2,}\/\S+)[ \t]+(v\S+)/i);
      if (m) zet({ ecosysteem: 'Go', naam: m[1]!, versie: schoneVersie(m[2]), licentie: null });
    }
  } else if (n.endsWith('gemfile.lock')) {
    soort = 'Ruby (Gemfile.lock)';
    for (const regel of regels()) {
      const m = regel.match(/^ {4}([A-Za-z0-9_.-]+) \(([^)]+)\)$/);
      if (m) zet({ ecosysteem: 'RubyGems', naam: m[1]!, versie: schoneVersie(m[2]), licentie: null });
    }
  } else {
    throw new PlatformError(
      'ongeldige_invoer',
      'Upload een SBOM (CycloneDX of SPDX, JSON) of een lockbestand: package-lock.json, package.json, composer.lock, requirements.txt, go.mod of Gemfile.lock. Geen broncode.',
    );
  }
  if (pakketten.length === 0) throw new PlatformError('ongeldige_invoer', `In ${naam} vonden we geen bibliotheken.`);
  // Dubbele (zelfde naam en versie) eruit.
  const uniek = new Map(pakketten.map((p) => [`${p.ecosysteem}|${p.naam}|${p.versie ?? ''}`, p]));
  return { soort, pakketten: [...uniek.values()] };
}

/** Licenties die bij een overname vragen oproepen (verplichting om eigen code te delen). */
export function licentieRisico(licentie: string | null): 'sterk-copyleft' | 'copyleft' | 'onbekend' | 'ruim' {
  if (!licentie) return 'onbekend';
  if (/AGPL|SSPL|EUPL|OSL/i.test(licentie)) return 'sterk-copyleft';
  if (/\bGPL|LGPL|MPL|EPL|CDDL/i.test(licentie)) return 'copyleft';
  return 'ruim';
}

export interface Kwetsbaarheid {
  pakket: string;
  versie: string | null;
  ids: string[];
}

export interface BibliotheekOordeel {
  aantal: number;
  metVersie: number;
  kwetsbaar: Kwetsbaarheid[];
  /** Alleen true als élk pakket is getoetst; een deel getoetst is niet "gecontroleerd". */
  kwetsbaarGecontroleerd: boolean;
  /** Aantal pakketten dat naar de kwetsbaarhedendatabase ging (0 als niet gecontroleerd). */
  getoetst: number;
  sterkCopyleft: string[];
  copyleft: string[];
  licentieOnbekend: number;
  zin: string;
}

export function beoordeelBibliotheken(pakketten: Pakket[], kwetsbaar: Kwetsbaarheid[] | null, getoetstAantal?: number | null): BibliotheekOordeel {
  const metVersie = pakketten.filter((p) => p.versie).length;
  const getoetst = kwetsbaar === null ? 0 : Math.min(pakketten.length, getoetstAantal ?? Math.min(metVersie, MAX_OSV_PAKKETTEN));
  const volledig = kwetsbaar !== null && getoetst >= pakketten.length;
  const sterk = pakketten.filter((p) => licentieRisico(p.licentie) === 'sterk-copyleft').map((p) => `${p.naam} (${p.licentie})`);
  const copy = pakketten.filter((p) => licentieRisico(p.licentie) === 'copyleft').map((p) => `${p.naam} (${p.licentie})`);
  const onbekend = pakketten.filter((p) => !p.licentie).length;
  const delen: string[] = [`${pakketten.length} bibliotheken`];
  if (kwetsbaar === null) delen.push('bekende kwetsbaarheden niet gecontroleerd');
  else if (!volledig) {
    delen.push(`${getoetst} van ${pakketten.length} getoetst op bekende kwetsbaarheden: ${kwetsbaar.length ? `${kwetsbaar.length} met een bekende kwetsbaarheid` : 'daarin geen bekende kwetsbaarheden'}; ${pakketten.length - getoetst} niet getoetst (geen versie, eigen pakket of boven de grens)`);
  } else delen.push(kwetsbaar.length ? `${kwetsbaar.length} met een bekende kwetsbaarheid` : 'geen bekende kwetsbaarheden');
  if (sterk.length) delen.push(`${sterk.length} met een licentie die kan verplichten eigen code te delen (AGPL of vergelijkbaar)`);
  if (onbekend === pakketten.length) delen.push('licenties niet in het bestand');
  return {
    aantal: pakketten.length,
    metVersie,
    kwetsbaar: kwetsbaar ?? [],
    kwetsbaarGecontroleerd: volledig,
    getoetst,
    sterkCopyleft: sterk.slice(0, 20),
    copyleft: copy.slice(0, 20),
    licentieOnbekend: onbekend,
    zin: delen.join(', ') + '.',
  };
}

/**
 * Vraagt bekende kwetsbaarheden op bij de openbare OSV-database (osv.dev, Google).
 * We sturen alleen pakketnaam en versie, nooit de naam van de deal of het bedrijf.
 * null = niet kunnen controleren.
 */
/**
 * Woorden die verraden om welk bedrijf het gaat (eerste deel van de domeinen, woorden uit
 * de bedrijfsnaam). Pakketten met zo'n woord in de naam zijn vaak eigen, interne pakketten
 * (bijv. @doelbedrijf/core): die sturen we niet naar OSV, zodat de deal binnen de NDA blijft.
 */
export function interneWoorden(domeinen: string[], doelNaam: string | null): string[] {
  const algemeen = new Set(['holding', 'groep', 'group', 'beheer', 'nederland', 'services', 'diensten', 'software', 'online', 'digital']);
  const woorden = [...domeinen.map((d) => d.toLowerCase().split('.')[0] ?? ''), ...(doelNaam ?? '').toLowerCase().split(/[^a-z0-9]+/)];
  return [...new Set(woorden.filter((w) => w.length >= 4 && !algemeen.has(w)))];
}

/** Hooguit zoveel pakketten per lijst naar OSV. */
export const MAX_OSV_PAKKETTEN = 1000;

/** Welke pakketten we naar OSV sturen: met versie, geen eigen (interne) naam, tot de grens. */
export function teToetsen(pakketten: Pakket[], intern: string[] = []): Pakket[] {
  return pakketten.filter((p) => p.versie && !intern.some((w) => p.naam.toLowerCase().includes(w))).slice(0, MAX_OSV_PAKKETTEN);
}

export async function zoekKwetsbaarheden(pakketten: Pakket[], opts: { fetch?: typeof fetch; timeoutMs?: number; intern?: string[] } = {}): Promise<Kwetsbaarheid[] | null> {
  const metVersie = teToetsen(pakketten, opts.intern ?? []);
  if (metVersie.length === 0) return null;
  const f = opts.fetch ?? fetch;
  try {
    const res = await f('https://api.osv.dev/v1/querybatch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ queries: metVersie.map((p) => ({ package: { ecosystem: p.ecosysteem, name: p.naam }, version: p.versie })) }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { results?: { vulns?: { id: string }[] }[] };
    if (!Array.isArray(j.results) || j.results.length !== metVersie.length) return null;
    const uit: Kwetsbaarheid[] = [];
    j.results.forEach((r, i) => {
      const ids = (r.vulns ?? []).map((v) => v.id).filter((x) => typeof x === 'string');
      if (ids.length) uit.push({ pakket: metVersie[i]!.naam, versie: metVersie[i]!.versie, ids: ids.slice(0, 10) });
    });
    return uit;
  } catch {
    return null;
  }
}
