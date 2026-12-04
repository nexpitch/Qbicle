import { describe, expect, it } from 'vitest';
import { maakPlan, type AfzenderStand } from '@qbicle/dmarc';
import { dmarcKaart } from '../src/dmarckaart.ts';

const ONS = 'dmarc-abc@rapport.qbicle.nl';
const nu = new Date('2026-12-20T12:00:00Z');
const dagen = (n: number) => new Date(nu.getTime() - n * 86_400_000);
const afzender = (naam: string, aantal: number, geslaagd: number, oordeel: AfzenderStand['oordeel'] = null, soort: AfzenderStand['soort'] = 'nieuwsbrief'): AfzenderStand => ({
  sleutel: naam.toLowerCase(), naam, soort, bekend: true, aantal, geslaagd, oordeel, eerstGezien: dagen(20), instellen: null,
});

function kaart(record: string, eerste: Date | null, afz: AfzenderStand[] = [], aantalRapporteurs = 2, volgendeStapAan = true, laatsteRapport: Date | null = eerste ? dagen(1) : null, adresSinds: Date | null = dagen(2)) {
  const plan = maakPlan({ domein: 'bakkerij.nl', dns: { status: 'ok', records: [record] }, onsAdres: ONS, eersteRapport: eerste, beleidSinds: null, afzenders: afz, nu });
  return dmarcKaart({ domein: 'bakkerij.nl', plan, aantalRapporteurs, volgendeStapAan, laatsteRapport, adresSinds, nu, afzenders: afz.map((a) => ({ naam: a.naam, soort: a.soort, status: a.geslaagd / a.aantal >= 0.98 ? 'in_orde' : a.oordeel === 'van_ons' ? 'instellen' : 'vraag' })) });
}

/** Wat de klant leest: geen vaktermen (Erik 4-12-2026). */
const JARGON = /DMARC|SPF|DKIM|rapport|TXT|quarantine|reject|p=/i;

