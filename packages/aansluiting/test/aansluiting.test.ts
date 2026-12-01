import { describe, expect, it } from 'vitest';
import {
  aansluitingAan,
  bereikbaarheidAan,
  controleerBereikbaarheid,
  herkenAansluiting,
  herkenModem,
  isCgnat,
  kiesRoute,
  magBereikbaarheid,
  modemKeuzesVoor,
  normaalIp,
  omschrijving,
  vergelijkBinnenBuiten,
  weergave,
  type HerkenInvoer,
  type Herkenning,
  type WeergaveInvoer,
} from '../src/index.ts';

// Voorbeeldadressen: openbaar ogende adressen; er gaat in deze tests niets het netwerk op.
const rdap = (netnaam: string, organisatie: string | null = null) => ({ netnaam, organisatie, bereik: null, contactMails: [] });
const inv = (p: Partial<HerkenInvoer>): HerkenInvoer => ({ ip: '86.80.1.10', rdap: null, ptr: [], asn: null, ...p });

describe('vlaggen', () => {
  it('standaard uit; bereikbaarheid alleen samen met de hoofdvlag', () => {
    expect(aansluitingAan({})).toBe(false);
    expect(aansluitingAan({ QBICLE_AANSLUITING: 'ja' })).toBe(false);
    expect(aansluitingAan({ QBICLE_AANSLUITING: ' AAN ' })).toBe(true);
    expect(bereikbaarheidAan({ QBICLE_AANSLUITING_BEREIKBAAR: 'aan' })).toBe(false);
    expect(bereikbaarheidAan({ QBICLE_AANSLUITING: 'aan', QBICLE_AANSLUITING_BEREIKBAAR: 'aan' })).toBe(true);
  });
});

