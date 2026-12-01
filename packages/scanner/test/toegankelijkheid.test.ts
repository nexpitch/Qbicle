import { describe, expect, it } from 'vitest';
import { toegankelijkheidCheck } from '../src/checks/toegankelijkheid.ts';
import { beoordeelToegankelijkheid, toegankelijkheidTelling, type ToegankelijkheidRapport } from '../src/toegankelijkheid.ts';
import { fakeNet, healthyConfig } from './fake-net.ts';
import { ctxFor, website } from './helpers.ts';

const D = 'voorbeeld.nl';
const opts = { website: `https://${D}`, pagina: `https://${D}/` };
const punt = (r: ToegankelijkheidRapport, key: string) => r.punten.find((p) => p.key === key)!;

const GOED = `<!doctype html><html lang="nl"><head><title>Bakkerij De Korst</title>
<meta name="viewport" content="width=device-width, initial-scale=1"></head><body>
<header><a href="/"><img src="/logo.svg" alt="Bakkerij De Korst"></a>
<nav><a href="/brood">Brood</a> <a href="/contact">Contact</a></nav>
<button aria-label="Zoeken"><svg aria-hidden="true"></svg></button></header>
<main><h1>Vers brood, elke dag</h1><p>Wij bakken elke ochtend vers brood met ambachtelijke ingrediënten uit de regio.</p>
<img src="/deco.png" alt="">
<h2>Openingstijden</h2><p>Maandag tot zaterdag van 7 tot 18 uur.</p>
<h3>Feestdagen</h3><p>Op feestdagen zijn we gesloten.</p>
<h2>Nieuwsbrief</h2>
<form><label for="mail">E-mailadres</label><input id="mail" type="email" name="email">
<label>Naam <input type="text" name="naam"></label><input type="hidden" name="t" value="x"><button type="submit">Aanmelden</button></form>
<iframe src="https://www.youtube.com/embed/x" title="Video over ons brood"></iframe>
</main><footer><a href="/toegankelijkheid">Toegankelijkheid</a></footer></body></html>`;

const SLECHT = `<!doctype html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"></head><body>
<div class="logo"><img src="/img/logo.png?v=3"></div>
<a href="https://www.linkedin.com/company/x"><i class="icon-linkedin"></i></a>
<button><span class="icon-search"></span></button>
<h2>Welkom bij ons bedrijf</h2><p>Wij zijn een installatiebedrijf uit Utrecht met dertig jaar ervaring in duurzame techniek.</p>
<h4>Diensten</h4><img src="/img/team.jpg"><img src="/img/pand.jpg" alt="Ons pand">
<form><input type="text" name="naam" placeholder="Uw naam"><input type="email" name="email" placeholder="E-mail"><textarea name="bericht"></textarea>
<input type="submit" value="Verstuur"></form>
<iframe src="https://maps.google.com/x"></iframe>
<h3></h3>
</body></html>`;

