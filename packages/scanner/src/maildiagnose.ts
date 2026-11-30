import { getServers, promises as dnsp } from 'node:dns';
import { mxCheck } from './checks/mx.ts';
import { normalizeDomain, organizationalDomain } from './domain.ts';
import type { Net } from './net.ts';

/**
 * Diagnose "wat ziet de container van je mail?" (30-11, bug nexpitch.com).
 * Vraagt de MX op drie manieren op, zodat zichtbaar is waar het misgaat:
 * 1. de resolver van de container zelf (Docker),
 * 2. zoals de scanner het doet (met terugval op een publieke resolver),
 * 3. via DNS-over-HTTPS (Cloudflare), los van de DNS van de container.
 * Daarna de uitkomst van de controle "Mailservers (MX)" zoals in het dashboard.
 */
export async function mailDiagnose(input: string, net: Net, dohUrl = 'https://cloudflare-dns.com/dns-query'): Promise<string> {
  const domain = normalizeDomain(input);
  const org = organizationalDomain(domain);
  const lines: string[] = [`Maildiagnose voor ${domain}${org !== domain ? ` (hoofddomein ${org})` : ''}`, ''];
  lines.push(`DNS-servers van deze container: ${getServers().join(', ') || '(geen)'}`, '');

  const fmt = (mx: { exchange: string; priority: number }[]) =>
    mx.length ? mx.sort((a, b) => a.priority - b.priority).map((m) => `${m.priority} ${m.exchange || '.'}`).join(', ') : '(geen MX)';
  const fout = (e: unknown) => `MISLUKT: ${(e as { code?: string }).code ?? ''} ${(e as Error).message ?? e}`.trim();

  const r = new dnsp.Resolver({ timeout: 5000, tries: 1 });
  try {
    lines.push(`1. Container-resolver      MX ${org}: ${fmt(await r.resolveMx(org))}`);
  } catch (e) {
    lines.push(`1. Container-resolver      MX ${org}: ${fout(e)}`);
  }
  try {
    lines.push(`2. Zoals de scanner        MX ${org}: ${fmt(await net.resolveMx(org))}`);
  } catch (e) {
    lines.push(`2. Zoals de scanner        MX ${org}: ${fout(e)}`);
  }
  try {
    const u = new URL(dohUrl);
    u.searchParams.set('name', org);
    u.searchParams.set('type', 'MX');
    const res = await fetch(u, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(8000) });
    const j = (await res.json()) as { Status: number; Answer?: { type: number; data: string }[] };
    const mx = (j.Answer ?? []).filter((a) => a.type === 15).map((a) => a.data).join(', ');
    lines.push(`3. DNS-over-HTTPS          MX ${org}: ${mx || `(geen MX, status ${j.Status})`}`);
  } catch (e) {
    lines.push(`3. DNS-over-HTTPS          MX ${org}: ${fout(e)}`);
  }
  try {
    const spf = (await net.resolveTxt(org)).filter((t) => /^v=spf1/i.test(t));
    lines.push(`   SPF ${org}: ${spf.join(' | ') || '(geen)'}`);
  } catch (e) {
    lines.push(`   SPF ${org}: ${fout(e)}`);
  }

  const cache = new Map<string, Promise<unknown>>();
  const memo = <T>(k: string, fn: () => Promise<T>) => {
    if (!cache.has(k)) cache.set(k, fn());
    return cache.get(k) as Promise<T>;
  };
  const out = await mxCheck.run({ domain, orgDomain: org, asset: { type: 'domein', value: domain, source: 'opgegeven', visibility: 'primair' }, net, now: new Date(), memo });
  const wat = { ok: 'GEVONDEN', not_applicable: 'GEEN MAILSERVERS', unknown: 'KON NIET CONTROLEREN', error: 'FOUT', finding: 'BEVINDING' }[out.outcome];
  lines.push('', `Uitkomst controle "Mailservers (MX)": ${wat}`, `  ${out.message ?? ''}`);
  if (out.outcome === 'ok') lines.push('', 'Dit is goed. Zie je in de klantomgeving nog "niet gecontroleerd", start dan een nieuwe scan van het domein.');
  if (out.outcome === 'unknown') lines.push('', 'De DNS in de container werkt niet goed. Stuur deze uitvoer naar Claude.');
  return lines.join('\n');
}
