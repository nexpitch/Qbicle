import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setWpSnapshot, type WpSnapshot } from '../src/kennis/wordpress-org.ts';
import { beoordeelInventaris, wpInventarisUit, type WpInventaris } from '../src/wp-inventaris.ts';
import { NOW } from './helpers.ts';

const SNAP = JSON.parse(readFileSync(new URL('./fixtures/wordpress-org-snapshot.json', import.meta.url), 'utf8')) as WpSnapshot;
beforeEach(() => setWpSnapshot(SNAP));
afterEach(() => setWpSnapshot(undefined));

const INV: WpInventaris = {
  versie: 1,
  site: 'https://www.voorbeeld.example',
  wordpress: '6.8.2',
  php: '7.4.33',
  database: { soort: 'MariaDB', versie: '10.6.20' },
  autoUpdatesKern: false,
  plugins: [
    { slug: 'woocommerce', naam: 'WooCommerce', versie: '9.8.5', actief: true },
    { slug: 'contact-form-7', naam: 'Contact Form 7', versie: '6.1.3', actief: true },
    { slug: 'elementor-pro', naam: 'Elementor Pro', versie: '3.30.0', actief: true, update: '3.33.0' },
    { slug: 'galerij', naam: 'Galerij', versie: '1.2.0', actief: false },
  ],
  themas: [{ slug: 'astra', naam: 'Astra', versie: '4.11.15', actief: true }],
  lekken: [{ soort: 'plugin', slug: 'galerij', id: 'X-1', titel: 'Uploaden zonder inloggen', opgelostIn: '1.2.4', bron: { name: 'test', url: 'https://example.org' } }],
};

describe('overzicht van de WordPress-plug-in', () => {
  let w: ReturnType<typeof beoordeelInventaris>;
  beforeEach(() => {
    w = beoordeelInventaris(INV, NOW);
  });
  const r = (naam: string) => w.regels.find((x) => x.naam === naam)!;

  it('per onderdeel: veilig of niet, en of er een update nodig is', () => {
    expect(r('WooCommerce')).toMatchObject({ veilig: 'geen-bekend-lek', update: 'nodig', naar: '10.3.5', wie: 'webbouwer' });
    expect(r('Contact Form 7')).toMatchObject({ update: 'actueel' });
    // Betaalde plug-in: de update die WordPress zelf klaar heeft staan.
    expect(r('Elementor Pro')).toMatchObject({ update: 'nodig', naar: '3.33.0' });
    // Lek: de versie waarin het is opgelost is de update.
    expect(r('Galerij')).toMatchObject({ veilig: 'lek', actief: false, update: 'nodig', naar: '1.2.4' });
    expect(r('Astra').update).toBe('actueel');
  });

  it('WordPress en PHP tegen endoflife.date', () => {
    expect(r('WordPress')).toMatchObject({ update: 'nodig', naar: '6.8.13' });
    expect(r('PHP')).toMatchObject({ update: 'einde', wie: 'hosting' });
  });

  it('noodzakelijke updates: lek en einde ondersteuning eerst, in gewone taal', () => {
    expect(w.nodig[0]).toMatchObject({ ernst: 'hoog', tekst: expect.stringMatching(/^Verwijder Galerij \(staat uit\)/) });
    expect(w.nodig[1]).toMatchObject({ ernst: 'hoog', wie: 'hosting', tekst: expect.stringMatching(/^Laat je hostingpartij PHP 7\.4\.33 bijwerken/) });
    expect(w.nodig.map((n) => n.tekst)).toContain('Werk 2 plug-ins bij: WooCommerce 9.8.5 → 10.3.5, Elementor Pro 3.30.0 → 3.33.0.');
    expect(w.nodig.map((n) => n.tekst)).toContain('Werk WordPress bij van 6.8.2 naar 6.8.13.');
    expect(w.nodig.some((n) => n.tekst.includes('Contact Form 7'))).toBe(false);
    expect(w.aantal).toEqual({ plugins: 4, uit: 1, themas: 1 });
  });

  it('server via de plug-in: Ubuntu-pakketten niet als achterstand, verborgen versie eerlijk', () => {
    const v = beoordeelInventaris({ ...INV, server: { webserver: 'nginx', webserverVersie: '1.18.0', os: 'ubuntu', osVersie: '22.04', openssl: '3.0.2' } }, NOW);
    const ng = v.regels.find((x) => x.soort === 'webserver')!;
    expect(ng).toMatchObject({ key: 'nginx', versie: '1.18.0', update: 'onbekend', wie: 'hosting' });
    expect(ng.uitleg).toMatch(/Pakket van Ubuntu/);
    expect(v.regels.find((x) => x.soort === 'besturingssysteem')).toMatchObject({ key: 'ubuntu', versie: '22.04', update: 'actueel' });
    expect(v.nodig.some((n) => /nginx/i.test(n.tekst))).toBe(false);
    const verborgen = beoordeelInventaris({ ...INV, server: { webserver: 'nginx' } }, NOW).regels.find((x) => x.soort === 'webserver')!;
    expect(verborgen).toMatchObject({ versie: '', update: 'onbekend' });
    expect(verborgen.uitleg).toMatch(/Ook de plug-in ziet de versie niet/);
  });

  it('leest alleen een geldige vorm', () => {
    expect(wpInventarisUit(INV)).not.toBeNull();
    expect(wpInventarisUit({ versie: 2 })).toBeNull();
  });
});

