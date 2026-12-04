/** @jsxImportSource hono/jsx */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { WebsitePlatform } from '@qbicle/platform';
import { KritiekVraag, PlatformVraag } from '../src/pages/dashboard.tsx';

/**
 * Erik 3-12: "Klopt" stond naast de vraag en "Klopt niet" los op een regel eronder. Vraag en
 * antwoorden horen bij elkaar op één regel, rustig onder de hoofdknop (docs/designsysteem.md, Keuzevraag).
 */
const wp: WebsitePlatform = {
  status: 'herkend',
  naam: 'WordPress',
  zekerheid: 'zeker',
  beheer: null,
  extra: null,
  bron: null,
  updates: 'WordPress moet je zelf bijwerken.',
};
const html = (el: unknown) => String(el);
const css = readFileSync(new URL('../src/static/qbicle.css', import.meta.url), 'utf8');

describe('keuzevraag "Klopt dat?"', () => {
  it('zet de vraag en beide knoppen in één rij, de keuzelijst eronder', () => {
    const h = html(<PlatformVraag w={wp} keuze={null} api="/api/x" terug="/o/1" />);
    const rij = /<form class="keuzevraag-rij"[\s\S]*?<\/form>/.exec(h)?.[0] ?? '';
    expect(rij).toContain('Deze site draait op WordPress. Klopt dat?');
    expect(rij).toMatch(/<span class="keuzevraag-knoppen">[\s\S]*>\s*Klopt\s*<\/button>[\s\S]*>\s*Klopt niet\s*<\/summary>[\s\S]*<\/span>/);
    expect(rij).not.toContain('<select');
    expect(h).toMatch(/<\/form><div class="keuzevraag-lijst" id="platform-lijst">[\s\S]*<select/);
  });

  it('gebruikt kleine secundaire knoppen, nooit de hoofdknop', () => {
    const h = html(<PlatformVraag w={wp} keuze={null} api="/api/x" terug="/o/1" />) + html(<KritiekVraag k={{ aan: false, reden: null, klant: null }} api="/api/k" terug="/o/1" />);
    const knoppen = h.match(/class="btn[^"]*"/g) ?? [];
    expect(knoppen.length).toBeGreaterThan(0);
    for (const k of knoppen) expect(k).toContain('btn secondary keuzeknop');
  });

  it('bedrijfskritisch: vraag en knop in dezelfde rij', () => {
    const h = html(<KritiekVraag k={{ aan: false, reden: null, klant: null }} api="/api/k" terug="/o/1" />);
    expect(h).toMatch(/class="keuzevraag keuzevraag-rij kritiek-vraag"[\s\S]*keuzevraag-tekst[\s\S]*keuzevraag-knoppen[\s\S]*Ja, we draaien hierop/);
  });

  it('de lijst bij "Klopt niet" staat dicht tot je erop klikt en maakt de kaart niet breder', () => {
    expect(css).toMatch(/\.keuzevraag-lijst \{ display: none; \}/);
    expect(css).toMatch(/\.keuzevraag:has\(\.keuzevraag-meer\[open\]\) \.keuzevraag-lijst \{ display: block; \}/);
    expect(css).toMatch(/\.keuzevraag select \{[^}]*min-width: 0/);
  });
});
