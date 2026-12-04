import { deflateRawSync, deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { beoordeelM365, beoordeelWorkspace, M365_TEST_NU, TEST_NU, testRuwM365, testRuwWorkspace } from '@qbicle/koppelingen';
import {
  auditKluisAan,
  interneWoorden,
  officeRisico,
  pdfRisico,
  beoordeelBibliotheken,
  controleerDocument,
  kluisControlesGoogle,
  kluisControlesM365,
  leesManifest,
  licentieRisico,
  toetsClaims,
  zonderPersonen,
  zoekKwetsbaarheden,
  type KluisControle,
} from '../src/dealbewijs.ts';
import { bouwDealRapport } from '../src/dealrapport.ts';
import { bewezenDealDomeinen, delegatieNaAanmaken, tenantVanDomein, toestemmingNaAanmaken, kluisDomeinRecord, kluisKoppelModus, kluisM365State, kluisM365StateOk } from '../src/dealkluis.ts';
import { beoordeelVolwassenheid, beoordeelVragenlijst, leesVragenlijst } from '../src/dealvragenlijst.ts';

const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');

/** Minimaal zip-bestand (zoals een .docx), met optioneel gecomprimeerde onderdelen. */
function zip(onderdelen: { naam: string; inhoud: string; deflate?: boolean }[]): Buffer {
  const lokaal: Buffer[] = [];
  const centraal: Buffer[] = [];
  let pos = 0;
  for (const o of onderdelen) {
    const ruw = Buffer.from(o.inhoud);
    const data = o.deflate ? deflateRawSync(ruw) : ruw;
    const naam = Buffer.from(o.naam);
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0);
    l.writeUInt16LE(o.deflate ? 8 : 0, 8);
    l.writeUInt32LE(data.length, 18);
    l.writeUInt32LE(ruw.length, 22);
    l.writeUInt16LE(naam.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(o.deflate ? 8 : 0, 10);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(ruw.length, 24);
    c.writeUInt16LE(naam.length, 28);
    c.writeUInt32LE(pos, 42);
    lokaal.push(l, naam, data);
    centraal.push(c, naam);
    pos += 30 + naam.length + data.length;
  }
  const cd = Buffer.concat(centraal);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0);
  e.writeUInt16LE(onderdelen.length, 8);
  e.writeUInt16LE(onderdelen.length, 10);
  e.writeUInt32LE(cd.length, 12);
  e.writeUInt32LE(pos, 16);
  return Buffer.concat([...lokaal, cd, e]);
}
const DOCX_RELS = '<Relationships><Relationship Id="rId1" Target="styles.xml"/></Relationships>';
const DEAL = '11111111-2222-4333-8444-555555555555';
const USER = '99999999-2222-4333-8444-555555555555';

