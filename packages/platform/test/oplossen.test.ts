import { describe, expect, it } from 'vitest';
import { ACTIONS, WEIGHTS } from '@qbicle/score';
import type { DmarcKaart } from '../src/dmarckaart.ts';
import { korteNaam, oplosGids, ZELF_TE_DOEN, type OplosContext } from '../src/oplossen.ts';

const base: OplosContext = { naam: 'bakkerij.nl', zone: 'bakkerij.nl', dns: null, mail: null, titel: 'Titel' };
const transip = { id: 'transip', naam: 'TransIP', inlog: 'https://www.transip.nl/cp/', stappen: ['Log in.', 'Kies je domein.', 'Open DNS.', 'Kies type TXT…'] };

describe('zo los je het op', () => {
  it('heeft voor elke actie in het scoremodel een uitleg', () => {
    for (const [key, w] of Object.entries(WEIGHTS)) {
      expect(ACTIONS[w.action], w.action).toBeTruthy();
      expect(oplosGids(key, w.action, base), `${key} → ${w.action}`).not.toBeNull();
    }
  });

  it('MTA-STS: beleid kant-en-klaar uit de echte mailservers, altijd eerst testing', () => {
    const ctx = { ...base, mxHosts: ['bakkerij-nl.mail.protection.outlook.com'], rapportAdres: { email: 'info@bakkerij.nl', bron: 'algemeen' as const }, now: new Date('2026-12-02T10:00:00Z') };
    const g = oplosGids('mtasts.missing', 'mta-sts-instellen', ctx)!;
    expect(g.bestand).toEqual({
      pad: 'https://mta-sts.bakkerij.nl/.well-known/mta-sts.txt',
      inhoud: 'version: STSv1\nmode: testing\nmx: bakkerij-nl.mail.protection.outlook.com\nmax_age: 604800\n',
    });
    expect(g.regels).toEqual([
      { type: 'TXT', naam: '_mta-sts.bakkerij.nl', kort: '_mta-sts', waarde: 'v=STSv1; id=2026120201' },
      { type: 'TXT', naam: '_smtp._tls.bakkerij.nl', kort: '_smtp._tls', waarde: 'v=TLSRPTv1; rua=mailto:info@bakkerij.nl' },
    ]);
    expect(g.doorsturen).toContain('mta-sts.txt');
  });

  it('MTA-STS weigert mail: eerst de noodoplossing, dan het goede beleid', () => {
    const g = oplosGids('mtasts.mx_mismatch', 'mta-sts-repareren', { ...base, mxHosts: ['mx1.nieuw.nl', 'mx2.nieuw.nl'] })!;
    expect(g.stappen[0]).toMatch(/noodoplossing.*testing/);
    expect(g.bestand!.inhoud).toContain('mx: mx1.nieuw.nl\nmx: mx2.nieuw.nl');
    // Zonder bekende mailservers: een duidelijke opdracht in plaats van een gok.
    const leeg = oplosGids('mtasts.policy_invalid', 'mta-sts-repareren', base)!;
    expect(leeg.waarschuwingen.join(' ')).toMatch(/kennen jullie mailservers nog niet/);
  });

  it('DMARC begint in de meekijkstand, op het hoofddomein, met korte naam', () => {
    const g = oplosGids('dmarc.missing', 'dmarc-instellen', { ...base, naam: 'shop.bakkerij.nl' })!;
    expect(g.regels).toEqual([{ type: 'TXT', naam: '_dmarc.bakkerij.nl', kort: '_dmarc', waarde: 'v=DMARC1; p=none; rua=mailto:dmarc@bakkerij.nl' }]);
    expect(g.voorwaarde).toBeNull();
    expect(g.waarschuwingen.join(' ')).toMatch(/subdomein/);
  });

  it('DMARC-rapporten gaan naar het adres van het account, met uitleg waar je het wijzigt', () => {
    const g = oplosGids('dmarc.missing', 'dmarc-instellen', { ...base, rapportAdres: { email: 'jan@bakkerij.nl', bron: 'account' } })!;
    expect(g.regels[0]!.waarde).toBe('v=DMARC1; p=none; rua=mailto:jan@bakkerij.nl');
    expect(g.adres).toMatchObject({ email: 'jan@bakkerij.nl', anderDomein: false, wijzigVia: 'algemeen' });
    expect(g.waarschuwingen.join(' ')).not.toMatch(/bestaat|vervang/i);
    // Gmail-adres: werkt meestal niet zonder extra regel bij Google, dus dat zeggen we.
    const gm = oplosGids('dmarc.missing', 'dmarc-instellen', { ...base, rapportAdres: { email: 'jan@gmail.com', bron: 'algemeen' } })!;
    expect(gm.adres!.anderDomein).toBe(true);
    // security.txt: contact bij een urgent lek gaat voor.
    const st = oplosGids('web.securitytxt_missing', 'securitytxt-plaatsen', {
      ...base,
      rapportAdres: { email: 'jan@bakkerij.nl', bron: 'account' },
      securityAdres: { email: 'it@bakkerij.nl', bron: 'security' },
    })!;
    expect(st.bestand!.inhoud).toMatch(/^Contact: mailto:it@bakkerij\.nl$/m);
    expect(st.adres).toMatchObject({ wijzigVia: 'security' });
  });

  it('DMARC strenger zetten zonder onze controle: klant stuurt door, controle-opdracht alleen voor de IT-partner', () => {
    const g = oplosGids('dmarc.p_none', 'dmarc-aanscherpen', base)!;
    // Geen "Eerst controleren" voor de klant (Erik 4-12-2026): alles onder Technisch en in de doorstuurtekst.
    expect(g.voorwaarde).toBeNull();
    expect(g.technisch).toBe(true);
    expect(g.wie).toBe('it-partner');
    expect(g.wieTekst).not.toMatch(/DMARC|SPF|DKIM|rapport/);
    expect(g.waarschuwingen.join(' ')).toMatch(/rapporten/);
    expect(g.doorsturen).toMatch(/rapporten.*SPF of DKIM/);
    expect(g.wijzigingen).toEqual([expect.objectContaining({ van: 'p=none', naar: 'p=quarantine' })]);
    expect(JSON.stringify(g)).not.toMatch(/p=reject;/);
  });

  it('DMARC aanzetten met Mail namens jou: de rapporten gaan naar Qbicle, niet naar de klant', () => {
    const ons = 'dmarc-abc123@rapport.qbicle.nl';
    const g = oplosGids('dmarc.missing', 'dmarc-instellen', { ...base, rapportAdres: { email: 'jan@bakkerij.nl', bron: 'account' }, dmarc: { onsAdres: ons, kaart: null } })!;
    expect(g.regels[0]!.waarde).toBe(`v=DMARC1; p=none; rua=mailto:${ons}`);
    expect(g.adres).toBeNull();
    expect(g.waarschuwingen.join(' ')).toMatch(/verandert niets/);
    // Volgende stap uit (standaard): geen belofte van een seintje over twee weken.
    expect(g.waarschuwingen.join(' ')).not.toMatch(/twee weken/);
    const aan = oplosGids('dmarc.missing', 'dmarc-instellen', { ...base, dmarc: { onsAdres: ons, kaart: null, volgendeStapAan: true } })!;
    expect(aan.waarschuwingen.join(' ')).toMatch(/twee weken/);
  });

  it('DMARC strenger met Mail namens jou: wachten is één zin zonder stappen, "kan" geeft het hele record', () => {
    const wacht: DmarcKaart = { soort: 'wacht', domein: 'bakkerij.nl', titel: 'Wij kijken mee met de mail van bakkerij.nl', zin: 'Over 9 dagen laten we weten of de volgende stap veilig kan.', forWho: 'zelf', info: true, record: null, naar: null, naarPagina: false };
    const w = oplosGids('dmarc.p_none', 'dmarc-aanscherpen', { ...base, dmarc: { onsAdres: 'x@rapport.qbicle.nl', kaart: wacht } })!;
    expect(w.wacht).toEqual({ zin: wacht.zin, naarPagina: null });
    expect(w.stappen).toEqual([]);
    expect(w.regels).toEqual([]);
    expect(w.kop?.titel).toBe(wacht.titel);

    const record = { naam: '_dmarc.bakkerij.nl', waarde: 'v=DMARC1; p=quarantine; rua=mailto:x@rapport.qbicle.nl' };
    const kan: DmarcKaart = { ...wacht, soort: 'kan', titel: 'Zet nepmail uit naam van bakkerij.nl in de spam', zin: 'We hebben 14 dagen meegekeken: al jullie eigen mail komt goed aan. Deze stap kan nu veilig.', info: false, forWho: 'it-partner', record, naar: 2 };
    const k = oplosGids('dmarc.p_none', 'dmarc-aanscherpen', { ...base, dmarc: { onsAdres: 'x@rapport.qbicle.nl', kaart: kan } })!;
    expect(k.wacht).toBeNull();
    expect(k.voorwaarde).toBeNull();
    expect(k.technisch).toBe(true);
    expect(k.regels).toEqual([{ type: 'TXT', naam: '_dmarc.bakkerij.nl', kort: '_dmarc', waarde: record.waarde }]);
    expect(k.doorsturen).toContain(kan.titel);
    expect(k.doorsturen).toContain(record.waarde);
  });

  it('SPF alleen kant-en-klaar als we de mailpartij kennen, altijd met ~all', () => {
    const onbekend = oplosGids('spf.missing', 'spf-instellen', base)!;
    expect(onbekend.ingreep).toBe('aanvragen');
    expect(onbekend.regels).toEqual([]);
    const m365 = oplosGids('spf.missing', 'spf-instellen', { ...base, mail: { id: 'microsoft', naam: 'Microsoft 365' } })!;
    expect(m365.regels[0]).toMatchObject({ kort: '@', waarde: 'v=spf1 include:spf.protection.outlook.com ~all' });
  });

  it('dichtzetten (-all, p=reject) alleen na bevestiging dat er geen mail vanaf gaat', () => {
    const spf = oplosGids('spf.missing_no_mail', 'mail-dichtzetten', base)!;
    expect(spf.regels[0]!.waarde).toBe('v=spf1 -all');
    expect(spf.voorwaarde).toMatch(/nooit mail/);
    const www = oplosGids('dmarc.missing_no_mail', 'mail-dichtzetten', { ...base, naam: 'www.bakkerij.nl' })!;
    expect(www.regels[0]).toMatchObject({ naam: '_dmarc.www.bakkerij.nl', kort: '_dmarc.www', waarde: 'v=DMARC1; p=reject;' });
    expect(www.waarschuwingen.join(' ')).toMatch(/CNAME/);
  });

  it('CAA is een voorbeeld met waarschuwing, nooit een blinde waarde', () => {
    const g = oplosGids('caa.missing', 'caa-instellen', base)!;
    expect(g.regels[0]!.voorbeeld).toBe(true);
    expect(g.voorwaarde).toMatch(/mislukken/);
  });

  it('gebruikt de stappen en de inloglink van de DNS-partij als die bekend is', () => {
    const g = oplosGids('dmarc.missing', 'dmarc-instellen', { ...base, dns: transip })!;
    expect(g.inlog).toEqual({ naam: 'TransIP', url: transip.inlog });
    expect(g.stappen.slice(0, 3)).toEqual(['Log in.', 'Kies je domein.', 'Open DNS.']);
    expect(g.stappen[3]).toMatch(/type TXT/);
    expect(g.doorsturen).toMatch(/_dmarc\.bakkerij\.nl/);
  });

  it('security.txt verloopt over een jaar', () => {
    const g = oplosGids('web.securitytxt_missing', 'securitytxt-plaatsen', { ...base, now: new Date('2026-11-27T10:00:00Z') })!;
    expect(g.bestand!.inhoud).toContain('Expires: 2027-11-27T00:00:00Z');
  });

  it('korte naam', () => {
    expect(korteNaam('bakkerij.nl', 'bakkerij.nl')).toBe('@');
    expect(korteNaam('_dmarc.bakkerij.nl', 'bakkerij.nl')).toBe('_dmarc');
    expect(korteNaam('_dmarc.bakkerij.nl', null)).toBe('_dmarc.bakkerij.nl');
    // Zonder bekende zone geldt het domein van het asset als hoofddomein.
    expect(oplosGids('dmarc.missing', 'dmarc-instellen', { ...base, zone: null })!.regels[0]!.kort).toBe('_dmarc');
  });

  it('noemt alleen bestaande acties als zelf te doen', () => {
    for (const k of ZELF_TE_DOEN) expect(ACTIONS[k as keyof typeof ACTIONS], k).toBeDefined();
  });
});