describe('server via de plug-in: alleen wat gemeten is, en bij wie het ligt', () => {
  const regel = (server: WpInventaris['server'], soort: string) => beoordeelInventaris({ ...INV, server }, NOW).regels.find((x) => x.soort === soort);

  it('gedeelde hosting: geen /etc/os-release, wel soort en kernel -> "beheert je hoster", geen gok naar de distributie', () => {
    const os = regel({ osFamilie: 'linux', kernel: '4.18.0-553.el8_10.x86_64' }, 'besturingssysteem')!;
    expect(os).toMatchObject({ naam: 'Linux', versie: '', update: 'onbekend', beheer: 'hoster', wie: 'hosting' });
    expect(os.uitleg).toContain('kernel 4.18.0-553.el8_10.x86_64');
    expect(os.uitleg).toContain('Vraag je hoster');
    expect(os.uitleg).not.toMatch(/Red Hat|AlmaLinux|in orde/);
  });

  it('webserver zonder versie: niet te beoordelen, beheert je hoster, telt niet als noodzakelijke update', () => {
    const w = beoordeelInventaris({ ...INV, server: { webserver: 'nginx' } }, NOW);
    expect(w.regels.find((x) => x.soort === 'webserver')).toMatchObject({ naam: 'nginx', versie: '', update: 'onbekend', beheer: 'hoster' });
    expect(w.nodig.some((n) => /nginx/i.test(n.tekst))).toBe(false);
  });

  it('webserver mét versie (nginx geeft hem via PHP-FPM vaak toch door): gewoon beoordelen', () => {
    expect(regel({ webserver: 'nginx', webserverVersie: '1.18.0' }, 'webserver')).toMatchObject({ versie: '1.18.0', update: 'einde' });
    expect(regel({ webserver: 'nginx', webserverVersie: '1.18.0' }, 'webserver')!.beheer).toBeUndefined();
  });

  it('beheerde WordPress-hosting wordt genoemd; zonder osFamilie (oude plug-in) geen regel voor het besturingssysteem', () => {
    expect(regel({ osFamilie: 'linux', hosting: 'kinsta' }, 'besturingssysteem')!.uitleg).toMatch(/^Je website draait bij Kinsta/);
    expect(regel({ webserver: 'nginx' }, 'besturingssysteem')).toBeUndefined();
  });
});
