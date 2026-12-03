import { describe, expect, it } from 'vitest';
import { DD_PUNTEN } from '../src/dealchecklist.ts';
import {
  beoordeelApplicatie,
  beoordeelVolwassenheid,
  beoordeelVragenlijst,
  leesVragenlijst,
  schatIntegratie,
  VRAGEN,
  type Applicatie,
} from '../src/dealvragenlijst.ts';

const app = (x: Partial<Applicatie>): Applicatie => ({
  naam: 'Klantportaal',
  soort: 'maatwerk',
  kritisch: true,
  eigendom: 'bedrijf',
  gemaaktDoor: 'intern',
  kenners: 3,
  documentatie: 'goed',
  laatsteUpdate: 'kwartaal',
  dataExport: true,
  overdraagbaar: true,
  opzegMaanden: null,
  ...x,
});

describe('vragenlijst Qbicle Audit', () => {
  it('elke vraag heeft "weet ik niet", unieke ids en verwijst naar een bestaand DD-punt', () => {
    expect(new Set(VRAGEN.map((v) => v.id)).size).toBe(VRAGEN.length);
    const dd = new Set(DD_PUNTEN.map((p) => p.id));
    for (const v of VRAGEN) {
      expect(v.opties.some((o) => o.niveau === null)).toBe(true);
      if (v.ddPunt) expect(dd.has(v.ddPunt)).toBe(true);
    }
  });

  it('maatwerk: bezit, last of onbekend', () => {
    expect(beoordeelApplicatie(app({})).oordeel).toBe('bezit');
    expect(beoordeelApplicatie(app({ eigendom: 'leverancier' })).oordeel).toBe('last');
    expect(beoordeelApplicatie(app({ kenners: 1 })).oordeel).toBe('last');
    expect(beoordeelApplicatie(app({ documentatie: 'geen', laatsteUpdate: 'langer' })).oordeel).toBe('last');
    expect(beoordeelApplicatie(app({ documentatie: 'deels' })).oordeel).toBe('aandacht');
    expect(beoordeelApplicatie(app({ eigendom: null, kenners: null })).oordeel).toBe('onbekend');
  });

  it('standaardsoftware: standaard, of aandacht als gegevens niet te exporteren zijn', () => {
    expect(beoordeelApplicatie(app({ soort: 'saas', eigendom: null, kenners: null })).oordeel).toBe('standaard');
    expect(beoordeelApplicatie(app({ soort: 'saas', dataExport: false })).oordeel).toBe('aandacht');
  });

  it('volwassenheid: te weinig antwoorden = geen score; "weet ik niet" telt niet', () => {
    const leeg = beoordeelVolwassenheid({}, { heeftMaatwerk: false, scan: null });
    expect(leeg.niveau).toBeNull();
    const weetNiet = Object.fromEntries(VRAGEN.map((v) => [v.id, 'weet-niet']));
    expect(beoordeelVolwassenheid(weetNiet, { heeftMaatwerk: true, scan: null }).niveau).toBeNull();
  });

  it('volwassenheid: zwakste schakel telt, en de scan weegt zwaarder dan een claim', () => {
    const hoog: Record<string, string> = {};
    for (const v of VRAGEN) {
      const beste = [...v.opties].filter((o) => o.niveau !== null).sort((a, b) => b.niveau! - a.niveau!)[0]!;
      hoog[v.id] = beste.waarde;
    }
    const zonderScan = beoordeelVolwassenheid(hoog, { heeftMaatwerk: false, scan: null });
    expect(zonderScan.niveau).toBeGreaterThanOrEqual(4);
    const metScan = beoordeelVolwassenheid(hoog, { heeftMaatwerk: false, scan: { softwareAchter: true, mailNaTeMaken: false, geenMeldpunt: false } });
    expect(metScan.tegenstrijdigheden).toHaveLength(1);
    expect(metScan.domeinen.find((d) => d.domein === 'beheer')!.niveau).toBe(2);
    expect(metScan.niveau).toBe(2);
    // Zonder maatwerk geen onderwerp "eigen softwareontwikkeling".
    expect(zonderScan.domeinen.some((d) => d.domein === 'ontwikkeling')).toBe(false);
  });

  it('integratie: volledig met maatwerk-last duurt het langst; zonder plan geen totaal', () => {
    const last = beoordeelApplicatie(app({ kenners: 1 }));
    const vol = schatIntegratie({ ambitie: 'volledig', kantoor: 'microsoft365', kernsystemen: 'Exact' }, { medewerkers: 30, kantoor: 'google', eigenServers: true }, [last], { domeinHouderOnbekend: true });
    expect(vol.totaalWeken).toEqual({ laag: 26, hoog: 52 });
    expect(vol.fases[0]!.let_op.join(' ')).toContain('houder');
    expect(vol.fases.some((f) => f.let_op.join(' ').includes('eigen servers'))).toBe(true);
    const zelfde = schatIntegratie({ ambitie: 'deels', kantoor: 'microsoft365', kernsystemen: null }, { medewerkers: 30, kantoor: 'microsoft365', eigenServers: false }, [], { domeinHouderOnbekend: false });
    expect(zelfde.totaalWeken).toEqual({ laag: 4, hoog: 8 });
    const geen = schatIntegratie({ ambitie: null, kantoor: null, kernsystemen: null }, { medewerkers: null, kantoor: null, eigenServers: null }, [], { domeinHouderOnbekend: false });
    expect(geen.totaalWeken).toBeNull();
    expect(geen.onbekend.length).toBeGreaterThan(0);
  });

  it('formulier: onbekende velden en ongeldige waarden vallen weg', () => {
    const v = leesVragenlijst({
      'beheer-updates': 'vaste-afspraak',
      'backup-waar': 'hack',
      onzin: 'x',
      app_1_naam: '  Klantportaal  ',
      app_1_soort: 'maatwerk',
      app_1_kenners: '-3',
      app_2_naam: '',
      medewerkers: '25',
    });
    expect(v.antwoorden).toEqual({ 'beheer-updates': 'vaste-afspraak' });
    expect(v.apps).toHaveLength(1);
    expect(v.apps[0]!.naam).toBe('Klantportaal');
    expect(v.apps[0]!.kenners).toBeNull();
    expect(v.verkoper.medewerkers).toBe(25);
  });

  it('beantwoorde vragen markeren DD-punten, "weet ik niet" niet', () => {
    const u = beoordeelVragenlijst(
      leesVragenlijst({ 'inc-verzekering': 'ja', 'backup-test': 'weet-niet' }),
      { ambitie: null, kantoor: null, kernsystemen: null },
      { scan: null, domeinHouderOnbekend: false, ingediendOp: null },
    );
    expect(u.beantwoordePunten).toContain('verzekering');
    expect(u.beantwoordePunten).not.toContain('continuiteit');
  });
});
