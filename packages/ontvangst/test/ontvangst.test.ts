import { deflateRawSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodeerKop, GRENZEN, gunzip, kaalAdres, leesBrevoWebhook, leesMime, OntvangstFout, pakUit, unzip } from '../src/index.ts';

/** Kleine zip-schrijver voor de tests (één of meer bestanden, deflate). */
export function maakZip(bestanden: { naam: string; inhoud: Buffer }[]): Buffer {
  const lokaal: Buffer[] = [];
  const centraal: Buffer[] = [];
  let offset = 0;
  for (const f of bestanden) {
    const data = deflateRawSync(f.inhoud);
    const naam = Buffer.from(f.naam);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt32LE(f.inhoud.length, 22);
    lh.writeUInt16LE(naam.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt32LE(f.inhoud.length, 24);
    ch.writeUInt16LE(naam.length, 28);
    ch.writeUInt32LE(offset, 42);
    lokaal.push(lh, naam, data);
    centraal.push(ch, naam);
    offset += 30 + naam.length + data.length;
  }
  const cd = Buffer.concat(centraal);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(bestanden.length, 8);
  eocd.writeUInt16LE(bestanden.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...lokaal, cd, eocd]);
}

const crlf = (s: string) => s.replace(/\r?\n/g, '\r\n');

