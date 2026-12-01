import { existsSync } from 'node:fs';
import { beoordeelContrast, isSameOrSubdomain, type ContrastResultaat, type ContrastWaarneming } from '@qbicle/scanner';
import type { Browser, BrowserContext, LaunchOptions, Route } from 'playwright-core';
import { proxiedLaunchArgs, startEgressProxy, type EgressProxy } from './egress-proxy.ts';
import { isMainFrameNavigation, publicNetworkGuard, userAgent } from './visit.ts';

/**
 * Contrastmeting (WCAG 1.4.3) van één pagina in een echte headless browser.
 *
 * Eén bezoek, zelfde spelregels als de cookiecheck: alleen http(s), geen interne adressen (ook
 * niet via DNS-rebinding: al het verkeer gaat door de eigen uitgaande proxy), de pagina blijft op
 * het eigen domein, niets aanklikken, niet inloggen, vaste tijdslimieten. We lezen alleen kleuren
 * en lettergroottes; teksten bewaren we hooguit 60 tekens als voorbeeld.
 *
 * Wat we niet meten (eerlijk "onbekend"): tekst op een foto, video, canvas of kleurverloop.
 */

export interface ContrastOptions {
  browser?: Browser;
  launchOptions?: LaunchOptions;
  domain?: string;
  timeoutMs?: number;
  /** Wachten na laden, zodat lettertypes en stijlen er zijn. */
  settleMs?: number;
  maxRequests?: number;
  /** Maximaal aantal tekstelementen dat we meten. */
  maxElementen?: number;
  guard?: (url: URL) => Promise<string | undefined>;
  infoUrl?: string;
  /** Alleen voor tests (zoals bij de cookiecheck). */
  prepareContext?: (context: BrowserContext) => Promise<void>;
}

export interface ContrastMeting {
  url: string;
  geladen: boolean;
  fout?: string;
  resultaat: ContrastResultaat | null;
  durationMs: number;
}

