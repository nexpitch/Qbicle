import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  afzenderStatus,
  heeftOnsAdres,
  herkenAfzender,
  hoofddomein,
  isForensisch,
  leesRapport,
  leesXml,
  maakPlan,
  parseTags,
  RapportFout,
  WACHTDAGEN,
  XmlFout,
  type AfzenderStand,
  type PlanInput,
} from '../src/index.ts';

const fixture = (n: string) => readFileSync(join(import.meta.dirname, 'fixtures', n), 'utf8');
const ONS = 'dmarc-abcdefghij0123456789@rapport.qbicle.nl';
const DAG = 86_400_000;
const NU = new Date('2026-12-20T12:00:00Z');

describe('XML veilig lezen', () => {
  it('weigert DOCTYPE en entiteiten (geen XXE, geen billion laughs)', () => {
    expect(() => leesXml('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><feedback>&a;</feedback>')).toThrow(XmlFout);
  });
  it('leest CDATA, entiteiten en laat namespace-voorvoegsels vallen', () => {
    const x = leesXml('<d:feedback xmlns:d="urn:x"><d:a>1 &amp; 2</d:a><b><![CDATA[<geen tag>]]></b></d:feedback>');
    expect(x.naam).toBe('feedback');
    expect(x.kinderen.map((k) => [k.naam, k.tekst])).toEqual([
      ['a', '1 & 2'],
      ['b', '<geen tag>'],
    ]);
  });
  it('kapotte XML is een fout', () => {
    expect(() => leesXml('<feedback><a></feedback>')).toThrow(XmlFout);
    expect(() => leesXml('<feedback>')).toThrow(XmlFout);
  });
});

describe('DMARC-rapport lezen', () => {
  it('Google-rapport: metadata, beleid en rijen', () => {
    const r = leesRapport(fixture('google.xml'));
    expect(r).toMatchObject({ rapporteur: 'google.com', rapportId: '17733462401234567890', domein: 'bakkerij-jan.nl', beleid: { p: 'none', sp: 'none', pct: 100 } });
    expect(r.begin.toISOString()).toBe('2025-11-30T00:00:00.000Z');
    expect(r.rijen).toHaveLength(3);
    expect(r.rijen[1]).toMatchObject({ ip: '198.2.180.10', aantal: 310, dkim: 'fail', spf: 'fail', dkimHandtekeningen: [{ domein: 'mcsv.net', selector: 'k2', uitslag: 'pass' }], spfDomein: 'mail198-10.suw11.mcsv.net' });
  });
  it('Microsoft-rapport in DMARC 2.0-namespace, met IPv6 en reden', () => {
    const r = leesRapport(fixture('microsoft-2.0.xml'));
    expect(r.rapporteur).toBe('Outlook.com');
    expect(r.beleid.p).toBe('quarantine');
    expect(r.rijen[0]!.ip).toBe('2a01:111:f403:c201::1');
    expect(r.rijen[0]!.envelopVan).toBe('bakkerij-jan.nl');
    expect(r.rijen[1]).toMatchObject({ behandeling: 'quarantine', redenen: ['local_policy'] });
  });
  it('geen feedback of geen domein: duidelijke fout', () => {
    expect(() => leesRapport('<html></html>')).toThrow(RapportFout);
    expect(() => leesRapport('<feedback><report_metadata><report_id>1</report_id></report_metadata></feedback>')).toThrow(RapportFout);
  });
  it('rijen met een ongeldig IP of aantal slaan we over', () => {
    const xml = fixture('google.xml').replace('<source_ip>45.137.21.9</source_ip>', '<source_ip>niet-een-ip</source_ip>');
    expect(leesRapport(xml).rijen).toHaveLength(2);
  });
  it('forensische rapporten herkennen we en lezen we niet', () => {
    expect(isForensisch({ onderwerp: 'Report domain: x.nl', tekst: '', bijlagen: [{ naam: 'a', type: 'message/feedback-report' }] })).toBe(true);
    expect(isForensisch({ onderwerp: 'FW: DMARC Failure Report for x.nl', tekst: '', bijlagen: [] })).toBe(true);
    expect(isForensisch({ onderwerp: 'x', tekst: 'Feedback-Type: auth-failure', bijlagen: [] })).toBe(true);
    expect(isForensisch({ onderwerp: 'Report domain: x.nl Submitter: google.com', tekst: '', bijlagen: [{ naam: 'x.zip', type: 'application/zip' }] })).toBe(false);
  });
});