describe('beoordeelToegankelijkheid', () => {
  it('een nette pagina: alles in orde behalve contrast, dat eerlijk niet gecontroleerd is', () => {
    const r = beoordeelToegankelijkheid(GOED, opts);
    expect(r.beoordeeld).toBe(true);
    const fout = r.punten.filter((p) => p.stand === 'aandacht').map((p) => p.key);
    expect(fout).toEqual([]);
    expect(punt(r, 'contrast').stand).toBe('niet');
    expect(r.verklaring).toEqual({ gevonden: true, url: `https://${D}/toegankelijkheid` });
    expect(toegankelijkheidTelling(r)).toEqual({ aandacht: 0, ok: 9, niet: 1 });
  });

  it('een slordige pagina: elke soort probleem apart, met voorbeelden zonder ingevulde gegevens', () => {
    const r = beoordeelToegankelijkheid(SLECHT, opts);
    expect(r.beoordeeld).toBe(true);
    expect(punt(r, 'taal').stand).toBe('aandacht');
    expect(punt(r, 'titel').stand).toBe('aandacht');
    const img = punt(r, 'afbeeldingen');
    expect(img.stand).toBe('aandacht');
    expect(img.aantal).toBe(2);
    expect(img.voorbeelden).toEqual(['logo.png', 'team.jpg']);
    const kop = punt(r, 'koppen');
    expect(kop.stand).toBe('aandacht');
    expect(kop.zin).toContain('geen hoofdkop');
    expect(kop.voorbeelden).toEqual(['h2 → h4']);
    expect(kop.zin).toContain('1 lege kop');
    const form = punt(r, 'formulieren');
    expect(form.aantal).toBe(3); // placeholder telt niet als naam; submit hoeft geen label
    expect(form.voorbeelden).toEqual(['naam', 'email', 'bericht']);
    expect(punt(r, 'links').aantal).toBe(2);
    expect(punt(r, 'zoomen').stand).toBe('aandacht');
    expect(punt(r, 'iframes').voorbeelden).toEqual(['maps.google.com']);
    expect(punt(r, 'verklaring').stand).toBe('aandacht');
    expect(toegankelijkheidTelling(r).aandacht).toBe(9);
  });

  it('herkent het logo van het landelijke register met de status', () => {
    const html = GOED.replace(
      '<a href="/toegankelijkheid">Toegankelijkheid</a>',
      '<a href="https://www.toegankelijkheidsverklaring.nl/register/12345"><img src="https://www.toegankelijkheidsverklaring.nl/files/B.svg" alt="Status toegankelijkheidsverklaring: voldoet gedeeltelijk"></a>',
    );
    const r = beoordeelToegankelijkheid(html, opts);
    expect(r.verklaring).toMatchObject({ gevonden: true, status: 'B' });
    expect(punt(r, 'verklaring').zin).toContain('status B');
  });

  it('verborgen elementen en versiering tellen niet mee', () => {
    const html = GOED.replace('</main>', '<div hidden><img src="/x.png"><input name="verborgen"></div><img src="/spacer.gif" role="presentation"></main>');
    const r = beoordeelToegankelijkheid(html, opts);
    expect(punt(r, 'afbeeldingen').stand).toBe('ok');
    expect(punt(r, 'formulieren').stand).toBe('ok');
  });

  it('een pagina die pas in de browser wordt opgebouwd: niet beoordeeld, niet "in orde"', () => {
    const r = beoordeelToegankelijkheid('<!doctype html><html lang="nl"><head><title>App</title></head><body><div id="root"></div><script src="/app.js"></script></body></html>', opts);
    expect(r.beoordeeld).toBe(false);
    expect(r.reden).toContain('in de browser');
    expect(r.punten).toEqual([]);
    expect(toegankelijkheidTelling(r)).toEqual({ aandacht: 0, ok: 0, niet: 0 });
  });

  it('afgekapte pagina zonder link: verklaring niet gecontroleerd in plaats van ontbrekend', () => {
    const r = beoordeelToegankelijkheid(SLECHT, { ...opts, afgekapt: true });
    expect(punt(r, 'verklaring').stand).toBe('niet');
  });

  it('Engelse link naar een accessibility statement telt ook', () => {
    const r = beoordeelToegankelijkheid(GOED.replace('<a href="/toegankelijkheid">Toegankelijkheid</a>', '<a href="/en/accessibility-statement">Accessibility</a>'), opts);
    expect(r.verklaring.gevonden).toBe(true);
  });
});

describe('toegankelijkheidCheck', () => {
  function site(body: string, headers: Record<string, string> = { 'content-type': 'text/html; charset=utf-8' }) {
    const cfg = healthyConfig(D);
    cfg.http![`https://${D}/`] = { headers, body, setCookies: [] };
    return ctxFor(fakeNet(cfg), D, website(D));
  }

  it('geeft geen bevindingen voor de urgentiescore, wel het rapport als bewijs', async () => {
    const out = await toegankelijkheidCheck.run(site(SLECHT));
    expect(out.outcome).toBe('ok');
    expect(out.findings ?? []).toEqual([]);
    const r = out.evidence!.toegankelijkheid as ToegankelijkheidRapport;
    expect(r.website).toBe(`https://${D}`);
    expect(out.message).toContain('Telt niet mee in de urgentiescore');
  });

  it('lege app-pagina: onbekend, met uitleg', async () => {
    const out = await toegankelijkheidCheck.run(site('<html><body><div id="app"></div></body></html>'));
    expect(out.outcome).toBe('unknown');
    expect(out.message).toContain('in de browser');
  });

  it('geen webpagina: onbekend', async () => {
    const out = await toegankelijkheidCheck.run(site('{}', { 'content-type': 'application/json' }));
    expect(out.outcome).toBe('unknown');
  });
});