/** Chromium uit QBICLE_CHROMIUM_PATH, anders de systeembrowser van Alpine/Debian, anders die van Playwright. */
export function chromiumPad(): string | undefined {
  const kandidaten = [process.env.QBICLE_CHROMIUM_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter((x): x is string => !!x);
  return kandidaten.find((p) => existsSync(p));
}

export async function meetContrast(url: string, opts: ContrastOptions = {}): Promise<ContrastMeting> {
  const start = Date.now();
  const target = new URL(url);
  const domain = (opts.domain ?? target.hostname).toLowerCase().replace(/^www\./, '');
  const guard = opts.guard ?? publicNetworkGuard();
  let browser = opts.browser;
  let own = false;
  let proxy: EgressProxy | undefined;
  if (!browser) {
    const { chromium } = await import('playwright-core');
    proxy = await startEgressProxy();
    try {
      browser = await chromium.launch({
        headless: true,
        executablePath: chromiumPad(),
        ...opts.launchOptions,
        proxy: { server: proxy.url },
        args: [...(opts.launchOptions?.args ?? []), ...proxiedLaunchArgs()],
      });
    } catch (e) {
      await proxy.close();
      throw e;
    }
    own = true;
  }
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const maxRequests = opts.maxRequests ?? 400;
  let context: BrowserContext | undefined;
  try {
    context = await browser.newContext({
      userAgent: userAgent(opts.infoUrl),
      locale: 'nl-NL',
      timezoneId: 'Europe/Amsterdam',
      viewport: { width: 1280, height: 900 },
      serviceWorkers: 'block',
      acceptDownloads: false,
      reducedMotion: 'reduce',
    });
    context.setDefaultTimeout(timeoutMs);
    if (opts.prepareContext) await opts.prepareContext(context);
    let n = 0;
    await context.route('**/*', async (route: Route) => {
      const req = route.request();
      let u: URL;
      try {
        u = new URL(req.url());
      } catch {
        return route.abort();
      }
      if (u.protocol === 'data:' || u.protocol === 'blob:') return route.fallback();
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return route.abort('blockedbyclient');
      if (++n > maxRequests) return route.abort('blockedbyclient');
      if (!isSameOrSubdomain(u.hostname.toLowerCase(), domain) && isMainFrameNavigation(req)) return route.abort('blockedbyclient');
      // Video's en geluid laden we niet: niet nodig voor kleuren, scheelt verkeer.
      if (req.resourceType() === 'media') return route.abort('blockedbyclient');
      return (await guard(u)) ? route.abort('blockedbyclient') : route.fallback();
    });
    const page = await context.newPage();
    const resp = await page.goto(target.href, { waitUntil: 'load', timeout: timeoutMs });
    if (!resp || resp.status() >= 400) {
      return { url: target.href, geladen: false, fout: `De pagina gaf status ${resp?.status() ?? 'onbekend'}.`, resultaat: null, durationMs: Date.now() - start };
    }
    await page.evaluate('document.fonts && document.fonts.ready').catch(() => undefined);
    await page.waitForTimeout(opts.settleMs ?? 1500);
    // Hele pagina in één beeld, zodat elementsFromPoint ook onderaan werkt (met een plafond).
    const hoogte = Number(await page.evaluate('Math.min(document.documentElement.scrollHeight, 12000)').catch(() => 900)) || 900;
    await page.setViewportSize({ width: 1280, height: Math.max(900, hoogte) });
    await page.waitForTimeout(200);
    const waarnemingen = (await page.evaluate(`(${MEET_JS})(${opts.maxElementen ?? 600})`)) as ContrastWaarneming[];
    return { url: target.href, geladen: true, resultaat: beoordeelContrast(waarnemingen), durationMs: Date.now() - start };
  } catch (e) {
    return { url: target.href, geladen: false, fout: e instanceof Error ? e.message.split('\n')[0] : String(e), resultaat: null, durationMs: Date.now() - start };
  } finally {
    await context?.close().catch(() => undefined);
    if (own) await browser.close();
    await proxy?.close();
  }
}

/**
 * Draait in de pagina. Per element met eigen zichtbare tekst: tekstkleur, lettergrootte en de
 * achtergrond onder het midden van de tekst. Kleuren gaan via een canvas naar rgba, zodat ook
 * moderne notaties (oklch, color-mix) kloppen.
 */
export const MEET_JS = String.raw`(max) => {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = (kleur) => {
    cx.clearRect(0, 0, 1, 1);
    cx.fillStyle = '#000';
    cx.fillStyle = kleur;
    cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    return { r: d[0], g: d[1], b: d[2], a: Math.round((d[3] / 255) * 1000) / 1000 };
  };
  const naam = (el) => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
    return (el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + cls.map((c) => '.' + c).join('')).slice(0, 60);
  };
  const OVER_BEELD = new Set(['IMG', 'VIDEO', 'CANVAS', 'PICTURE', 'IFRAME', 'svg', 'OBJECT', 'EMBED']);
  const uit = [];
  const gezien = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t && uit.length < max; t = walker.nextNode()) {
    const tekst = (t.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (tekst.length < 2 || !/[\p{L}\p{N}]/u.test(tekst)) continue;
    const el = t.parentElement;
    if (!el || gezien.has(el) || el.closest('script,style,noscript,template,svg,[aria-hidden="true"]')) continue;
    gezien.add(el);
    const cs = getComputedStyle(el);
    if (cs.visibility !== 'visible' || cs.display === 'none') continue;
    let opacity = 1;
    for (let p = el; p; p = p.parentElement) opacity *= Number(getComputedStyle(p).opacity);
    if (opacity < 0.1) continue;
    const range = document.createRange();
    range.selectNodeContents(t);
    const rect = range.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1 || rect.bottom < 0 || rect.right < 0 || rect.left > innerWidth || rect.top > innerHeight) continue;
    const fg = rgba(cs.color);
    fg.a = Math.round(fg.a * opacity * 1000) / 1000;
    // Achtergrond: alles onder het midden van de tekst, van boven naar onder.
    const lagen = [];
    let reden;
    const stapel = document.elementsFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    for (const e of stapel) {
      if (el.contains(e) && e !== el) continue;
      if (OVER_BEELD.has(e.tagName)) {
        reden = e.tagName === 'VIDEO' ? 'video' : 'afbeelding';
        break;
      }
      const s = getComputedStyle(e);
      if (s.backgroundImage && s.backgroundImage !== 'none') {
        reden = s.backgroundImage.includes('gradient') ? 'verloop' : 'afbeelding';
        break;
      }
      const bg = rgba(s.backgroundColor);
      if (bg.a > 0) lagen.push(bg);
      if (bg.a >= 1) break;
    }
    // Voorouders met een achtergrondafbeelding die buiten de stapel vielen (pointer-events: none).
    if (!reden) {
      for (let p = el; p; p = p.parentElement) {
        const b = getComputedStyle(p).backgroundImage;
        if (b && b !== 'none') {
          reden = b.includes('gradient') ? 'verloop' : 'afbeelding';
          break;
        }
      }
    }
    let achtergrond = null;
    if (!reden) {
      // Van onder naar boven over wit (de standaard van de browser) leggen.
      let c = { r: 255, g: 255, b: 255, a: 1 };
      for (const l of lagen.reverse()) c = { r: l.r * l.a + c.r * (1 - l.a), g: l.g * l.a + c.g * (1 - l.a), b: l.b * l.a + c.b * (1 - l.a), a: 1 };
      achtergrond = c;
    }
    uit.push({
      tekst: tekst.slice(0, 60),
      element: naam(el),
      voorgrond: fg,
      achtergrond,
      ...(reden ? { reden } : {}),
      px: parseFloat(cs.fontSize) || 16,
      vet: Number(cs.fontWeight) >= 700 || cs.fontWeight === 'bold',
    });
  }
  return uit;
}`;