describe('herkennen uit openbare gegevens', () => {
  it('KPN via AS-nummer: vermoedelijk vast, niet gedeeld, route opzoeken + KPN/Ziggo-modem', () => {
    const h = herkenAansluiting(inv({ asn: { nummer: 1136, naam: 'KPN KPN National, NL' }, rdap: rdap('KPN-RETAIL', 'KPN B.V.') }));
    expect(h.soortAdres).toBe('aansluiting');
    expect(h.provider).toEqual({ id: 'kpn', naam: 'KPN' });
    expect(h.adres).toMatchObject({ waarde: 'vast', zekerheid: 'vermoedelijk' });
    expect(h.gedeeld.waarde).toBe('nee');
    expect(kiesRoute(h)).toMatchObject({ buiten: 'opzoeken', binnen: 'modem-kpn-ziggo' });
  });

  it('KPN glasvezel uit de PTR-naam', () => {
    const h = herkenAansluiting(inv({ asn: { nummer: 1136, naam: 'KPN' }, ptr: ['x86-80-1-10.ftth.kpn-net.example'] }));
    expect(h.lijn).toMatchObject({ waarde: 'glasvezel', zekerheid: 'vermoedelijk' });
    expect(omschrijving(h)).toBe('KPN glasvezel, vermoedelijk vast adres');
  });

  it('Ziggo zonder aanwijzing: kabel, wisselend adres, opzoeken tot wissel', () => {
    const h = herkenAansluiting(inv({ ip: '84.24.1.2', rdap: rdap('ZIGGO-CM', 'VodafoneZiggo') }));
    expect(h.provider.id).toBe('ziggo');
    expect(h.lijn.waarde).toBe('kabel');
    expect(h.adres.waarde).toBe('wisselend');
    expect(kiesRoute(h).buiten).toBe('opzoeken-tot-wissel');
  });

  it('Ziggo zakelijk met "static" in de PTR: vast', () => {
    const h = herkenAansluiting(inv({ ip: '84.24.1.3', rdap: rdap('ZIGGO-ZAKELIJK'), ptr: ['static-84-24-1-3.business.ziggo.example'] }));
    expect(h.zakelijk).toBe(true);
    expect(h.adres.waarde).toBe('vast');
    expect(kiesRoute(h).buiten).toBe('opzoeken');
  });

  it('PTR "dynamic" wint van de standaard van de provider', () => {
    const h = herkenAansluiting(inv({ asn: { nummer: 1136, naam: 'KPN' }, ptr: ['dynamic-86-80-1-10.kpn.example'] }));
    expect(h.adres.waarde).toBe('wisselend');
  });

  it('mobiel internet: gedeeld adres, van buiten niet per klant te zien', () => {
    const h = herkenAansluiting(inv({ ip: '62.140.1.1', rdap: rdap('ODIDO-MOBILE-CGN', 'Odido Netherlands') }));
    expect(h.soortAdres).toBe('mobiel');
    expect(h.provider.id).toBe('odido');
    expect(h.gedeeld).toMatchObject({ waarde: 'ja', zekerheid: 'vermoedelijk' });
    expect(kiesRoute(h).buiten).toBe('niet-per-klant');
  });

  it('VPN of cloud: geen kantooraansluiting, eerst opnieuw vanaf kantoor', () => {
    const h = herkenAansluiting(inv({ ip: '52.28.1.1', rdap: rdap('AMAZON-FRA', 'Amazon Data Services') }));
    expect(h.soortAdres).toBe('cloud');
    expect(kiesRoute(h)).toMatchObject({ buiten: 'geen', binnen: 'eerst-kantoor' });
    expect(omschrijving(h)).toContain('Amazon');
  });

  it('andere provider: aansluiting, router-route, vast/wisselend onbekend', () => {
    const h = herkenAansluiting(inv({ ip: '89.1.1.1', rdap: rdap('FREEDOM-NET', 'Freedom Internet B.V.'), ptr: ['cust-89-1-1-1.freedom.example'] }));
    expect(h.soortAdres).toBe('aansluiting');
    expect(h.adres.waarde).toBe('onbekend');
    expect(kiesRoute(h).binnen).toBe('router');
  });

  it('niets herkend: onbekend, eerlijk', () => {
    const h = herkenAansluiting(inv({ ip: '91.2.3.4', rdap: rdap('SOME-NET', 'Some Company') }));
    expect(h.soortAdres).toBe('onbekend');
    expect(h.adres.zekerheid).toBe('onbekend');
  });

  it('niet-openbare adressen en CGNAT', () => {
    expect(herkenAansluiting(inv({ ip: '192.168.1.5' })).soortAdres).toBe('niet-openbaar');
    const cg = herkenAansluiting(inv({ ip: '100.72.1.1' }));
    expect(cg.gedeeld).toMatchObject({ waarde: 'ja', zekerheid: 'zeker' });
    expect(isCgnat('100.127.255.255')).toBe(true);
    expect(isCgnat('100.128.0.1')).toBe(false);
    expect(normaalIp('::ffff:86.80.1.10')).toBe('86.80.1.10');
  });

  it('IPv6: route via het modem', () => {
    const h = herkenAansluiting(inv({ ip: '2a02:a400:1:2::1', asn: { nummer: 1136, naam: 'KPN' } }));
    expect(h.ipVersie).toBe(6);
    expect(kiesRoute(h).buiten).toBe('ipv6');
  });
});