describe('bewijs: documenten', () => {
  it('accepteert pdf, png en Office zonder macro’s; controleert inhoud én naam', () => {
    const d = controleerDocument(b64('%PDF-1.7\n...'), '../../etc/Polis 2026.pdf');
    expect(d.mime).toBe('application/pdf');
    expect(d.naam).toBe('Polis 2026.pdf');
    expect(d.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(controleerDocument(b64(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), 'scherm.png').mime).toBe('image/png');
    const docx = zip([{ naam: '[Content_Types].xml', inhoud: '<Types/>' }, { naam: 'word/_rels/document.xml.rels', inhoud: DOCX_RELS, deflate: true }, { naam: 'word/document.xml', inhoud: '<w:document/>' }]);
    expect(controleerDocument(b64(docx), 'beleid.docx').mime).toContain('wordprocessingml');
  });

  it('weigert Word en Excel met macro’s, ingesloten objecten of externe links', () => {
    expect(officeRisico(zip([{ naam: 'word/document.xml', inhoud: '<w:document/>' }]))).toBeNull();
    expect(officeRisico(zip([{ naam: 'word/vbaProject.bin', inhoud: 'x' }]))).toMatch(/macro/);
    expect(officeRisico(zip([{ naam: 'xl/embeddings/oleObject1.bin', inhoud: 'x' }]))).toMatch(/ingesloten/);
    const extern = '<Relationships><Relationship Id="rId1" Type="attachedTemplate" Target="https://x.example/s.dotm" TargetMode="External"/></Relationships>';
    expect(officeRisico(zip([{ naam: 'word/_rels/settings.xml.rels', inhoud: extern, deflate: true }]))).toMatch(/internet/);
    expect(officeRisico(zip([{ naam: 'word/_rels/settings.xml.rels', inhoud: extern }]))).toMatch(/internet/);
    expect(officeRisico(Buffer.from('PK\x03\x04 kapot'))).toMatch(/geen geldig/);
    // Te groot om te controleren = weigeren (een .rels van 1 MB comprimeert tot een paar kB).
    expect(officeRisico(zip([{ naam: 'word/_rels/settings.xml.rels', inhoud: extern + ' '.repeat(1_100_000), deflate: true }]))).toMatch(/geen geldig/);
    // Dubbele namen, of een andere naam in de lokale kop dan in de centrale map: weigeren.
    expect(officeRisico(zip([{ naam: 'word/document.xml', inhoud: 'a' }, { naam: 'word/document.xml', inhoud: 'b' }]))).toMatch(/geen geldig/);
    const verwisseld = zip([{ naam: 'word/_rels/settings.xml.rels', inhoud: extern }]);
    verwisseld.write('x', 30, 'latin1');
    expect(officeRisico(verwisseld)).toMatch(/geen geldig/);
    expect(() => controleerDocument(b64(zip([{ naam: 'xl/vbaProject.bin', inhoud: 'x' }])), 'cijfers.xlsx')).toThrow(/macro/);
  });

  it('weigert velden, DDE en koppelingen naar buiten in Word en Excel', () => {
    const veld = (instr: string) => zip([{ naam: 'word/document.xml', inhoud: `<w:document><w:r><w:instrText>${instr}</w:instrText></w:r></w:document>`, deflate: true }]);
    expect(officeRisico(veld(' HYPERLINK "https://qbicle.nl" '))).toBeNull();
    expect(officeRisico(veld(' INCLUDEPICTURE "http://x.example/p.png" '))).toMatch(/internet/);
    // Verdeeld over twee stukjes tekst: toch gevonden.
    expect(officeRisico(zip([{ naam: 'word/document.xml', inhoud: '<w:instrText> DDE</w:instrText><w:instrText>AUTO c:\\x </w:instrText>' }]))).toMatch(/internet/);
    expect(officeRisico(zip([{ naam: 'word/document.xml', inhoud: '<w:fldSimple w:instr=" INCLUDETEXT &quot;\\\\srv\\a.docx&quot; "/>' }]))).toMatch(/internet/);
    expect(officeRisico(zip([{ naam: 'xl/worksheets/sheet1.xml', inhoud: '<c><f>SUM(A1:A2)</f></c>' }]))).toBeNull();
    expect(officeRisico(zip([{ naam: 'xl/worksheets/sheet1.xml', inhoud: "<c><f>cmd|' /c calc'!A0</f></c>" }]))).toMatch(/internet/);
    expect(officeRisico(zip([{ naam: 'xl/connections.xml', inhoud: '<connections/>' }]))).toMatch(/internet/);
    expect(officeRisico(zip([{ naam: 'xl/externalLinks/externalLink1.xml', inhoud: '<x/>' }]))).toMatch(/internet/);
    // Ander voorvoegsel voor dezelfde namespace, en onderdelen buiten word/document.xml.
    expect(officeRisico(zip([{ naam: 'word/document.xml', inhoud: '<x:instrText> INCLUDEPICTURE "http://x.example/p" </x:instrText>' }]))).toMatch(/internet/);
    expect(officeRisico(zip([{ naam: 'word/glossary/document.xml', inhoud: '<w:instrText> DDEAUTO x </w:instrText>' }]))).toMatch(/internet/);
    expect(officeRisico(zip([{ naam: 'word/document.xml', inhoud: "<w:fldSimple x:instr='INCLUDETEXT a'/>" }]))).toMatch(/internet/);
    expect(officeRisico(zip([{ naam: 'xl/worksheets/sheet1.xml', inhoud: "<x:c><x:f>cmd|' /c calc'!A0</x:f></x:c>" }]))).toMatch(/internet/);
  });

  it('weigert pdf met JavaScript, starten of ingesloten bestanden, ook verstopt', () => {
    expect(pdfRisico(Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog /OpenAction [3 0 R /Fit] >> endobj'))).toBeNull();
    expect(pdfRisico(Buffer.from('%PDF-1.7\n1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >> endobj'))).toMatch(/JavaScript/);
    expect(pdfRisico(Buffer.from('%PDF-1.7\n1 0 obj << /S /J#61vaScript >> endobj'))).toMatch(/JavaScript/);
    expect(pdfRisico(Buffer.from('%PDF-1.7\n<< /S /Launch /F (cmd.exe) >>'))).toMatch(/draaien/);
    const stroom = deflateSync(Buffer.from('<< /Names << /EmbeddedFiles 5 0 R >> >>'));
    const objStm = Buffer.concat([Buffer.from(`%PDF-1.7\n4 0 obj << /Type /ObjStm /Filter /FlateDecode /Length ${stroom.length} >> stream\n`), stroom, Buffer.from('\nendstream endobj')]);
    expect(pdfRisico(objStm)).toMatch(/ingesloten/);
    // Objectstromen die we niet kunnen lezen: weigeren in plaats van overslaan.
    const stm = (dict: string) => Buffer.from(`%PDF-1.7\n4 0 obj << /Type /ObjStm ${dict} /Length 4 >> stream\nabcd\nendstream endobj`);
    expect(pdfRisico(stm('/Filter /ASCIIHexDecode'))).toMatch(/niet volledig/);
    expect(pdfRisico(stm('/Filter /LZWDecode'))).toMatch(/niet volledig/);
    expect(pdfRisico(stm('/Filter [/FlateDecode /ASCII85Decode]'))).toMatch(/niet volledig/);
    expect(pdfRisico(stm('/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 5 >>'))).toMatch(/niet volledig/);
    expect(pdfRisico(Buffer.from('%PDF-1.7\n4 0 obj << /Type /Obj#53tm /Filter /RunLengthDecode /Length 4 >> stream\nabcd\nendstream endobj'))).toMatch(/niet volledig/);
    // Een opgevulde kop (lang woordenboek) verstopt de objectstroom niet.
    const js = deflateSync(Buffer.from('<< /OpenAction << /S /JavaScript /JS (x) >> >>'));
    const opgevuld = Buffer.concat([Buffer.from(`%PDF-1.7\n4 0 obj << /Type /ObjStm /Pad (${'A'.repeat(5000)}) /Filter /FlateDecode /Length ${js.length} >> stream\n`), js, Buffer.from('\nendstream endobj')]);
    expect(pdfRisico(opgevuld)).toMatch(/JavaScript/);
    // Filter via een verwijzing, of een objectstroom zonder /Type (alleen /N en /First): weigeren of lezen.
    expect(pdfRisico(Buffer.concat([Buffer.from(`%PDF-1.7\n4 0 obj << /Type /ObjStm /N 1 /First 4 /Filter 9 0 R /Length ${js.length} >> stream\n`), js, Buffer.from('\nendstream endobj')]))).toMatch(/niet volledig/);
    expect(pdfRisico(Buffer.concat([Buffer.from(`%PDF-1.7\n4 0 obj << /N 1 /First 4 /Filter /FlateDecode /Length ${js.length} >> stream\n`), js, Buffer.from('\nendstream endobj')]))).toMatch(/JavaScript/);
    expect(pdfRisico(Buffer.from(`%PDF-1.7\n4 0 obj << /N 1 /First 4 /Filter /LZWDecode /Length 4 >> stream\nabcd\nendstream endobj`))).toMatch(/niet volledig/);
    // Een gewone afbeelding met /N (kleurprofiel) en een ander filter is geen objectstroom.
    expect(pdfRisico(Buffer.from(`%PDF-1.7\n5 0 obj << /N 3 /Filter /DCTDecode /Length 4 >> stream\nabcd\nendstream endobj`))).toBeNull();
    // /ObjStm genoemd maar geen stroom gelezen: weigeren.
    expect(pdfRisico(Buffer.from('%PDF-1.7\n4 0 obj << /Type /ObjStm /Filter /FlateDecode >> endobj'))).toMatch(/niet volledig/);
  });

  it('pdf-controle blijft snel bij een kwaadaardig bestand', () => {
    const t = Date.now();
    expect(pdfRisico(Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(5 * 1024 * 1024 - 20, '<')]))).toBeNull();
    expect(pdfRisico(Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from('obj stream\n'.repeat(200_000))]))).toMatch(/geen geldige/);
    expect(Date.now() - t).toBeLessThan(3000);
    expect(() => controleerDocument(b64('%PDF-1.4\n<< /AA << /O << /S /JavaScript >> >> >>'), 'a.pdf')).toThrow(/JavaScript/);
  });

  it('vlag QBICLE_AUDIT_KLUIS: standaard uit, aan of per organisatie', () => {
    expect(auditKluisAan(DEAL, {})).toBe(false);
    expect(auditKluisAan(DEAL, { QBICLE_AUDIT_KLUIS: 'aan' })).toBe(true);
    expect(auditKluisAan(DEAL, { QBICLE_AUDIT_KLUIS: `x, ${DEAL}` })).toBe(true);
    expect(auditKluisAan(DEAL, { QBICLE_AUDIT_KLUIS: 'x' })).toBe(false);
  });

  it('Microsoft: alleen lezen met een toestemming van na het aanmaken van de deal', async () => {
    const id = '11111111-2222-4333-8444-555555555555';
    const deal = new Date('2026-12-03T10:00:00Z');
    const met = (tijden: string[]) => ({ alles: async () => tijden.map((t) => ({ createdDateTime: t })) }) as never;
    await expect(toestemmingNaAanmaken(met(['2026-12-03T11:00:00Z']), id, deal)).resolves.toBeUndefined();
    await expect(toestemmingNaAanmaken(met(['2026-11-01T11:00:00Z']), id, deal)).rejects.toThrow(/toestemming/);
    await expect(toestemmingNaAanmaken(met([]), id, deal)).rejects.toThrow(/toestemming/);
    await expect(toestemmingNaAanmaken(met(['2026-12-03T11:00:00Z']), 'geen-id', deal)).rejects.toThrow();
  });

  it('Google: delegatie telt alleen als een beheerder op een bewezen domein hem na de grens gaf', async () => {
    const id = '123456789012345678901';
    const grens = new Date('2026-12-03T10:00:00Z');
    const ev = (time: string, email: string, client = id) => ({ id: { time }, actor: { email }, events: [{ name: 'AUTHORIZE_API_CLIENT_ACCESS', parameters: [{ name: 'API_CLIENT_NAME', value: client }] }] });
    let gevraagd = '';
    const met = (items: unknown[]) => ({ alles: async (url: string) => ((gevraagd = url), items) as any });
    await expect(delegatieNaAanmaken(met([ev('2026-12-03T11:00:00Z', 'it@doel.nl')]), id, grens, ['doel.nl'])).resolves.toBeUndefined();
    expect(gevraagd).toContain('eventName=AUTHORIZE_API_CLIENT_ACCESS');
    expect(gevraagd).toContain(encodeURIComponent(grens.toISOString()));
    // Oude delegatie (bijvoorbeeld van een eerdere deal), beheerder van een ander domein, andere app, of niets: niet lezen.
    await expect(delegatieNaAanmaken(met([ev('2026-12-01T11:00:00Z', 'it@doel.nl')]), id, grens, ['doel.nl'])).rejects.toThrow();
    await expect(delegatieNaAanmaken(met([ev('2026-12-03T11:00:00Z', 'it@ander.nl')]), id, grens, ['doel.nl'])).rejects.toThrow();
    await expect(delegatieNaAanmaken(met([ev('2026-12-03T11:00:00Z', 'it@doel.nl', '999999999')]), id, grens, ['doel.nl'])).rejects.toThrow();
    await expect(delegatieNaAanmaken(met([]), id, grens, ['doel.nl'])).rejects.toThrow();
    await expect(delegatieNaAanmaken(met([ev('2026-12-03T11:00:00Z', 'it@doel.nl')]), null, grens, ['doel.nl'])).rejects.toThrow();
  });

  it('Microsoft: tenant van een domein uit de openbare configuratie, fout = onbekend', async () => {
    const goed = (async () => new Response(JSON.stringify({ issuer: 'https://login.microsoftonline.com/AAAAAAAA-2222-4333-8444-555555555555/v2.0' }))) as unknown as typeof fetch;
    expect(await tenantVanDomein('doel.nl', { fetch: goed })).toBe('aaaaaaaa-2222-4333-8444-555555555555');
    const fout = (async () => new Response('nee', { status: 400 })) as unknown as typeof fetch;
    expect(await tenantVanDomein('doel.nl', { fetch: fout })).toBeNull();
    const kapot = (async () => {
      throw new Error('net');
    }) as unknown as typeof fetch;
    expect(await tenantVanDomein('doel.nl', { fetch: kapot })).toBeNull();
  });

  it('weigert vermomde bestanden, macro’s, leeg en te groot', () => {
    expect(() => controleerDocument(b64('MZ\x90\x00'), 'polis.pdf')).toThrow(/pdf/);
    expect(() => controleerDocument(b64('%PDF-1.7'), 'polis.exe')).toThrow();
    expect(() => controleerDocument(b64(Buffer.from([0x50, 0x4b, 0x03, 0x04])), 'x.xlsm')).toThrow();
    expect(() => controleerDocument('', 'a.pdf')).toThrow();
    expect(() => controleerDocument(b64(Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(5 * 1024 * 1024)])), 'a.pdf')).toThrow(/5 MB/);
  });
});

