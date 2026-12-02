import { createPublicKey } from 'node:crypto';
import type { Net } from '../net.ts';
import type { Check, CheckContext, DkimExtra, FindingDraft } from '../types.ts';
import { mailTarget, measuredOnNote } from './maildomain.ts';

/**
 * Bekende DKIM-selectors van veelgebruikte mailproviders.
 * DKIM-selectors zijn niet op te vragen; we kunnen alleen raden.
 * Niets gevonden betekent daarom "onbekend", nooit "ontbreekt".
 */
export const DKIM_SELECTORS = [
  'selector1', // Microsoft 365
  'selector2', // Microsoft 365
  'google', // Google Workspace
  'default',
  'dkim',
  'mail',
  'k1', // Mailchimp / Mandrill
  'k2',
  's1', // SendGrid
  's2',
  'mxvault',
  'zoho', // Zoho
  'zmail',
  'protonmail', // Proton
  'protonmail2',
  'protonmail3',
  'mailjet', // Mailjet
  'smtp',
  'key1',
  'hs1', // HubSpot
  'hs2',
  'zendesk1', // Zendesk
  'zendesk2',
  'fm1', // Fastmail
  'fm2',
  'fm3',
  'mandrill', // Mandrill (Mailchimp Transactional)
  'cm', // Campaign Monitor
  'krs', // Mailgun
  'mailo', // Mailgun
  'brevo1', // Brevo
  'brevo2',
];

/** Een selector zoals een klant hem invult: "s1", "s1._domainkey.x.nl" of "s=s1" uit een mailkop. */
export function normaliseerSelector(input: string): string | null {
  let s = input.trim().toLowerCase();
  s = s.replace(/^s=/, '').replace(/;.*$/, '').trim();
  const i = s.indexOf('._domainkey');
  if (i >= 0) s = s.slice(0, i);
  // Labels van letters, cijfers, - en _ ; punten mogen (selector kan uit meerdere labels bestaan).
  if (!/^[a-z0-9_](?:[a-z0-9_-]{0,62})(?:\.[a-z0-9_](?:[a-z0-9_-]{0,62}))*$/.test(s) || s.length > 100) return null;
  return s;
}

/** Sterkte van een RSA-sleutel in bits; null als het geen (leesbare) RSA-sleutel is. */
export function dkimSleutelBits(rec: string): number | null {
  const k = /(?:^|;)\s*k=([a-z0-9]+)/i.exec(rec)?.[1]?.toLowerCase() ?? 'rsa';
  if (k !== 'rsa') return null;
  const p = /(?:^|;)\s*p=([A-Za-z0-9+/=\s]+)/.exec(rec)?.[1]?.replace(/\s+/g, '');
  if (!p) return null;
  try {
    const key = createPublicKey({ key: Buffer.from(p, 'base64'), format: 'der', type: 'spki' });
    return key.asymmetricKeyDetails?.modulusLength ?? null;
  } catch {
    return null;
  }
}

/** Naam die niet kan bestaan: geeft die ook een "sleutel", dan is er een wildcard-record. */
const WILDCARD_PROBE = 'qbicle-bestaat-niet-7f3a';

/** Een echt DKIM-record: v=DKIM1, of een p= met een sleutel. Geen DMARC- of SPF-tekst uit een wildcard. */
export function isDkimRecord(txt: string): boolean {
  const t = txt.trim();
  if (/^v=(dmarc1|spf1)\b/i.test(t)) return false;
  return /(^|;)\s*v=dkim1\s*(;|$)/i.test(t) || /(^|;)\s*p=[A-Za-z0-9+/=]{16,}/.test(t);
}

export type DkimBron = 'bekend' | 'rapport' | 'opgegeven';

export interface DkimSleutel {
  selector: string;
  revoked: boolean;
  /** Waar we deze naam vandaan hadden: onze lijst, de DMARC-rapporten of de klant zelf. */
  bron: DkimBron;
  /** Sterkte van de RSA-sleutel; null = geen RSA of niet te lezen. */
  bits: number | null;
}

export interface DkimProbe {
  tried: number;
  found: DkimSleutel[];
  active: DkimSleutel[];
  failures: number;
  wildcard: boolean;
  /** Namen van de klant of uit de rapporten die we ook probeerden, met wat we vonden. */
  extra: { selector: string; bron: DkimBron; gevonden: boolean }[];
}

/** Hooguit zoveel extra namen per domein: de rapporten komen van buiten. */
export const MAX_EXTRA_SELECTORS = 20;