describe('van binnen: modem en Connector', () => {
  it('modemkeuze per provider, KPN/Ziggo eerst in de routerbèta', () => {
    const kpn = modemKeuzesVoor('kpn');
    expect(kpn[0]!.label).toBe('KPN Box 12');
    expect(kpn.some((m) => m.id === 'weet-niet')).toBe(true);
    expect(kpn.some((m) => m.provider === 'ziggo')).toBe(false);
    expect(modemKeuzesVoor('ziggo').filter((m) => m.routerbeta === 1).length).toBe(3);
  });

  it('modem herkennen uit UPnP-gegevens', () => {
    expect(herkenModem('Sagemcom', 'F3896LG')?.id).toBe('ziggo-smartwifi');
    expect(herkenModem('AVM', 'FRITZ!Box 7590')?.id).toBe('fritzbox');
    expect(herkenModem('Onbekend', 'XYZ')).toBeNull();
  });

  it('extern adres modem = adres van de verbinding: sterk bewijs, zeker niet gedeeld', () => {
    const v = vergelijkBinnenBuiten('86.80.1.10', '::ffff:86.80.1.10');
    expect(v.bewijs).toBe('sterk');
    expect(v.gedeeld).toMatchObject({ waarde: 'nee', zekerheid: 'zeker' });
  });

  it('modem met CGNAT-adres: zeker gedeeld; privéadres: dubbele NAT', () => {
    expect(vergelijkBinnenBuiten('100.80.3.4', '62.140.1.1').gedeeld).toMatchObject({ waarde: 'ja', zekerheid: 'zeker' });
    expect(vergelijkBinnenBuiten('192.168.178.1', '86.80.1.10').dubbeleNat).toBe(true);
    expect(vergelijkBinnenBuiten('86.80.1.11', '86.80.1.10').bewijs).toBe('geen');
    expect(vergelijkBinnenBuiten(null, '86.80.1.10').bewijs).toBe('geen');
  });
});

const kpn = (): Herkenning => herkenAansluiting(inv({ asn: { nummer: 1136, naam: 'KPN' }, ptr: ['x.ftth.kpn.example'] }));
const nu = new Date('2026-12-01T10:00:00Z');

describe('bereikbaarheidscheck', () => {
  const basis = { vlagAan: true, bevestigdAt: new Date('2026-11-30T10:00:00Z'), herkenning: kpn(), laatsteCheck: null };

  it('alle regels: vlag, bevestiging, 7 dagen, eigen aansluiting, 24 uur', () => {
    expect(magBereikbaarheid(basis, nu).mag).toBe(true);
    expect(magBereikbaarheid({ ...basis, vlagAan: false }, nu).mag).toBe(false);
    expect(magBereikbaarheid({ ...basis, bevestigdAt: null }, nu).mag).toBe(false);
    expect(magBereikbaarheid({ ...basis, bevestigdAt: new Date('2026-11-23T09:00:00Z') }, nu).mag).toBe(false);
    expect(magBereikbaarheid({ ...basis, laatsteCheck: new Date('2026-12-01T01:00:00Z') }, nu).mag).toBe(false);
    const mobiel = herkenAansluiting(inv({ rdap: rdap('ODIDO-MOBILE') }));
    expect(magBereikbaarheid({ ...basis, herkenning: mobiel }, nu)).toMatchObject({ mag: false });
    const ziggo = herkenAansluiting(inv({ rdap: rdap('NL-NET', 'Onbekend'), ptr: ['cust-1.example'] }));
    expect(magBereikbaarheid({ ...basis, herkenning: ziggo }, nu).mag).toBe(false); // gedeeld onbekend
  });

  it('alleen poort 443 en 80, na elkaar; uitkomst stil/weigert/antwoordt', async () => {
    const gevraagd: number[] = [];
    const stil = await controleerBereikbaarheid('86.80.1.10', nu, async (_a, p) => (gevraagd.push(p), 'stil'));
    expect(gevraagd).toEqual([443, 80]);
    expect(stil.uitkomst).toBe('stil');
    expect((await controleerBereikbaarheid('86.80.1.10', nu, async () => 'weigert')).uitkomst).toBe('weigert');
    expect((await controleerBereikbaarheid('86.80.1.10', nu, async (_a, p) => (p === 443 ? 'open' : 'stil'))).uitkomst).toBe('antwoordt');
  });
});

