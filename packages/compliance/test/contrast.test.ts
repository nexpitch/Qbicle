import { afterAll, describe, expect, it } from 'vitest';
import { chromium, type Browser } from 'playwright-core';
import { meetContrast } from '../src/contrast.ts';

/** Echte headless Chromium tegen lokale pagina's; zonder browser overgeslagen (CI: QBICLE_REQUIRE_BROWSER=1). */
let browser: Browser | undefined;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.QBICLE_CHROMIUM_PATH || undefined });
} catch (e) {
  if (process.env.QBICLE_REQUIRE_BROWSER === '1') throw e;
}
afterAll(async () => browser?.close());

const PAGINA = `<!doctype html><html lang="nl"><head><style>
body { font: 16px sans-serif; background: #fff; color: #222; }
.licht { color: #aaaaaa; }
.kop { font-size: 32px; color: #888888; }
.donker { background: #1a1a1a; color: #555555; padding: 8px; }
.held { background: linear-gradient(#000, #333); color: #eee; padding: 20px; }
.foto { position: relative; height: 120px; }
.foto img { position: absolute; inset: 0; width: 100%; height: 100%; }
.foto p { position: relative; color: #fff; }
.weg { display: none; color: #eee; }
.half { color: rgba(0,0,0,0.25); }
</style></head><body>
<p>Gewone tekst die goed leesbaar is.</p>
<p class="licht">Lichtgrijze tekst op wit.</p>
<p class="licht">Nog een lichtgrijze regel.</p>
<h1 class="kop">Grote grijze kop</h1>
<div class="donker">Donkergrijs op zwart</div>
<div class="held">Tekst op een verloop</div>
<div class="foto"><img src="/foto.png" alt=""><p>Tekst op een foto</p></div>
<p class="weg">Verborgen tekst telt niet</p>
<p class="half">Halfdoorzichtige tekst</p>
</body></html>`;

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

describe.skipIf(!browser)('contrastmeting in een echte browser', () => {
  it('meet tekst tegen de echte achtergrond, met kleurvoorstel; foto en verloop onbekend', async () => {
    const m = await meetContrast('http://contrast.test/', {
      browser,
      settleMs: 100,
      guard: async () => undefined,
      prepareContext: async (ctx) => {
        await ctx.route('**/*', (route) => {
          const u = new URL(route.request().url());
          if (u.pathname === '/foto.png') return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
          return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGINA });
        });
      },
    });
    expect(m.geladen).toBe(true);
    const r = m.resultaat!;
    expect(r.onbekend).toBe(2); // verloop en foto
    expect(r.gemeten).toBe(6);
    const paren = r.fouten.map((f) => `${f.voorgrond} op ${f.achtergrond}`);
    expect(paren).toContain('#aaaaaa op #ffffff');
    expect(paren).toContain('#555555 op #1a1a1a');
    expect(paren).toContain('#bfbfbf op #ffffff'); // 25% zwart over wit
    // Grote kop #888 = 3,54:1: genoeg voor grote tekst.
    expect(paren).not.toContain('#888888 op #ffffff');
    const licht = r.fouten.find((f) => f.voorgrond === '#aaaaaa')!;
    expect(licht.aantal).toBe(2);
    expect(licht.voorbeelden[0]).toMatchObject({ tekst: 'Lichtgrijze tekst op wit.', element: 'p.licht' });
    expect(licht.voorstel).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('pagina die niet laadt: geen resultaat, nooit "in orde"', async () => {
    const m = await meetContrast('http://kapot.test/', {
      browser,
      guard: async () => undefined,
      prepareContext: async (ctx) => {
        await ctx.route('**/*', (route) => route.fulfill({ status: 500, body: 'fout' }));
      },
    });
    expect(m.geladen).toBe(false);
    expect(m.resultaat).toBeNull();
  });

  it('interne adressen worden tegengehouden', async () => {
    const m = await meetContrast('http://intern.test/', { browser, guard: async () => 'intern of gereserveerd adres', timeoutMs: 5000 });
    expect(m.geladen).toBe(false);
  });
});