describe('DMARC-kaart in gewone taal', () => {
  it('rapporten komen nog niet bij ons: laat Qbicle meekijken, beleid blijft gelijk', () => {
    const k = kaart('v=DMARC1; p=none; rua=mailto:jan@bakkerij.nl', null)!;
    expect(k.soort).toBe('meekijken-aanzetten');
    expect(k.record!.waarde).toBe(`v=DMARC1; p=none; rua=mailto:jan@bakkerij.nl,mailto:${ONS}`);
    expect(`${k.titel} ${k.zin}`).not.toMatch(JARGON);
    // Zonder de volgende stap: geen belofte die nooit komt.
    const uit = kaart('v=DMARC1; p=none; rua=mailto:jan@bakkerij.nl', null, [], 2, false)!;
    expect(uit.soort).toBe('meekijken-aanzetten');
    expect(uit.zin).not.toMatch(/strenger/);
    expect(`${uit.titel} ${uit.zin}`).not.toMatch(JARGON);
  });

  it('net begonnen: wij kijken mee, ter info, zonder knop of record', () => {
    const k = kaart(`v=DMARC1; p=none; rua=mailto:${ONS}`, dagen(5), [afzender('Mailchimp', 100, 100)])!;
    expect(k).toMatchObject({ soort: 'wacht', info: true, record: null, naarPagina: false });
    expect(k.zin).toBe('Over 9 dagen laten we weten of de volgende stap veilig kan.');
    expect(`${k.titel} ${k.zin}`).not.toMatch(JARGON);
  });

  it('zonder "kan veilig" geen "wij kijken mee": geen belofte van een bericht dat nooit komt', () => {
    expect(kaart(`v=DMARC1; p=none; rua=mailto:${ONS}`, dagen(5), [afzender('Mailchimp', 100, 100)], 2, false)).toBeNull();
  });

  it('nog geen gegevens binnen: wachten, nooit "in orde"', () => {
    const k = kaart(`v=DMARC1; p=none; rua=mailto:${ONS}`, null)!;
    expect(k.soort).toBe('wacht');
    expect(k.zin).toMatch(/eerste gegevens/);
  });

  it('afzender die niet goed door de controle komt: één neutrale vraag zonder merknaam, met knop naar de pagina', () => {
    // De naam kan uit een mislukte handtekening van nepmail komen: nooit "Gebruiken jullie Mailchimp?".
    const k = kaart(`v=DMARC1; p=none; rua=mailto:${ONS}`, dagen(20), [afzender('Mailchimp', 100, 60)])!;
    expect(k).toMatchObject({ soort: 'vraag', naarPagina: true, info: false });
    expect(`${k.titel} ${k.zin}`).not.toContain('Mailchimp');
    expect(k.zin).toMatch(/voordoet als jullie/);
  });

  it('eigen dienst nog niet goed: laat instellen, geen volgende stap', () => {
    const k = kaart(`v=DMARC1; p=none; rua=mailto:${ONS}`, dagen(20), [afzender('Mailchimp', 100, 60, 'van_ons')])!;
    expect(k).toMatchObject({ soort: 'instellen', record: null, forWho: 'it-partner' });
  });

  it('14 dagen alles goed: de volgende stap kan veilig, met het hele record', () => {
    const k = kaart(`v=DMARC1; p=none; rua=mailto:${ONS}`, dagen(20), [afzender('Microsoft 365', 500, 500), afzender('Exact', 40, 40)])!;
    expect(k).toMatchObject({ soort: 'kan', naar: 2, titel: 'Zet nepmail uit naam van bakkerij.nl in de spam' });
    expect(k.record!.waarde).toBe(`v=DMARC1; p=quarantine; rua=mailto:${ONS}`);
    expect(k.zin).toMatch(/20 dagen meegekeken/);
    expect(`${k.titel} ${k.zin}`).not.toMatch(JARGON);
  });

  it('rapporten van maar één partij (kunnen nagemaakt zijn): nog geen "kan veilig"', () => {
    const k = kaart(`v=DMARC1; p=none; rua=mailto:${ONS}`, dagen(20), [afzender('Microsoft 365', 500, 500)], 1)!;
    expect(k).toMatchObject({ soort: 'wacht', record: null });
    expect(k.zin).toMatch(/tweede mailpartij/);
  });

  it('onbekende server: nooit bij zijn zelfgekozen naam, en niet blind laten instellen', () => {
    const v = kaart(`v=DMARC1; p=none; rua=mailto:${ONS}`, dagen(20), [afzender('exact-facturen.nl', 100, 0, null, 'onbekend')])!;
    expect(v.soort).toBe('vraag');
    expect(`${v.titel} ${v.zin}`).not.toContain('exact-facturen.nl');
    expect(v.zin).toMatch(/voordoet als jullie/);
    const i = kaart(`v=DMARC1; p=none; rua=mailto:${ONS}`, dagen(20), [afzender('exact-facturen.nl', 100, 0, 'van_ons', 'onbekend')])!;
    expect(i).toMatchObject({ soort: 'instellen', titel: 'Laat een onbekende server voor bakkerij.nl nakijken' });
    expect(i.zin).not.toContain('exact-facturen.nl');
  });

  it('net op quarantine, nog geen rapport onder dat beleid: wachten, niet meteen "weigeren"', () => {
    const k = kaart(`v=DMARC1; p=quarantine; rua=mailto:${ONS}`, dagen(30), [afzender('Microsoft 365', 500, 500)])!;
    expect(k).toMatchObject({ soort: 'wacht', record: null });
    expect(k.zin).toBe('Over 14 dagen laten we weten of de volgende stap veilig kan.');
  });

  it('"kan veilig" staat uit (standaard): bij alles klopt de gewone kaart', () => {
    expect(kaart(`v=DMARC1; p=none; rua=mailto:${ONS}`, dagen(20), [afzender('Microsoft 365', 500, 500)], 2, false)).toBeNull();
  });

  it('er komt niets binnen (adres ouder dan een week, geen recente rapporten): niet "wij kijken mee"', () => {
    expect(kaart(`v=DMARC1; p=none; rua=mailto:${ONS}`, null, [], 0, true, null, dagen(14))).toBeNull();
    expect(kaart(`v=DMARC1; p=none; rua=mailto:${ONS}`, dagen(20), [afzender('Microsoft 365', 500, 500)], 1, true, dagen(10), dagen(30))).toBeNull();
  });

  it('weken wachten zonder voortgang: terug naar de gewone uitleg', () => {
    expect(kaart(`v=DMARC1; p=none; rua=mailto:${ONS}`, dagen(60), [afzender('Microsoft 365', 500, 500)], 1)).toBeNull();
  });

  it('volledig beschermd of niet gecontroleerd: geen kaart', () => {
    expect(kaart(`v=DMARC1; p=reject; rua=mailto:${ONS}`, dagen(30), [afzender('Microsoft 365', 10, 10)])).toBeNull();
    const plan = maakPlan({ domein: 'bakkerij.nl', dns: { status: 'mislukt' }, onsAdres: ONS, eersteRapport: null, beleidSinds: null, afzenders: [], nu });
    expect(dmarcKaart({ domein: 'bakkerij.nl', plan, afzenders: [] })).toBeNull();
  });
});