describe('weergave: één getal, één zin, één knop', () => {
  const links = { buiten: '/o/x/shodan', binnen: '/o/x/koppelingen' };
  const basis = (p: Partial<WeergaveInvoer> = {}): WeergaveInvoer => ({
    bevestiging: { herkenning: kpn(), bevestigdAt: nu, geldig: true },
    buiten: null,
    binnen: null,
    bereikbaar: null,
    modemKeuze: null,
    links,
    ...p,
  });

  it('nog niet bevestigd: grijs, "?" en de knop "Dit is ons kantooradres"', () => {
    const w = weergave(basis({ bevestiging: null }));
    expect(w).toMatchObject({ getal: '?', stand: 'unk', knop: { label: 'Dit is ons kantooradres', href: 'bevestigen' } });
    expect(w.lagen.every((l) => l.stand === 'unk')).toBe(true);
  });

  it('verlopen bevestiging: opnieuw bevestigen', () => {
    const w = weergave(basis({ bevestiging: { herkenning: kpn(), bevestigdAt: nu, geldig: false } }));
    expect(w.knop.label).toBe('Bevestig opnieuw');
  });

  it('herkend, rest niet gecontroleerd: "1 van 3", nooit groen, knop modem uitlezen', () => {
    const w = weergave(basis());
    expect(w.getal).toBe('1 van 3');
    expect(w.stand).toBe('unk');
    expect(w.zin).toBe('KPN glasvezel, vermoedelijk vast adres.');
    expect(w.sub).toContain('niet dat het in orde is');
    expect(w.knop).toEqual({ label: 'Modem laten uitlezen', href: links.binnen });
  });

  it('van buiten niets gezien + binnen niets doorgezet: groen, 3 van 3, met "momentopname"', () => {
    const w = weergave(
      basis({ buiten: { status: 'niets-gezien', at: nu }, binnen: { bron: 'connector', merk: null, model: null, externAdres: kpn().ip, doorgezet: [], at: nu } }),
    );
    expect(w).toMatchObject({ getal: '3 van 3', stand: 'ok' });
    expect(w.sub).toContain('momentopname');
  });

  it('modem zet RDP door: rood getal = aantal deuren open', () => {
    const w = weergave(
      basis({
        binnen: { bron: 'routerkoppeling', merk: null, model: null, externAdres: null, doorgezet: [{ extern: 3389, protocol: 'TCP', naar: '192.168.2.10:3389', omschrijving: null }], at: nu },
      }),
    );
    expect(w).toMatchObject({ getal: '1', stand: 'crit', getalLabel: 'deur open' });
    expect(w.lagen.find((l) => l.key === 'binnen')!.tekst).toContain('extern bureaublad (RDP)');
  });

  it('VPN-adres: waarschuwing en opnieuw vanaf kantoor', () => {
    const vpn = herkenAansluiting(inv({ ip: '52.28.1.1', rdap: rdap('AMAZON-FRA') }));
    const w = weergave(basis({ bevestiging: { herkenning: vpn, bevestigdAt: nu, geldig: true } }));
    expect(w).toMatchObject({ stand: 'warn', knop: { href: 'bevestigen' } });
  });

  it('mobiel: van buiten "niet per klant te zien", telt niet als gecontroleerd', () => {
    const mob = herkenAansluiting(inv({ rdap: rdap('ODIDO-MOBILE') }));
    const w = weergave(basis({ bevestiging: { herkenning: mob, bevestigdAt: nu, geldig: true } }));
    expect(w.lagen.find((l) => l.key === 'buiten')!.status).toBe('Niet per klant te zien');
    expect(w.getal).toBe('1 van 3');
    expect(w.knop.label).toBe('Router koppelen');
  });

  it('bereikbaarheid: webpagina antwoordt = waarschuwing, nooit groen', () => {
    const w = weergave(basis({ bereikbaar: { at: nu.toISOString(), adres: kpn().ip, poorten: [{ poort: 443, antwoord: 'open' }, { poort: 80, antwoord: 'stil' }], uitkomst: 'antwoordt' } }));
    const b = w.lagen.find((l) => l.key === 'buiten')!;
    expect(b.stand).toBe('warn');
    expect(b.tekst).toContain('webpagina');
    expect(w.stand).toBe('warn');
  });

  it('modemkeuze van de klant komt terug in de tekst', () => {
    const w = weergave(basis({ modemKeuze: 'kpn-box-12' }));
    expect(w.lagen.find((l) => l.key === 'binnen')!.tekst).toContain('KPN Box 12');
  });
});
