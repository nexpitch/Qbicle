/** @jsxImportSource hono/jsx */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { Layout } from '../src/layout.tsx';
import { ontwerpV08Aan } from '../src/ontwerp.ts';

/** Ontwerp v0.8 stap 1: alleen een stijllaag achter QBICLE_ONTWERP_V08, standaard uit (docs/ontwerp-v08.md). */
const css = readFileSync(new URL('../src/static/v08.css', import.meta.url), 'utf8');
const ORG = { id: 'org-1', name: 'Drukkerij Van Lier' };

describe('vlag QBICLE_ONTWERP_V08', () => {
  it('staat standaard uit', () => {
    expect(ontwerpV08Aan('org-1', {})).toBe(false);
    expect(ontwerpV08Aan('org-1', { QBICLE_ONTWERP_V08: 'uit' })).toBe(false);
  });
  it('aan geldt voor elke organisatie, maar niet buiten de klantomgeving', () => {
    expect(ontwerpV08Aan('org-1', { QBICLE_ONTWERP_V08: 'aan' })).toBe(true);
    expect(ontwerpV08Aan(undefined, { QBICLE_ONTWERP_V08: 'aan' })).toBe(false);
  });
  it('een lijst organisatie-id\'s is een bèta voor alleen die organisaties', () => {
    const env = { QBICLE_ONTWERP_V08: 'org-1, org-2' };
    expect(ontwerpV08Aan('org-2', env)).toBe(true);
    expect(ontwerpV08Aan('org-3', env)).toBe(false);
  });
});

describe('Layout laadt de laag alleen met de vlag', () => {
  const oud = process.env.QBICLE_ONTWERP_V08;
  afterEach(() => {
    if (oud === undefined) delete process.env.QBICLE_ONTWERP_V08;
    else process.env.QBICLE_ONTWERP_V08 = oud;
  });
  const html = (org?: typeof ORG) => String(<Layout title="Overzicht" user={{ email: 'a@b.nl' }} org={org}>x</Layout>);

  it('zonder vlag: geen v08.css en geen kenmerk op body', () => {
    delete process.env.QBICLE_ONTWERP_V08;
    const h = html(ORG);
    expect(h).not.toContain('/static/v08.css');
    expect(h).not.toContain('data-ontwerp');
  });
  it('met vlag: v08.css ná qbicle.css', () => {
    process.env.QBICLE_ONTWERP_V08 = 'aan';
    const h = html(ORG);
    expect(h).toContain('data-ontwerp="v08"');
    expect(h.indexOf('/static/v08.css')).toBeGreaterThan(h.indexOf('/static/qbicle.css'));
  });
  it('met vlag ook in het partnerportaal (stap 3)', () => {
    process.env.QBICLE_ONTWERP_V08 = 'aan';
    const h = String(<Layout title="Klanten" user={{ email: 'a@b.nl' }} partner={{ id: 'partner-1', name: 'Omgeving IT' }}>x</Layout>);
    expect(h).toContain('/static/v08.css');
  });
  it('met vlag maar zonder organisatie (openbare pagina): oude stijl', () => {
    process.env.QBICLE_ONTWERP_V08 = 'aan';
    expect(html()).not.toContain('/static/v08.css');
  });
});

describe('v08.css volgt de ontwerpregels', () => {
  it('uitgeschakeld en focus blijven zoals in qbicle.css: geen doorzichtige knoppen, geen aqua focusring', () => {
    expect(css).not.toMatch(/\.btn[^{]*\{[^}]*opacity/);
    expect(css).not.toMatch(/focus-visible[^{]*\{[^}]*aqua/);
  });
  it('de hoofdknop in de plaat heeft eigen staten met donkere tekst', () => {
    expect(css).toMatch(/\.stand a\.btn:hover[^{]*\{[^}]*color: var\(--q-nacht\)/);
  });
  it('elke statuskleur in de plaat heeft een eigen lichte tint (niet de kleur van het licht thema op donker)', () => {
    for (const lvl of ['crit', 'warn', 'ok', 'info']) expect(css).toContain(`.stand .ring-meter.lvl-${lvl} { stroke: var(--vp-`);
  });
  it('regels voor de plaat gelden alleen binnen .stand (raakt geen andere pagina\'s)', () => {
    const losse = css.split('\n').filter((r) => /^\s*\.(stand-|kerncijfers|ring|kpi-main|kpis)/.test(r));
    expect(losse).toEqual([]);
  });
});
