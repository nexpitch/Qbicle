import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setWpSnapshot, type WpSnapshot } from '../src/kennis/wordpress-org.ts';
import { bekendePlugin, WP_BEKENDE_PLUGINS } from '../src/kennis/wordpress-plugins.ts';
import { beoordeelSignalen, type WpSignalenIn } from '../src/wp-signalen.ts';
import { NOW } from './helpers.ts';

const SNAP = JSON.parse(readFileSync(new URL('./fixtures/wordpress-org-snapshot.json', import.meta.url), 'utf8')) as WpSnapshot;
beforeEach(() => setWpSnapshot(SNAP));
afterEach(() => setWpSnapshot(undefined));

const dagen = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const GOED: WpSignalenIn = {
  versie: 1,
  instellingen: { registratieOpen: false, standaardRol: 'subscriber', debugZichtbaar: false, bestandseditor: false, beheerders: 2, gebruikerAdmin: false },
  tweestap: { plugins: ['two-factor'], beheerders: 2, beheerdersMet: 2 },
  avg: { open: 0, ouderDan30Dagen: 0 },
  privacy: { ingesteld: true, gepubliceerd: true, bijgewerkt: dagen(100) },
  backup: { bronnen: [{ plugin: 'updraftplus', laatste: dagen(1), gelukt: true, extern: true }], bestanden: [{ plek: 'updraft', aantal: 4, openbaar: false }] },
};
const PLUGINS = [
  { slug: 'updraftplus', naam: 'UpdraftPlus', versie: '1.25.8', actief: true },
  { slug: 'two-factor', naam: 'Two Factor', versie: '0.13.0', actief: true },
  { slug: 'complianz-gdpr', naam: 'Complianz', versie: '7.4.2', actief: true },
];
const c = (s: WpSignalenIn | undefined, plugins = PLUGINS) => {
  const o = beoordeelSignalen(s, plugins, NOW);
  return Object.fromEntries(o.controles.map((x) => [x.id, x]));
};

describe('kennisbasis bekende WordPress-plug-ins', () => {
  it('unieke slugs, en risicovolle plug-ins hebben een reden', () => {
    expect(new Set(WP_BEKENDE_PLUGINS.map((p) => p.slug)).size).toBe(WP_BEKENDE_PLUGINS.length);
    expect(WP_BEKENDE_PLUGINS.filter((p) => p.categorie === 'risico').every((p) => p.risico)).toBe(true);
    expect(bekendePlugin('Complianz-GDPR')?.categorie).toBe('cookies');
  });
});