describe('afzenders herkennen', () => {
  it('Mailchimp via het DKIM-domein', () => {
    expect(herkenAfzender({ ip: '198.2.180.10', ptr: null, dkimDomeinen: ['mcsv.net'], envelopDomein: null }, 'bakkerij-jan.nl')).toMatchObject({ sleutel: 'mailchimp', soort: 'nieuwsbrief', via: 'dkim' });
  });
  it('Google via reverse DNS als de handtekening van het eigen domein is', () => {
    expect(herkenAfzender({ ip: '209.85.220.41', ptr: 'mail-sor-f41.google.com', dkimDomeinen: ['bakkerij-jan.nl'], envelopDomein: 'bakkerij-jan.nl' }, 'bakkerij-jan.nl')).toMatchObject({ sleutel: 'google', via: 'ptr' });
  });
  it('Exact via het envelopdomein', () => {
    expect(herkenAfzender({ ip: '1.2.3.4', ptr: null, dkimDomeinen: [], envelopDomein: 'bounce.exactonline.nl' }, 'bakkerij-jan.nl')).toMatchObject({ sleutel: 'exact', soort: 'boekhouding', via: 'spf' });
  });
  it('onbekend: groeperen op hoofddomein van de servernaam, anders op IP; nooit raden', () => {
    expect(herkenAfzender({ ip: '45.137.21.9', ptr: 'vps-21-9.goedkoophosting.co.uk', dkimDomeinen: [], envelopDomein: null }, 'x.nl')).toMatchObject({ sleutel: 'ptr:goedkoophosting.co.uk', soort: 'onbekend' });
    expect(herkenAfzender({ ip: '45.137.21.9', ptr: null, dkimDomeinen: [], envelopDomein: null }, 'x.nl')).toMatchObject({ sleutel: 'ip:45.137.21.9', naam: '45.137.21.9', soort: 'onbekend', instellen: null });
    expect(herkenAfzender({ ip: '5.6.7.8', ptr: 'mail.x.nl', dkimDomeinen: [], envelopDomein: null }, 'x.nl')).toMatchObject({ sleutel: 'eigen:x.nl' });
  });
  it('een domein dat er alleen op lijkt telt niet (notmcsv.net)', () => {
    expect(herkenAfzender({ ip: '1.1.1.1', ptr: null, dkimDomeinen: ['notmcsv.net'], envelopDomein: null }, 'x.nl').soort).toBe('onbekend');
  });
  it('hoofddomein', () => {
    expect(hoofddomein('a.b.voorbeeld.nl.')).toBe('voorbeeld.nl');
    expect(hoofddomein('mail.shop.co.uk')).toBe('shop.co.uk');
  });
});

const afz = (x: Partial<AfzenderStand>): AfzenderStand => ({ sleutel: 'google', naam: 'Google Workspace (Gmail)', soort: 'maildienst', bekend: true, aantal: 100, geslaagd: 100, oordeel: null, eerstGezien: new Date(NU.getTime() - 20 * DAG), instellen: null, ...x });
const plan = (x: Partial<PlanInput>) => maakPlan({ domein: 'bakkerij-jan.nl', dns: { status: 'ok', records: [] }, onsAdres: ONS, eersteRapport: null, beleidSinds: null, afzenders: [], nu: NU, ...x });

describe('afzenderstatus', () => {
  it('98% of meer geslaagd is in orde, ook zonder antwoord', () => {
    expect(afzenderStatus({ aantal: 100, geslaagd: 98, oordeel: null })).toBe('in_orde');
    expect(afzenderStatus({ aantal: 100, geslaagd: 50, oordeel: null })).toBe('vraag');
    expect(afzenderStatus({ aantal: 100, geslaagd: 50, oordeel: 'van_ons' })).toBe('instellen');
    expect(afzenderStatus({ aantal: 100, geslaagd: 0, oordeel: 'niet_van_ons' })).toBe('nep');
  });
});