export async function probeDkim(net: Net, domain: string, extra: DkimExtra[] = []): Promise<DkimProbe> {
  const found: (DkimSleutel & { rec: string })[] = [];
  let failures = 0;
  const bronVan = new Map<string, DkimBron>(DKIM_SELECTORS.map((s) => [s, 'bekend' as DkimBron]));
  for (const e of extra.slice(0, MAX_EXTRA_SELECTORS)) {
    const sel = normaliseerSelector(e.selector);
    if (sel && !bronVan.has(sel)) bronVan.set(sel, e.bron);
    else if (sel && e.bron === 'opgegeven') bronVan.set(sel, 'opgegeven');
  }
  const wildcardRec = await net
    .resolveTxt(`${WILDCARD_PROBE}._domainkey.${domain}`)
    .then((t) => t.find(isDkimRecord) ?? null)
    .catch(() => null);
  await Promise.all(
    [...bronVan.keys()].map(async (selector) => {
      try {
        const txt = await net.resolveTxt(`${selector}._domainkey.${domain}`);
        const rec = txt.find(isDkimRecord);
        if (rec && rec !== wildcardRec) {
          const revoked = /(^|;)\s*p=\s*(;|$)/i.test(rec);
          found.push({ selector, revoked, rec, bron: bronVan.get(selector)!, bits: revoked ? null : dkimSleutelBits(rec) });
        }
      } catch {
        failures += 1;
      }
    }),
  );
  found.sort((a, b) => a.selector.localeCompare(b.selector));
  const list = found.map(({ selector, revoked, bron, bits }) => ({ selector, revoked, bron, bits }));
  const extraLijst = [...bronVan.entries()]
    .filter(([, b]) => b !== 'bekend')
    .map(([selector, bron]) => ({ selector, bron, gevonden: list.some((f) => f.selector === selector && !f.revoked) }));
  return { tried: bronVan.size, found: list, active: list.filter((f) => !f.revoked), failures, wildcard: wildcardRec !== null, extra: extraLijst };
}

/** DKIM-meting binnen een scan: één keer per naam, met de extra namen van de klant en uit de rapporten. */
export function dkimVan(ctx: Pick<CheckContext, 'net' | 'memo' | 'dkimExtra'>, name: string): Promise<DkimProbe> {
  return ctx.memo(`dkim:${name}`, async () => {
    const extra = ctx.dkimExtra ? await ctx.dkimExtra(name).catch(() => []) : [];
    return probeDkim(ctx.net, name, extra);
  });
}

/** Onder deze sterkte is een DKIM-sleutel te kraken (RFC 8301: minimaal 1024, liever 2048). */
export const DKIM_MIN_BITS = 1024;

export const dkimCheck: Check = {
  key: 'mail.dkim',
  level: 0,
  group: 'e-mail',
  appliesTo: 'domein',
  title: 'DKIM: digitale handtekening onder je mail',
  async run(ctx) {
    const target = await mailTarget(ctx);
    const probe = await dkimVan(ctx, target.name);
    const evidence = { measuredOn: target.name, tried: probe.tried, found: probe.found, failures: probe.failures, wildcard: probe.wildcard, extra: probe.extra };
    const note = measuredOnNote(ctx.domain, target);

    if (probe.active.length > 0) {
      const zwak = probe.active.filter((f) => f.bits !== null && f.bits < DKIM_MIN_BITS);
      const findings: FindingDraft[] = zwak.map((f) => ({
        key: 'dkim.weak_key',
        certainty: 'vastgesteld',
        discriminator: f.selector,
        title: 'De digitale handtekening onder je mail is te zwak',
        detail: `De DKIM-sleutel "${f.selector}" van ${target.name} is maar ${f.bits} bits. Zo'n korte sleutel is te kraken, en dan kan iemand mail ondertekenen alsof die echt van jullie komt. Laat je mailpartij een nieuwe sleutel van 2048 bits maken.`,
      }));
      const namen = probe.active.map((f) => f.selector + (f.bron === 'opgegeven' ? ' (door jullie opgegeven)' : f.bron === 'rapport' ? ' (uit de DMARC-rapporten)' : '')).join(', ');
      if (findings.length) return { outcome: 'finding', evidence, findings };
      return { outcome: 'ok', evidence, message: `DKIM-sleutel gevonden (${namen}).${note}` };
    }
    const opgegeven = probe.extra.filter((e) => e.bron === 'opgegeven');
    return {
      outcome: 'unknown',
      evidence,
      message:
        (opgegeven.length
          ? `Ook onder de naam die jullie opgaven (${opgegeven.map((e) => e.selector).join(', ')}) staat geen DKIM-sleutel. Controleer de spelling, of vraag je mailpartij welke naam ze gebruiken.`
          : 'We vonden geen DKIM-sleutel bij de bekende namen van grote mailproviders. Dat betekent niet dat DKIM ontbreekt. Weet je de naam (selector)? Vul hem in, dan controleren we hem.') +
        note,
    };
  },
};