describe('zes controles via de plug-in', () => {
  it('alles in orde: 6 van 6, met herkende plug-ins', () => {
    const o = beoordeelSignalen(GOED, PLUGINS, NOW);
    expect(o.controles.map((x) => x.status)).toEqual(Array(6).fill('goed'));
    expect(o.inOrde).toBe(6);
    expect(o.herkend.map((h) => h.categorie)).toEqual(['back-up', 'tweestap', 'cookies']);
    expect(o.controles.find((x) => x.id === 'privacy')!.zin).toContain('Cookiemelding via Complianz');
  });

  it('zonder signalen (oude plug-in): alles niet gecontroleerd, niets in orde', () => {
    const o = beoordeelSignalen(undefined, PLUGINS, NOW);
    expect(o.controles.every((x) => x.status === 'niet-gecontroleerd')).toBe(true);
    expect(o.inOrde).toBe(0);
  });

  it('back-up openbaar te downloaden is een risico', () => {
    const r = c({ ...GOED, backup: { ...GOED.backup!, bestanden: [{ plek: 'ai1wm', aantal: 2, openbaar: true }] } }).backup!;
    expect(r.status).toBe('risico');
    expect(r.zin).toMatch(/Iedereen kan back-upbestanden/);
    expect(r.acties[0]!.tekst).toContain('All-in-One WP Migration');
  });

  it('geen back-upplug-in: niet gecontroleerd (hosting kan het doen), met vraag aan hosting', () => {
    const r = c({ ...GOED, backup: { bronnen: [], bestanden: [] } }).backup!;
    expect(r.status).toBe('niet-gecontroleerd');
    expect(r.acties[0]!.wie).toBe('jij');
  });

  it('oude back-up, alleen op de server, mislukt: aandacht', () => {
    expect(c({ ...GOED, backup: { bronnen: [{ plugin: 'updraftplus', laatste: dagen(45), gelukt: true, extern: true }], bestanden: [] } }).backup!.zin).toMatch(/45 dagen geleden/);
    expect(c({ ...GOED, backup: { bronnen: [{ plugin: 'all-in-one-wp-migration', laatste: dagen(2), extern: false }], bestanden: [] } }).backup!).toMatchObject({ status: 'aandacht', zin: expect.stringMatching(/bewaart back-ups alleen op deze server\. Of er ook een kopie elders is.*kunnen we niet zien/) });
    expect(c({ ...GOED, backup: { bronnen: [{ plugin: 'updraftplus', laatste: dagen(2), gelukt: false, extern: true }], bestanden: [] } }).backup!.zin).toMatch(/mislukt/);
    expect(c({ ...GOED, backup: { bronnen: [{ plugin: 'blogvault-real-time-backup', laatste: null, extern: null }], bestanden: [] } }).backup!.status).toBe('niet-gecontroleerd');
  });

  describe('back-up: alleen beweren wat de plug-in kan aantonen', () => {
    const bk = (bronnen: NonNullable<WpSignalenIn['backup']>['bronnen']) => c({ ...GOED, backup: { bronnen, bestanden: [] } }).backup!;
    const verboden = /geen back-up elders|geen kopie elders|staan alleen op dezelfde server|in orde/i;

    it('alleen lokaal zegt nooit dat er geen kopie elders is', () => {
      const r = bk([{ plugin: 'duplicator', laatste: dagen(12), extern: false }]);
      expect(r.status).toBe('aandacht');
      expect(r.zin).toBe('Laatste back-up 12 dagen geleden. Duplicator bewaart back-ups alleen op deze server. Of er ook een kopie elders is, bijvoorbeeld bij je hostingpartij, kunnen we niet zien.');
      expect(r.zin).not.toMatch(verboden);
      expect(r.acties[0]!.tekst).toMatch(/Ga na of er ook een kopie buiten deze server is/);
    });

    it('lokale plug-in naast een dienst die we niet kunnen lezen (Jetpack): geen uitspraak over de plek', () => {
      const r = bk([
        { plugin: 'duplicator', laatste: dagen(3), extern: false },
        { plugin: 'jetpack', laatste: null, extern: null },
      ]);
      expect(r.status).toBe('niet-gecontroleerd');
      expect(r.zin).toMatch(/Of er ook een kopie buiten de server staat, kunnen we niet zien/);
      expect(r.zin).not.toMatch(/alleen op deze server/);
    });

    it('extern ingesteld + gelukt: in orde, maar we zeggen "ingesteld", niet dat de kopie er staat', () => {
      const r = bk([{ plugin: 'updraftplus', laatste: dagen(1), gelukt: true, extern: true }]);
      expect(r.status).toBe('goed');
      expect(r.zin).toBe('Laatste back-up 1 dag geleden. UpdraftPlus is ingesteld om ook een kopie buiten de server te bewaren.');
    });

    it('extern ingesteld maar onbekend of het lukte (BackWPup): niet gecontroleerd', () => {
      const r = bk([{ plugin: 'backwpup', laatste: dagen(2), gelukt: null, extern: true }]);
      expect(r.status).toBe('niet-gecontroleerd');
      expect(r.zin).toMatch(/Of die back-up gelukt is, zien we niet/);
    });

    it('plek onbekend (Duplicator Pro): niet gecontroleerd, nooit in orde', () => {
      const r = bk([{ plugin: 'duplicator-pro', laatste: dagen(2), extern: null }]);
      expect(r.status).toBe('niet-gecontroleerd');
      expect(r.zin).toBe('Laatste back-up 2 dagen geleden. Of er ook een kopie buiten de server staat, kunnen we niet zien.');
    });

    it('alleen Jetpack zonder datum: we zeggen niet dat er back-ups via Jetpack zijn', () => {
      const r = bk([{ plugin: 'jetpack', laatste: null, extern: null }]);
      expect(r.status).toBe('niet-gecontroleerd');
      expect(r.zin).toMatch(/is geïnstalleerd\. Of daarmee back-ups worden gemaakt en wanneer de laatste was, kunnen we niet zien/);
    });

    it('mislukt noemt de bron van die uitspraak', () => {
      expect(bk([{ plugin: 'updraftplus', laatste: dagen(2), gelukt: false, extern: true }]).zin).toMatch(/volgens UpdraftPlus mislukt/);
    });
  });

  it('instellingen: open registratie als beheerder en openbaar debug.log zijn risico; overige aandacht', () => {
    const i = { ...GOED.instellingen!, registratieOpen: true, standaardRol: 'administrator', bestandseditor: true, beheerders: 6 };
    const r = c({ ...GOED, instellingen: i }).instellingen!;
    expect(r.status).toBe('risico');
    expect(r.zin).toMatch(/meteen beheerder.*En nog 2 punten/);
    expect(c({ ...GOED, backup: { ...GOED.backup!, bestanden: [{ plek: 'debug-log', aantal: 1, openbaar: true }] } }).instellingen!.zin).toMatch(/debug\.log/);
    expect(c({ ...GOED, instellingen: { ...GOED.instellingen!, gebruikerAdmin: true } }).instellingen!.status).toBe('aandacht');
    // Registratie open als abonnee (bijv. webwinkel) is geen punt.
    expect(c({ ...GOED, instellingen: { ...GOED.instellingen!, registratieOpen: true } }).instellingen!.status).toBe('goed');
  });

  it('tweestap: geen plug-in, deels, of niet te zien', () => {
    expect(c({ ...GOED, tweestap: { plugins: [], beheerders: 3, beheerdersMet: 0 } }).tweestap!).toMatchObject({ status: 'aandacht', zin: expect.stringMatching(/De 3 beheerders loggen in met alleen een wachtwoord/) });
    expect(c({ ...GOED, tweestap: { plugins: ['wp-2fa'], beheerders: 3, beheerdersMet: 1 } }).tweestap!.zin).toBe('2 van de 3 beheerders gebruiken geen tweestapsverificatie.');
    expect(c({ ...GOED, tweestap: { plugins: ['miniorange-2-factor-authentication'], beheerders: 3 } }).tweestap!.status).toBe('niet-gecontroleerd');
  });

  it('AVG-verzoeken ouder dan 30 dagen zijn een risico', () => {
    expect(c({ ...GOED, avg: { open: 2, ouderDan30Dagen: 1, oudste: dagen(41) } }).avg!).toMatchObject({ status: 'risico', zin: expect.stringMatching(/het oudste 41 dagen/) });
    expect(c({ ...GOED, avg: { open: 1, ouderDan30Dagen: 0 } }).avg!.status).toBe('aandacht');
  });

  it('privacyverklaring: ontbreekt, niet gepubliceerd of oud', () => {
    expect(c({ ...GOED, privacy: { ingesteld: false } }, []).privacy!).toMatchObject({ status: 'aandacht', zin: expect.stringMatching(/geen cookieplug-in/) });
    expect(c({ ...GOED, privacy: { ingesteld: true, gepubliceerd: false } }).privacy!.status).toBe('aandacht');
    expect(c({ ...GOED, privacy: { ingesteld: true, gepubliceerd: true, bijgewerkt: dagen(900) } }).privacy!.zin).toMatch(/niet bijgewerkt/);
  });

  it('risicovolle plug-in aan is risico, uit is aandacht (verwijderen)', () => {
    const fm = { slug: 'wp-file-manager', naam: 'WP File Manager', versie: '8.0.2', actief: true };
    expect(c(GOED, [...PLUGINS, fm]).plugins!).toMatchObject({ status: 'risico', zin: expect.stringMatching(/WP File Manager staat aan/) });
    expect(c(GOED, [...PLUGINS, { ...fm, actief: false }]).plugins!).toMatchObject({ status: 'aandacht', acties: [{ tekst: 'Verwijder WP File Manager.' }] });
  });
});