describe('stappenplan naar weigeren', () => {
  it('geen record: stap 1 met p=none en ons adres', () => {
    const p = plan({});
    expect(p).toMatchObject({ stap: 0, label: 'Stap 1 van 3', klaar: true });
    expect(p.volgende).toMatchObject({ naar: 1, naam: '_dmarc.bakkerij-jan.nl', record: `v=DMARC1; p=none; rua=mailto:${ONS}` });
    expect(p.volgende!.kopieertekst).toContain('stap 1 van 3');
  });
  it('bestaand record zonder ons adres: beleid blijft, adres erbij, eigen rua blijft staan', () => {
    const p = plan({ dns: { status: 'ok', records: ['v=DMARC1; p=quarantine; rua=mailto:dmarc@bakkerij-jan.nl; fo=1'] } });
    expect(p.stap).toBe(0);
    expect(p.volgende!.record).toBe(`v=DMARC1; p=quarantine; rua=mailto:dmarc@bakkerij-jan.nl,mailto:${ONS}; fo=1`);
  });
  it('DNS faalt: niet gecontroleerd, nooit in orde', () => {
    expect(plan({ dns: { status: 'mislukt' } })).toMatchObject({ stap: null, stand: 'unk', label: 'Niet gecontroleerd', volgende: null });
  });
  it('twee records: werkt niet, eerst één maken', () => {
    expect(plan({ dns: { status: 'ok', records: ['v=DMARC1; p=none', 'v=DMARC1; p=reject'] } })).toMatchObject({ stand: 'crit', label: 'Werkt niet' });
  });
  it('ons adres staat er, nog geen rapporten: wachten', () => {
    expect(plan({ dns: { status: 'ok', records: [`v=DMARC1; p=none; rua=mailto:${ONS}`] } })).toMatchObject({ stap: 1, stand: 'unk', label: 'Wacht op rapporten', volgende: null });
  });
  it('p=none, te kort gekeken: nog niet klaar, wel uitleg hoe lang nog', () => {
    const p = plan({ dns: { status: 'ok', records: [`v=DMARC1; p=none; rua=mailto:${ONS}`] }, eersteRapport: new Date(NU.getTime() - 4 * DAG), afzenders: [afz({})] });
    expect(p).toMatchObject({ stap: 1, klaar: false, stand: 'warn', label: 'Stap 2 van 3' });
    expect(p.wachtOp[0]).toContain(`${WACHTDAGEN - 4} dagen`);
  });
  it('p=none, onbekende afzender zonder antwoord: eerst antwoorden', () => {
    const p = plan({ dns: { status: 'ok', records: [`v=DMARC1; p=none; rua=mailto:${ONS}`] }, eersteRapport: new Date(NU.getTime() - 30 * DAG), afzenders: [afz({}), afz({ sleutel: 'ip:1.2.3.4', naam: '1.2.3.4', soort: 'onbekend', bekend: false, aantal: 3, geslaagd: 0 })] });
    expect(p.klaar).toBe(false);
    expect(p.zin).toContain('Is dat van jullie?');
    expect(p.wachtOp).toEqual(['Eén afzender wacht op jullie antwoord: 1.2.3.4.']);
  });
  it('eigen dienst die nog niet klopt houdt de stap tegen', () => {
    const p = plan({ dns: { status: 'ok', records: [`v=DMARC1; p=none; rua=mailto:${ONS}`] }, eersteRapport: new Date(NU.getTime() - 30 * DAG), afzenders: [afz({ sleutel: 'mailchimp', naam: 'Mailchimp', aantal: 300, geslaagd: 0, oordeel: 'van_ons' })] });
    expect(p.klaar).toBe(false);
    expect(p.wachtOp).toEqual(['Mailchimp is van jullie, maar nog niet goed ingesteld.']);
  });
  it('p=none, alles in orde en lang genoeg: naar quarantine; nep telt niet tegen', () => {
    const p = plan({
      dns: { status: 'ok', records: [`v=DMARC1; p=none; sp=none; pct=50; rua=mailto:${ONS}`] },
      eersteRapport: new Date(NU.getTime() - 15 * DAG),
      afzenders: [afz({}), afz({ sleutel: 'ip:1.2.3.4', soort: 'onbekend', bekend: false, aantal: 3, geslaagd: 0, oordeel: 'niet_van_ons' })],
    });
    expect(p).toMatchObject({ stap: 1, klaar: true, label: 'Stap 2 van 3' });
    expect(p.volgende!.record).toBe(`v=DMARC1; p=quarantine; rua=mailto:${ONS}`);
  });
  it('quarantine: wachttijd telt vanaf het moment dat de rapporten quarantine zien', () => {
    const base = { dns: { status: 'ok' as const, records: [`v=DMARC1; p=quarantine; rua=mailto:${ONS}`] }, eersteRapport: new Date(NU.getTime() - 60 * DAG), afzenders: [afz({})] };
    expect(plan({ ...base, beleidSinds: new Date(NU.getTime() - 3 * DAG) }).klaar).toBe(false);
    const p = plan({ ...base, beleidSinds: new Date(NU.getTime() - 20 * DAG) });
    expect(p).toMatchObject({ stap: 2, klaar: true, label: 'Stap 3 van 3' });
    expect(p.volgende!.record).toBe(`v=DMARC1; p=reject; rua=mailto:${ONS}`);
  });
  it('reject met pct<100 is nog niet volledig', () => {
    const p = plan({ dns: { status: 'ok', records: [`v=DMARC1; p=reject; pct=20; rua=mailto:${ONS}`] }, eersteRapport: new Date(NU.getTime() - 60 * DAG), beleidSinds: new Date(NU.getTime() - 30 * DAG), afzenders: [afz({})] });
    expect(p.stap).toBe(2);
    expect(p.volgende!.record).toBe(`v=DMARC1; p=reject; rua=mailto:${ONS}`);
  });
  it('reject volledig: stap 3, volledig beschermd, geen volgende stap', () => {
    const p = plan({ dns: { status: 'ok', records: [`v=DMARC1; p=reject; rua=mailto:${ONS}`] }, eersteRapport: new Date(NU.getTime() - 60 * DAG), afzenders: [afz({})] });
    expect(p).toMatchObject({ stap: 3, stand: 'ok', label: 'Volledig beschermd', volgende: null });
  });
  it('ons adres herkennen: hoofdletters, grootte-achtervoegsel', () => {
    expect(heeftOnsAdres(`mailto:x@y.nl, MAILTO:${ONS.toUpperCase()}!10m`, ONS)).toBe(true);
    expect(heeftOnsAdres('mailto:x@y.nl', ONS)).toBe(false);
    expect(parseTags('v=DMARC1;p=none;p=reject').get('p')).toBe('none');
  });
});