describe('MIME lezen', () => {
  it('DMARC-rapport van Google: zip-bijlage, onderwerp, adressen en datum', () => {
    const zip = maakZip([{ naam: 'google.com!bakkerij-jan.nl!1764460800!1764547199.xml', inhoud: Buffer.from('<feedback/>') }]);
    const raw = Buffer.from(
      crlf(`From: noreply-dmarc-support@google.com
To: dmarc-abcdefghij0123456789@rapport.qbicle.nl
Subject: Report domain: bakkerij-jan.nl Submitter: google.com Report-ID: 1773
Date: Mon, 01 Dec 2026 01:02:03 +0000
Message-ID: <1773@google.com>
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="grens1"

--grens1
Content-Type: text/plain; charset=UTF-8

Dit is een rapport.
--grens1
Content-Type: application/zip; name="google.com!bakkerij-jan.nl!1764460800!1764547199.zip"
Content-Disposition: attachment; filename="google.com!bakkerij-jan.nl!1764460800!1764547199.zip"
Content-Transfer-Encoding: base64

${zip.toString('base64').replace(/(.{76})/g, '$1\n')}
--grens1--
`),
    );
    const b = leesMime(raw);
    expect(b).toMatchObject({ berichtId: '1773@google.com', van: 'noreply-dmarc-support@google.com', aan: ['dmarc-abcdefghij0123456789@rapport.qbicle.nl'], tekst: 'Dit is een rapport.' });
    expect(b.datum.toISOString()).toBe('2026-12-01T01:02:03.000Z');
    expect(b.bijlagen).toHaveLength(1);
    expect(b.bijlagen[0]!.type).toBe('application/zip');
    expect(pakUit(b.bijlagen[0]!.naam, b.bijlagen[0]!.inhoud!)[0]!.inhoud.toString()).toBe('<feedback/>');
  });

  it('doorgestuurde back-upmail: tekst uit het doorgestuurde bericht, html naar tekst, encoded-word onderwerp', () => {
    const raw = Buffer.from(
      crlf(`From: Jan <jan@bakkerij-jan.nl>
To: "Qbicle" <backup-abcdefghij0123456789@rapport.qbicle.nl>
Subject: =?utf-8?B?Rlc6IEJhY2stdXAgZ2VzbGFhZ2Qg4pyU?=
Content-Type: multipart/mixed; boundary=a

--a
Content-Type: text/plain

Zie hieronder.
--a
Content-Type: message/rfc822

From: backup@nas.local
Subject: Back-up voltooid
Content-Type: text/html; charset=iso-8859-1
Content-Transfer-Encoding: quoted-printable

<p>Taak <b>Kantoor</b> geslaagd =E9n klaar</p>
--a--
`),
    );
    const b = leesMime(raw, new Date('2026-12-01T10:00:00Z'));
    expect(b.onderwerp).toBe('FW: Back-up geslaagd ✔');
    expect(b.van).toBe('jan@bakkerij-jan.nl');
    expect(b.aan).toEqual(['backup-abcdefghij0123456789@rapport.qbicle.nl']);
    expect(b.tekst).toContain('Zie hieronder.');
    expect(b.datum.toISOString()).toBe('2026-12-01T10:00:00.000Z');
    expect(b.berichtId).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('html-only: tekst uit html, zonder scripts', () => {
    const b = leesMime(Buffer.from('From: a@b.nl\nTo: c@d.nl\nContent-Type: text/html\n\n<script>alert(1)</script><p>Hallo</p>'));
    expect(b.tekst).toBe('Hallo');
  });

  it('te groot bericht is een fout', () => {
    expect(() => leesMime(Buffer.alloc(GRENZEN.berichtBytes + 1))).toThrow(OntvangstFout);
  });

  it('kopregels', () => {
    expect(decodeerKop('=?iso-8859-1?Q?caf=E9_open?=')).toBe('café open');
    expect(kaalAdres('"Naam, Achternaam" <Naam@Voorbeeld.NL>')).toBe('naam@voorbeeld.nl');
    expect(kaalAdres('geen adres')).toBe('');
  });
});

describe('uitpakken met grenzen', () => {
  it('gzip', () => {
    expect(pakUit('r.xml.gz', gzipSync(Buffer.from('<a/>')))).toEqual([{ naam: 'r.xml', inhoud: Buffer.from('<a/>') }]);
  });
  it('zip-bom: uitgepakt te groot', () => {
    const bom = maakZip([{ naam: 'a.xml', inhoud: Buffer.alloc(2_000_000, 0x41) }]);
    expect(() => unzip(bom, 1_000_000)).toThrow(OntvangstFout);
    expect(() => gunzip(gzipSync(Buffer.alloc(2_000_000)), 1_000_000)).toThrow(OntvangstFout);
  });
  it('geen zip of kapotte zip', () => {
    expect(() => unzip(Buffer.from('PK\u0003\u0004 kapot'))).toThrow(OntvangstFout);
    expect(pakUit('a.xml', Buffer.from('<a/>'))[0]!.naam).toBe('a.xml');
  });
});

describe('Brevo Inbound Parsing', () => {
  it('leest items, adressen en bijlagen (ophalen via token)', async () => {
    const gevraagd: string[] = [];
    const nepFetch = (async (url: string, init: RequestInit) => {
      gevraagd.push(`${url} ${(init.headers as Record<string, string>)['api-key']}`);
      return new Response(new Uint8Array(Buffer.from('ZIPDATA')), { status: 200 });
    }) as unknown as typeof fetch;
    const [b] = leesBrevoWebhook(
      {
        items: [
          {
            Uuid: ['u-1'],
            MessageId: '<abc@outlook.com>',
            From: { Name: 'DMARC', Address: 'dmarcreport@microsoft.com' },
            To: [{ Name: null, Address: 'DMARC-abcdefghij0123456789@rapport.qbicle.nl' }],
            Subject: 'Report Domain: bakkerij-jan.nl',
            SentAtDate: 'Mon, 1 Dec 2026 02:00:00 +0000',
            RawHtmlBody: '<p>Rapport</p>',
            Attachments: [{ Name: 'r.xml.gz', ContentType: 'application/gzip', ContentLength: 7, DownloadToken: 'tok-123' }],
          },
        ],
      },
      { apiKey: 'sleutel', fetch: nepFetch },
    );
    expect(b).toMatchObject({ berichtId: 'abc@outlook.com', van: 'dmarcreport@microsoft.com', aan: ['dmarc-abcdefghij0123456789@rapport.qbicle.nl'], tekst: 'Rapport' });
    expect((await b!.bijlagen[0]!.ophalen!()).toString()).toBe('ZIPDATA');
    expect(gevraagd).toEqual(['https://api.brevo.com/v3/inbound/attachments/tok-123 sleutel']);
  });
  it('ongeldige body is een fout; zonder id ook', () => {
    expect(() => leesBrevoWebhook({})).toThrow(OntvangstFout);
    expect(() => leesBrevoWebhook({ items: [{ Subject: 'x' }] })).toThrow(OntvangstFout);
  });
});
