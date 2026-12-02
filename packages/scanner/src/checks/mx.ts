import type { Check } from '../types.ts';
import { mailProfile, mailTarget, measuredOnNote } from './maildomain.ts';

/**
 * Maildienst herkennen aan de mailservers (MX). Alleen de grote diensten die we
 * via een koppeling kunnen controleren; de rest is "een andere maildienst".
 */
export interface MailProvider {
  id: 'google-workspace' | 'microsoft365' | 'anders';
  naam: string;
}

const PROVIDERS: { id: MailProvider['id']; naam: string; mx: RegExp }[] = [
  { id: 'google-workspace', naam: 'Google Workspace', mx: /(^|\.)(google|googlemail)\.com$/ },
  { id: 'microsoft365', naam: 'Microsoft 365', mx: /(^|\.)(mail\.protection\.outlook\.com|outlook\.com|office365\.us|mail\.protection\.partner\.outlook\.cn)$/ },
];

export function mailProviderFor(mxHosts: string[]): MailProvider | null {
  const hosts = mxHosts.map((h) => h.toLowerCase().replace(/\.$/, '')).filter(Boolean);
  if (!hosts.length) return null;
  for (const p of PROVIDERS) if (hosts.some((h) => p.mx.test(h))) return { id: p.id, naam: p.naam };
  return { id: 'anders', naam: 'een andere maildienst' };
}

export interface MxRecord {
  host: string;
  priority: number | null;
}

/** Eén maildienst van een domein, met de MX-records die erbij horen. */
export interface MailGroep {
  /** Id van de dienst (google-workspace, microsoft365) of het hoofddomein van de server (secureserver.net). */
  key: string;
  naam: string;
  records: MxRecord[];
}

/** Hoofddomein van een server: mailstore1.secureserver.net -> secureserver.net. */
function serverBasis(host: string): string {
  const delen = host.split('.').filter(Boolean);
  const kort = /^(co|com|org|net|ac|gov)$/.test(delen[delen.length - 2] ?? '') && delen.length > 2;
  return delen.slice(kort ? -3 : -2).join('.');
}

/**
 * MX-records gegroepeerd per maildienst (30-11, Erik: vijf Google-records zijn
 * één mailomgeving, geen vijf losse assets). Alleen echt verschillende diensten
 * (bijv. Google plus een oude server bij een hoster) worden aparte groepen.
 */
export function mailGroepen(records: MxRecord[]): MailGroep[] {
  const groepen = new Map<string, MailGroep>();
  const schoon = records.map((r) => ({ host: r.host.toLowerCase().replace(/\.$/, ''), priority: r.priority })).filter((r) => r.host);
  for (const r of schoon) {
    const p = PROVIDERS.find((x) => x.mx.test(r.host));
    const key = p?.id ?? serverBasis(r.host);
    const g = groepen.get(key) ?? { key, naam: p?.naam ?? key, records: [] };
    if (!g.records.some((x) => x.host === r.host)) g.records.push(r);
    groepen.set(key, g);
  }
  for (const g of groepen.values()) g.records.sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999) || a.host.localeCompare(b.host));
  return [...groepen.values()];
}

/** Naam van een maildienst bij een groepssleutel (voor labels). */
export function mailGroepNaam(key: string): string {
  return PROVIDERS.find((p) => p.id === key)?.naam ?? key;
}

/** Waarde van het e-mailasset: één per domein en maildienst. */
export const mailAssetValue = (domein: string, key: string) => `e-mail:${domein}:${key}`;

/** Leest domein en dienst uit de waarde; null voor oude assets (één per MX-server). */
export function mailAssetDeel(value: string): { domein: string; key: string; naam: string } | null {
  const m = /^e-mail:([^:]+):(.+)$/.exec(value);
  return m ? { domein: m[1]!, key: m[2]!, naam: mailGroepNaam(m[2]!) } : null;
}

/**
 * Welke mailservers heeft het domein? Geen bevinding, wel de basis voor het
 * overzicht: de scanner maakt per maildienst één asset "mailserver" (E-mail), met de MX-records als detail.
 *
 * Eerlijk onderscheid (30-11, bug "we vonden geen mailservers" bij nexpitch.com):
 * - ok:             MX gevonden;
 * - not_applicable: de DNS zegt zeker dat er geen MX is (of een null MX);
 * - unknown:        de opvraging mislukte. Dat is NIET hetzelfde als "geen mail".
 */
export const mxCheck: Check = {
  key: 'mail.mx',
  level: 0,
  group: 'e-mail',
  appliesTo: 'domein',
  title: 'Mailservers (MX)',
  async run(ctx) {
    const target = await mailTarget(ctx);
    const profile = await mailProfile(ctx.net, target.name, ctx.memo, ctx.dkimExtra);
    const note = measuredOnNote(ctx.domain, target);
    if (profile.mx === null) {
      return {
        outcome: 'unknown',
        evidence: { measuredOn: target.name, mx: null },
        message: `We konden de mailservers van ${target.name} nu niet opzoeken. Dat zegt niets over je mail; we proberen het bij de volgende scan opnieuw.${note}`,
      };
    }
    if (profile.mx.length === 0) {
      return {
        outcome: 'not_applicable',
        evidence: { measuredOn: target.name, mx: [], nullMx: profile.nullMx },
        message: profile.nullMx
          ? `${target.name} zegt in de DNS officieel geen mail te ontvangen (null MX).${note}`
          : `${target.name} heeft geen mailservers (MX) in de DNS.${note}`,
      };
    }
    const provider = mailProviderFor(profile.mx);
    return {
      outcome: 'ok',
      evidence: { measuredOn: target.name, mx: profile.mx, mxRecords: profile.mxRecords, provider: provider?.id ?? null },
      message: `Je mail loopt via ${provider?.naam ?? 'een maildienst'} (${profile.mx.join(', ')}).${note}`,
    };
  },
};
