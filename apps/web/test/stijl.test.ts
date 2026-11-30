import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Leesbaarheid van knoppen (bug 30-11): de algemene linkregel `a:hover` kleurde de tekst van
 * <a class="btn"> Petrol op een Petrol-knop. Deze test houdt de afspraken uit docs/designsysteem.md vast.
 */
const css = readFileSync(new URL('../src/static/qbicle.css', import.meta.url), 'utf8');
const cockpit = readFileSync(new URL('../../cockpit/src/static/cockpit.css', import.meta.url), 'utf8');

describe('knop- en linkstaten', () => {
  it('de algemene link-hover raakt geen knoppen', () => {
    expect(css).not.toMatch(/^a:hover\s*\{/m);
    expect(css).toContain(':where(a:not(.btn)):hover');
  });

  it('a.btn heeft eigen hover-, actief- en focuskleuren', () => {
    expect(css).toMatch(/a\.btn:hover[^{]*\{[^}]*color: var\(--btn-fg-hover\)/);
    expect(css).toMatch(/a\.btn\.secondary:hover[^{]*\{[^}]*color: var\(--btn2-fg-hover\)/);
  });

  it('uitgeschakelde knoppen zijn niet doorzichtig (wit op half Petrol haalt geen 4,5:1)', () => {
    expect(css).toMatch(/\.btn:disabled[^{]*\{[^}]*opacity: 1/);
    expect(cockpit).not.toMatch(/\.btn:disabled\s*\{[^}]*opacity/);
  });

  it('focusring is nergens aqua', () => {
    expect(cockpit).not.toMatch(/:focus-visible\s*\{[^}]*--aqua/);
    expect(css).toMatch(/\.tabs label:has\(input:focus-visible\)[^{]*\{[^}]*var\(--petrol\)/);
  });
});