describe('vergrendeling van de rapportcontrole', () => {
  it('opengaan kan pas als dmarc_afzender bijhoudt wat uit gecontroleerde rapporten komt', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const { join } = await import('node:path');
    const slot = readFileSync(join(import.meta.dirname, '../src/rapportcontrole-slot.ts'), 'utf8');
    const open = !/liveGetest:\s*false/.test(slot);
    const mig = join(import.meta.dirname, '../../../db/migrations');
    const herkomst = readdirSync(mig).some((f) => /ALTER TABLE dmarc_afzender[\s\S]*gecontroleerd/i.test(readFileSync(join(mig, f), 'utf8')));
    // Blokkerend punt in docs/mail-namens-jou.md: naam en "nieuwe afzender" alleen uit gecontroleerde rapporten.
    if (open) expect(herkomst, 'eerst een herkomstkolom op dmarc_afzender (bijv. gecontroleerd_sinds)').toBe(true);
  });

  it('staat in de broncode uit, staat niet in de index, en geen code buiten de tests zet hem om', async () => {
    const { readFileSync, readdirSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = join(import.meta.dirname, '../src');
    expect(readFileSync(join(src, 'rapportcontrole-slot.ts'), 'utf8')).toContain('export const rapportControle: { readonly liveGetest: boolean } = Object.freeze({ liveGetest: false });');
    expect(readFileSync(join(src, 'index.ts'), 'utf8')).not.toContain('rapportcontrole-slot');
    const { rapportControle } = await import('../src/rapportcontrole-slot.ts');
    expect(Object.isFrozen(rapportControle)).toBe(true);
    expect(() => Object.assign(rapportControle, { liveGetest: true })).toThrow();
    expect(rapportControle.liveGetest).toBe(false);
    // Hele repo: apps, packages en scripts, behalve tests en node_modules.
    const wortel = join(import.meta.dirname, '../../..');
    const overslaan = new Set(['node_modules', 'test', 'tests', '.git', 'dist', 'build', 'coverage']);
    const fout: string[] = [];
    const loop = (dir: string) => {
      for (const naam of readdirSync(dir)) {
        if (overslaan.has(naam)) continue;
        const pad = join(dir, naam);
        if (statSync(pad).isDirectory()) loop(pad);
        else if (/\.(ts|tsx|js|mjs)$/.test(naam) && !pad.endsWith('rapportcontrole-slot.ts')) {
          const tekst = readFileSync(pad, 'utf8');
          // Elk gebruik telt, niet alleen "liveGetest =": ook Object.assign, ['liveGetest'] of een
          // import van het slot. Alleen dmarc.ts mag het slot lezen, op precies één plek.
          if (pad.endsWith(join('platform', 'src', 'dmarc.ts'))) {
            // Alleen de import en lezen in de vorm "!rapportControle.liveGetest)"; niets anders.
            const rest = tekst.replace("import { rapportControle } from './rapportcontrole-slot.ts';", '').split('!rapportControle.liveGetest)').join('');
            if (!tekst.includes('if (!rapportControle.liveGetest) return null;') || /liveGetest|\brapportControle\b(?!Id)/.test(rest)) fout.push(pad);
          } else if (/liveGetest|rapportcontrole-slot|\brapportControle\b(?!Id)/.test(tekst)) fout.push(pad);
        }
      }
    };
    for (const d of ['apps', 'packages', 'scripts']) loop(join(wortel, d));
    expect(fout).toEqual([]);
  });
});

describe('From-kopregel streng lezen voor de rapportcontrole', () => {
  it('alleen één echt adres, geen adres in de weergavenaam', async () => {
    const { strengAdres } = await import('../src/dmarc.ts');
    expect(strengAdres('noreply-dmarc-support@google.com')).toBe('noreply-dmarc-support@google.com');
    expect(strengAdres('<noreply-dmarc-support@google.com>')).toBe('noreply-dmarc-support@google.com');
    expect(strengAdres('Google <Noreply-DMARC-Support@google.com>')).toBe('noreply-dmarc-support@google.com');
    expect(strengAdres('"DMARC Aggregate Report" <dmarcreport@microsoft.com>')).toBe('dmarcreport@microsoft.com');
    // Google Drive-variant uit de review: adres in de weergavenaam telt niet.
    expect(strengAdres('"<noreply-dmarc-support@google.com> (via Google Drive)" <drive-shares-dm-noreply@google.com>')).toBeNull();
    expect(strengAdres('noreply-dmarc-support@google.com <drive-shares-dm-noreply@google.com>')).toBeNull();
    expect(strengAdres('a@google.com, noreply-dmarc-support@google.com')).toBeNull();
    expect(strengAdres('Google (x) <noreply-dmarc-support@google.com>')).toBeNull();
    expect(strengAdres('<a@b.nl> <noreply-dmarc-support@google.com>')).toBeNull();
  });
});
