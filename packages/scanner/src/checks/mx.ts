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

/**
 * Welke mailservers heeft het domein? Geen bevinding, wel de basis voor het
 * overzicht: de scanner maakt van elke MX een asset "mailserver".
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
    const profile = await mailProfile(ctx.net, target.name, ctx.memo);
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
      evidence: { measuredOn: target.name, mx: profile.mx, provider: provider?.id ?? null },
      message: `Je mail loopt via ${provider?.naam ?? 'een maildienst'} (${profile.mx.join(', ')}).${note}`,
    };
  },
};