describe('bekende rapporteurs: vast rapportadres én geldige handtekening van precies dat domein', () => {
  it('Google en Microsoft met hun vaste rapportadres', async () => {
    const { bekendeRapporteur } = await import('../src/index.ts');
    expect(bekendeRapporteur([{ resultaat: 'pass', domein: 'google.com' }], 'noreply-dmarc-support@google.com')).toBe('google');
    expect(bekendeRapporteur([{ resultaat: 'fail', domein: 'x.nl' }, { resultaat: 'pass', domein: 'microsoft.com' }], 'DMARCreport@microsoft.com')).toBe('microsoft');
  });

  it('gratis accounts, subdomeinen, ander adres, geen pass of geen enkel From-adres: niet bewezen', async () => {
    const { bekendeRapporteur } = await import('../src/index.ts');
    expect(bekendeRapporteur([{ resultaat: 'pass', domein: 'outlook.com' }], 'iemand@outlook.com')).toBeNull();
    expect(bekendeRapporteur([{ resultaat: 'pass', domein: 'yahoo.com' }], 'iemand@yahoo.com')).toBeNull();
    expect(bekendeRapporteur([{ resultaat: 'pass', domein: 'gmail.com' }], 'noreply-dmarc-support@google.com')).toBeNull();
    expect(bekendeRapporteur([{ resultaat: 'pass', domein: 'mail.google.com' }], 'noreply-dmarc-support@google.com')).toBeNull();
    expect(bekendeRapporteur([{ resultaat: 'pass', domein: 'google.com' }], 'iemand@google.com')).toBeNull();
    expect(bekendeRapporteur([{ resultaat: 'fail', domein: 'google.com' }], 'noreply-dmarc-support@google.com')).toBeNull();
    expect(bekendeRapporteur([{ resultaat: 'pass', domein: 'google.com' }], null)).toBeNull();
  });
});