describe('bewijs: koppeling alleen-lezen', () => {
  it('Microsoft 365 en Google: vaste controles, zonder mailadressen', () => {
    const m = kluisControlesM365(beoordeelM365(testRuwM365('normaal'), M365_TEST_NU));
    expect(m.map((c) => c.code)).toEqual(expect.arrayContaining(['mfa', 'beheerders', 'vergeten']));
    const g = kluisControlesGoogle(beoordeelWorkspace(testRuwWorkspace(), TEST_NU));
    expect(g.map((c) => c.code)).toEqual(['mfa', 'beheerders', 'vergeten', 'doorsturen']);
    for (const c of [...m, ...g]) expect(c.zin).not.toMatch(/@/);
    expect(zonderPersonen('Account jan@doel.nl en piet@doel.nl zonder MFA')).toBe('Account een account en een account zonder MFA');
  });

  it('claims: bevestigd, tegengesproken (alleen als de verkoper "op orde" zei) of niet te toetsen', () => {
    const c = (code: KluisControle['code'], stand: KluisControle['stand']): KluisControle => ({ code, titel: code, stand, zin: 'twee accounts zonder MFA' });
    const t = toetsClaims({ 'toegang-mfa': 'iedereen-alles', 'toegang-beheerders': 'veel-mensen', 'toegang-vertrek': 'checklist' }, [c('mfa', 'aandacht'), c('beheerders', 'aandacht'), c('vergeten', 'niet_gecontroleerd')]);
    expect(t.find((x) => x.vraag === 'toegang-mfa')).toMatchObject({ uitkomst: 'tegengesproken', claimtGoed: true });
    expect(t.find((x) => x.vraag === 'toegang-beheerders')).toMatchObject({ uitkomst: 'bevestigd', claimtGoed: false });
    expect(t.find((x) => x.vraag === 'toegang-vertrek')!.uitkomst).toBe('niet te toetsen');
    expect(toetsClaims({ 'toegang-mfa': 'weet-niet' }, [c('mfa', 'in_orde')])).toEqual([]);
  });

  it('volwassenheid: een tegengesproken claim zet "toegang" op hooguit niveau 2', () => {
    const a = { 'toegang-mfa': 'iedereen-alles', 'toegang-vertrek': 'checklist-controle', 'toegang-beheerders': 'apart-account' };
    const zonder = beoordeelVolwassenheid(a, { heeftMaatwerk: false, scan: null });
    expect(zonder.domeinen.find((d) => d.domein === 'toegang')!.niveau).toBeGreaterThanOrEqual(4);
    const met = beoordeelVolwassenheid(a, { heeftMaatwerk: false, scan: null, koppeling: [{ vraag: 'toegang-mfa', uitkomst: 'tegengesproken', claimtGoed: true, tekst: 'MFA: de koppeling ziet 3 accounts zonder MFA.' }] });
    const toegang = met.domeinen.find((d) => d.domein === 'toegang')!;
    expect(toegang.niveau).toBe(2);
    expect(toegang.bron).toBe('verkoper, tegengesproken door koppeling');
    expect(met.tegenstrijdigheden[0]!.bron).toBe('koppeling');
    // "Beter dan gezegd" is geen rode vlag.
    const beter = beoordeelVolwassenheid(a, { heeftMaatwerk: false, scan: null, koppeling: [{ vraag: 'toegang-mfa', uitkomst: 'tegengesproken', claimtGoed: false, tekst: '' }] });
    expect(beter.tegenstrijdigheden).toHaveLength(0);
  });

  it('state voor Microsoft is gebonden aan deal en gebruiker', () => {
    const s = kluisM365State(DEAL, USER, 'geheim');
    expect(kluisM365StateOk(s, USER, 'geheim')).toBe(DEAL);
    expect(kluisM365StateOk(s, DEAL, 'geheim')).toBeNull();
    expect(kluisM365StateOk(s.slice(0, -1) + (s.endsWith('A') ? 'B' : 'A'), USER, 'geheim')).toBeNull();
    expect(kluisM365StateOk(s, USER, 'ander')).toBeNull();
    // Na een uur verlopen.
    const toen = new Date('2026-12-03T10:00:00Z');
    const oud = kluisM365State(DEAL, USER, 'geheim', toen);
    expect(kluisM365StateOk(oud, USER, 'geheim', new Date('2026-12-03T10:59:00Z'))).toBe(DEAL);
    expect(kluisM365StateOk(oud, USER, 'geheim', new Date('2026-12-03T11:01:00Z'))).toBeNull();
  });

  it('eigendomsbewijs: alleen domeinen met het juiste TXT-record tellen; DNS-fout telt nooit', async () => {
    const records = new Map<string, string[]>();
    const dns = { resolveTxt: async (n: string) => { if (n.includes('kapot')) throw new Error('SERVFAIL'); return records.get(n) ?? []; } };
    const a = kluisDomeinRecord(DEAL, 'doel.nl', 'geheim');
    expect(a.naam).toBe('_qbicle-verificatie.doel.nl');
    expect(kluisDomeinRecord(USER, 'doel.nl', 'geheim').waarde).not.toBe(a.waarde);
    records.set(a.naam, [`"${a.waarde}"`]);
    records.set('_qbicle-verificatie.ander.nl', [kluisDomeinRecord(USER, 'ander.nl', 'geheim').waarde]);
    expect(await bewezenDealDomeinen({ dns }, DEAL, ['doel.nl', 'ander.nl', 'kapot.nl'], 'geheim')).toEqual(['doel.nl']);
  });

  it('echte koppeling alleen met aparte vlag voor Audit; nooit nagebootst in productie', () => {
    const env = { QBICLE_ECHTE_KOPPELINGEN: 'microsoft365', QBICLE_AUDIT_M365_CLIENT_ID: 'x', QBICLE_AUDIT_M365_CLIENT_SECRET: 'y' };
    // De sleutels van de gewone koppeling tellen niet: Audit heeft een eigen app.
    expect(kluisKoppelModus('microsoft365', { QBICLE_AUDIT_ECHTE_KOPPELINGEN: 'aan', QBICLE_ECHTE_KOPPELINGEN: 'microsoft365', QBICLE_M365_CLIENT_ID: 'x', QBICLE_M365_CLIENT_SECRET: 'y' })).toBe('test');
    expect(kluisKoppelModus('microsoft365', env)).toBe('test');
    expect(kluisKoppelModus('microsoft365', { ...env, QBICLE_AUDIT_ECHTE_KOPPELINGEN: 'aan' })).toBe('echt');
    expect(kluisKoppelModus('microsoft365', { ...env, NODE_ENV: 'production' })).toBe('uit');
    expect(kluisKoppelModus('google', { ...env, QBICLE_AUDIT_ECHTE_KOPPELINGEN: 'aan', NODE_ENV: 'production' })).toBe('uit');
    expect(kluisKoppelModus('google', { QBICLE_AUDIT_ECHTE_KOPPELINGEN: 'aan', QBICLE_ECHTE_KOPPELINGEN: 'google-workspace', QBICLE_AUDIT_GOOGLE_SLEUTEL: '/geheim/audit-google-sleutel.json' })).toBe('echt');
  });
});

describe('bewijs: bibliotheken zonder broncode', () => {
  it('leest CycloneDX, SPDX en lockbestanden; weigert broncode', () => {
    const cdx = leesManifest('bom.json', JSON.stringify({ bomFormat: 'CycloneDX', components: [{ purl: 'pkg:npm/%40hono/node-server@1.2.0', licenses: [{ license: { id: 'MIT' } }] }, { purl: 'pkg:maven/org.apache/log4j-core@2.14.1' }] }));
    expect(cdx.pakketten).toEqual([
      { ecosysteem: 'npm', naam: '@hono/node-server', versie: '1.2.0', licentie: 'MIT' },
      { ecosysteem: 'Maven', naam: 'org.apache:log4j-core', versie: '2.14.1', licentie: null },
    ]);
    const spdx = leesManifest('sbom.spdx.json', JSON.stringify({ spdxVersion: 'SPDX-2.3', packages: [{ versionInfo: '6.4', licenseConcluded: 'GPL-2.0-only', externalRefs: [{ referenceType: 'purl', referenceLocator: 'pkg:composer/wordpress/wordpress@6.4' }] }] }));
    expect(spdx.pakketten[0]).toMatchObject({ ecosysteem: 'Packagist', naam: 'wordpress/wordpress', licentie: 'GPL-2.0-only' });
    expect(leesManifest('composer.lock', JSON.stringify({ packages: [{ name: 'guzzlehttp/guzzle', version: 'v7.0.1', license: ['MIT'] }] })).pakketten[0]).toMatchObject({ versie: '7.0.1', licentie: 'MIT' });
    expect(leesManifest('requirements.txt', '# test\nDjango==3.2.1\nrequests[socks]==2.25.0\n-r other.txt\n').pakketten.map((p) => p.naam)).toEqual(['Django', 'requests']);
    expect(leesManifest('go.mod', 'module x\nrequire (\n\tgithub.com/gin-gonic/gin v1.7.0\n)\n').pakketten[0]).toMatchObject({ ecosysteem: 'Go', versie: '1.7.0' });
    expect(() => leesManifest('index.php', '<?php echo 1;')).toThrow(/Geen broncode/);
    expect(() => leesManifest('package-lock.json', '{')).toThrow(/JSON/);
  });

  it('licenties en oordeel', () => {
    expect(licentieRisico('AGPL-3.0')).toBe('sterk-copyleft');
    expect(licentieRisico('LGPL-2.1')).toBe('copyleft');
    expect(licentieRisico('MIT')).toBe('ruim');
    expect(licentieRisico(null)).toBe('onbekend');
    const o = beoordeelBibliotheken([{ ecosysteem: 'npm', naam: 'a', versie: '1', licentie: 'AGPL-3.0' }], [{ pakket: 'a', versie: '1', ids: ['GHSA-x'] }]);
    expect(o.zin).toContain('1 met een bekende kwetsbaarheid');
    expect(o.sterkCopyleft).toEqual(['a (AGPL-3.0)']);
    expect(beoordeelBibliotheken([{ ecosysteem: 'npm', naam: 'a', versie: null, licentie: null }], null).kwetsbaarGecontroleerd).toBe(false);
    // Deels getoetst is niet "geen bekende kwetsbaarheden".
    const deels = beoordeelBibliotheken(
      [{ ecosysteem: 'PyPI', naam: 'a', versie: '1', licentie: null }, { ecosysteem: 'PyPI', naam: 'b', versie: null, licentie: null }, { ecosysteem: 'PyPI', naam: 'c', versie: null, licentie: null }],
      [],
      1,
    );
    expect(deels.kwetsbaarGecontroleerd).toBe(false);
    expect(deels.zin).toContain('1 van 3 getoetst');
    expect(deels.zin).toContain('2 niet getoetst');
    expect(deels.zin).not.toContain('geen bekende kwetsbaarheden.');
  });

  it('OSV: stuurt alleen naam en versie; bij een fout "niet gecontroleerd" (null)', async () => {
    let verzonden = '';
    const fake = (async (_url: string, init: RequestInit) => {
      verzonden = String(init.body);
      return new Response(JSON.stringify({ results: [{ vulns: [{ id: 'GHSA-1' }] }, {}] }), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await zoekKwetsbaarheden(
      [
        { ecosysteem: 'npm', naam: 'lodash', versie: '4.17.15', licentie: 'MIT' },
        { ecosysteem: 'npm', naam: 'hono', versie: '4.0.0', licentie: 'MIT' },
        { ecosysteem: 'npm', naam: 'zonder-versie', versie: null, licentie: null },
      ],
      { fetch: fake },
    );
    expect(r).toEqual([{ pakket: 'lodash', versie: '4.17.15', ids: ['GHSA-1'] }]);
    expect(JSON.parse(verzonden)).toEqual({ queries: [{ package: { ecosystem: 'npm', name: 'lodash' }, version: '4.17.15' }, { package: { ecosystem: 'npm', name: 'hono' }, version: '4.0.0' }] });
    // Interne pakketten (naam of domein van het doelbedrijf) gaan niet naar OSV.
    expect(interneWoorden(['doelbedrijf.nl', 'doel.com'], 'Doelbedrijf Holding BV')).toEqual(['doelbedrijf', 'doel']);
    await zoekKwetsbaarheden([{ ecosysteem: 'npm', naam: '@doelbedrijf/core', versie: '1.0.0', licentie: null }, { ecosysteem: 'npm', naam: 'hono', versie: '4.0.0', licentie: null }], { fetch: fake, intern: ['doelbedrijf'] }).catch(() => null);
    expect(verzonden).not.toContain('doelbedrijf');
    const kapot = (async () => new Response('nee', { status: 500 })) as unknown as typeof fetch;
    expect(await zoekKwetsbaarheden([{ ecosysteem: 'npm', naam: 'a', versie: '1', licentie: null }], { fetch: kapot })).toBeNull();
  });

  it('maatwerk met kwetsbare bibliotheek is geen "bezit" meer', () => {
    const v = leesVragenlijst({ app_1_naam: 'Klantportaal', app_1_soort: 'maatwerk', app_1_eigendom: 'bedrijf', app_1_kenners: '3', app_1_documentatie: 'goed', app_1_update: 'kwartaal' });
    const plan = { ambitie: null, kantoor: null, kernsystemen: null };
    const basis = { scan: null, domeinHouderOnbekend: false, ingediendOp: null };
    expect(beoordeelVragenlijst(v, plan, basis).software[0]!.oordeel).toBe('bezit');
    const met = beoordeelVragenlijst(v, plan, { ...basis, bibliotheken: [{ applicatie: 'klantportaal', zin: '40 bibliotheken, 2 met een bekende kwetsbaarheid.', kwetsbaar: 2, sterkCopyleft: 0, kwetsbaarGecontroleerd: true }] });
    expect(met.software[0]!.oordeel).toBe('aandacht');
    expect(met.software[0]!.redenen.join(' ')).toContain('2 bibliotheken hebben een bekende kwetsbaarheid');
    expect(met.software[0]!.bibliotheken).toContain('40 bibliotheken');
  });
});

describe('bewijs in het rapport', () => {
  it('documenten, koppeling en bibliotheken veranderen DD-checklist, tegel en "niet gecontroleerd"', () => {
    const leeg = bouwDealRapport([], { pakket: 'deal' });
    expect(leeg.bewijs).toBeNull();
    expect(leeg.tegels.find((t) => t.key === 'code')!.kleur).toBe('grijs');
    const op = new Date('2026-12-03T10:00:00Z');
    const r = bouwDealRapport([], {
      pakket: 'deal',
      bewijs: {
        documenten: [{ id: DEAL, onderwerp: 'verzekering', onderwerpNaam: 'Verzekering', bestandsnaam: 'polis.pdf', bytes: 1000, sha256: 'a'.repeat(64), door: 'dga@doel.nl (verkoper)', doorId: USER, op }],
        koppelingen: [{ bron: 'microsoft365', status: 'gelezen', tenantNaam: 'Doel BV', melding: null, controles: [{ code: 'mfa', titel: 'MFA voor iedereen', stand: 'aandacht', zin: '3 accounts zonder MFA.' }], test: false, gelezenOp: op }],
        verwijderd: 0,
        bibliotheken: [{ id: USER, applicatie: 'Portaal', bestandsnaam: 'package-lock.json', soort: 'npm', oordeel: beoordeelBibliotheken([{ ecosysteem: 'npm', naam: 'x', versie: '1', licentie: 'AGPL-3.0' }], []), op }],
      },
    });
    const dd = (id: string) => r.ddChecklist.find((x) => x.id === id)!;
    expect(dd('verzekering').stand).toBe('bewijs aangeleverd');
    expect(dd('toegang-externen').stand).toBe('deels');
    expect(dd('ip-eigen-software').stand).toBe('deels');
    expect(r.tegels.find((t) => t.key === 'code')!.kleur).toBe('oranje');
    expect(r.nietGecontroleerd.join(' ')).not.toContain('Microsoft 365 of Google Workspace');
    expect(r.bewijs!.documenten[0]!.door).toBe('dga@doel.nl (verkoper)');
    // Zonder ingediende vragenlijst zijn er geen claims te toetsen.
    expect(r.bewijs!.claims).toEqual([]);
  });

  it('na de oplevering aangeleverd: gemarkeerd, telt niet mee voor checklist en groene tegel', () => {
    const op = new Date('2026-12-03T10:00:00Z');
    const schoon = beoordeelBibliotheken([{ ecosysteem: 'npm', naam: 'x', versie: '1', licentie: 'MIT' }], []);
    const bewijs = {
      documenten: [{ id: DEAL, onderwerp: 'verzekering', onderwerpNaam: 'Verzekering', bestandsnaam: 'polis.pdf', bytes: 1000, sha256: 'a'.repeat(64), door: 'dga@doel.nl (verkoper)', doorId: USER, op }],
      koppelingen: [],
      verwijderd: 0,
      bibliotheken: [{ id: USER, applicatie: 'Portaal', bestandsnaam: 'package-lock.json', soort: 'npm', oordeel: schoon, op }],
    };
    const voor = bouwDealRapport([], { pakket: 'deal', bewijs, opgeleverdOp: new Date('2026-12-03T11:00:00Z') });
    expect(voor.tegels.find((t) => t.key === 'code')!.kleur).toBe('groen');
    expect(voor.ddChecklist.find((x) => x.id === 'verzekering')!.stand).toBe('bewijs aangeleverd');
    const na = bouwDealRapport([], { pakket: 'deal', bewijs, opgeleverdOp: new Date('2026-12-03T09:00:00Z') });
    expect(na.tegels.find((t) => t.key === 'code')!.kleur).toBe('grijs');
    expect(na.tegels.find((t) => t.key === 'code')!.zin).toContain('na de oplevering');
    expect(na.ddChecklist.find((x) => x.id === 'verzekering')!.stand).not.toBe('bewijs aangeleverd');
    expect(na.bewijs!.documenten[0]!.naOplevering).toBe(true);
    // Deels getoetst: nooit groen.
    const deels = beoordeelBibliotheken([{ ecosysteem: 'npm', naam: 'x', versie: '1', licentie: 'MIT' }, { ecosysteem: 'npm', naam: 'y', versie: null, licentie: 'MIT' }], [], 1);
    const r = bouwDealRapport([], { pakket: 'deal', bewijs: { ...bewijs, bibliotheken: [{ ...bewijs.bibliotheken[0]!, oordeel: deels }] } });
    expect(r.tegels.find((t) => t.key === 'code')!.kleur).toBe('grijs');
  });
});

describe('controle van uploads blijft snel bij kwaadwillige bestanden', () => {
  it('Word met heel veel losse veldcode-stukjes is binnen de tijd', () => {
    const xml = '<w:document>' + '<w:instrText>'.repeat(60_000) + '</w:document>';
    const t = Date.now();
    officeRisico(zip([{ naam: 'word/document.xml', inhoud: xml, deflate: true }]));
    expect(Date.now() - t).toBeLessThan(2_500);
  });

  it('Excel-formule vol met | is binnen de tijd', () => {
    const xml = '<worksheet><c><f>' + '|'.repeat(900_000) + '</f></c></worksheet>';
    const t = Date.now();
    officeRisico(zip([{ naam: 'xl/worksheets/sheet1.xml', inhoud: xml, deflate: true }]));
    expect(Date.now() - t).toBeLessThan(2_500);
  });

  it('go.mod en Gemfile.lock vol lege of halve regels zijn binnen de tijd', () => {
    let t = Date.now();
    expect(() => leesManifest('go.mod', '\n'.repeat(3_000_000))).toThrow(/geen bibliotheken/);
    expect(Date.now() - t).toBeLessThan(500);
    t = Date.now();
    expect(() => leesManifest('Gemfile.lock', '    a (\n'.repeat(100_000))).toThrow(/geen bibliotheken/);
    expect(Date.now() - t).toBeLessThan(500);
    // Gewone regels blijven werken, ook met Windows-regeleinden.
    expect(leesManifest('go.mod', 'module x\r\nrequire github.com/a/b v1.2.3\r\n').pakketten).toHaveLength(1);
    expect(leesManifest('Gemfile.lock', 'GEM\n  specs:\n    rack (2.2.8)\n').pakketten[0]?.naam).toBe('rack');
  });

  it('Office: alleen bekende onderdelen; altChunk en geneste bestanden weigeren we', () => {
    const doc = { naam: 'word/document.xml', inhoud: '<w:document/>' };
    expect(officeRisico(zip([doc, { naam: 'word/media/image1.png', inhoud: 'png' }, { naam: 'xl/printerSettings/printerSettings1.bin', inhoud: 'x' }]))).toBeNull();
    expect(officeRisico(zip([doc, { naam: 'word/afchunk.rtf', inhoud: '{\\rtf1 {\\object\\objdata 00}}' }]))).toMatch(/ingesloten/);
    expect(officeRisico(zip([doc, { naam: 'word/sub.docx', inhoud: 'PK' }]))).toMatch(/ingesloten/);
    expect(officeRisico(zip([doc, { naam: 'word/afchunk.mht', inhoud: 'x' }]))).toMatch(/ingesloten/);
    const chunk = '<Relationships><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/aFChunk" Target="afchunk.xml"/></Relationships>';
    expect(officeRisico(zip([doc, { naam: 'word/_rels/document.xml.rels', inhoud: chunk }]))).toMatch(/ingesloten/);
  });

  it('Office: tekenverwijzingen, CDATA en andere coderingen helpen niet om de controle te omzeilen', () => {
    const doc = { naam: 'word/document.xml', inhoud: '<w:document/>' };
    const rels = (mode: string) => `<Relationships><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate" Target="https://x.example/t.dotm" TargetMode="${mode}"/></Relationships>`;
    expect(officeRisico(zip([doc, { naam: 'word/_rels/settings.xml.rels', inhoud: rels('&#69;xternal') }]))).toMatch(/internet/);
    expect(officeRisico(zip([doc, { naam: 'word/_rels/settings.xml.rels', inhoud: rels('&#x45;xternal') }]))).toMatch(/internet/);
    const veld = (instr: string) => zip([{ naam: 'word/document.xml', inhoud: `<w:document><w:r><w:instrText>${instr}</w:instrText></w:r></w:document>` }]);
    expect(officeRisico(veld('&#73;NCLUDEPICTURE "http://x.example/p.png"'))).toMatch(/internet/);
    expect(officeRisico(veld('<![CDATA[INCLUDEPICTURE "http://x.example/p.png"]]>'))).toMatch(/internet/);
    const blad = (f: string) => zip([{ naam: 'xl/worksheets/sheet1.xml', inhoud: `<worksheet><c><f>${f}</f></c></worksheet>` }]);
    expect(officeRisico(blad('cmd&#124;\' /c calc\'!A1'))).toMatch(/internet/);
    // UTF-16 of een andere codering: niet te controleren, dus weigeren.
    const utf16 = '\uFEFF' + rels('Internal');
    expect(officeRisico(zip([doc, { naam: 'word/_rels/settings.xml.rels', inhoud: utf16.split('').join('\u0000') }]))).toMatch(/geen geldig/);
    expect(officeRisico(zip([doc, { naam: 'word/_rels/settings.xml.rels', inhoud: '<?xml version="1.0" encoding="UTF-16"?>' + rels('Internal') }]))).toMatch(/geen geldig/);
    expect(officeRisico(zip([doc, { naam: 'word/_rels/settings.xml.rels', inhoud: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + rels('Internal') }]))).toBeNull();
  });

  it('pdf met een XFA-formulier weigeren we', () => {
    expect(pdfRisico(Buffer.from('%PDF-1.7\n1 0 obj << /AcroForm << /XFA 12 0 R >> >> endobj'))).toBeTruthy();
    expect(pdfRisico(Buffer.from('%PDF-1.7\n1 0 obj << /AcroForm << /X#46A 12 0 R >> >> endobj'))).toBeTruthy();
  });

  it('kapotte %-code in een purl: pakket overslaan, geen serverfout', () => {
    const sbom = (purls: string[]) => JSON.stringify({ bomFormat: 'CycloneDX', components: purls.map((purl) => ({ purl })) });
    expect(leesManifest('bom.json', sbom(['pkg:npm/%E0%A4%A', 'pkg:npm/lodash@4.17.21'])).pakketten.map((x) => x.naam)).toEqual(['lodash']);
    expect(leesManifest('bom.json', sbom(['pkg:npm/lodash@%E0%A4%A', 'pkg:npm/%40scope/naam@1.0.0'])).pakketten.map((x) => x.naam)).toEqual(['@scope/naam']);
    expect(() => leesManifest('bom.json', sbom(['pkg:npm/%E0%A4%A']))).toThrow(/geen bibliotheken/);
  });

  it('functies zonder rechtencontrole zijn niet openbaar in het pakket', async () => {
    const pakket = await import('../src/index.ts');
    for (const naam of ['dealToegangIntern', 'dealBewijsIntern', 'onthoudLezing', 'toestemmingNietVoor']) expect(naam in pakket).toBe(false);
    expect('getDealBewijs' in pakket).toBe(true);
  });

  it('pdf met duizenden lege streams zonder obj is binnen de tijd', () => {
    const pdf = Buffer.from('%PDF-1.7\n' + 'stream\nendstream\n'.repeat(200_000) + '%%EOF', 'latin1');
    const t = Date.now();
    pdfRisico(pdf);
    expect(Date.now() - t).toBeLessThan(2_500);
  });
});
