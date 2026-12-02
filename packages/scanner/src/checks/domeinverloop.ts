import { rdapVoor } from '../rdap.ts';
import type { Check, CheckOutput } from '../types.ts';

/**
 * Verloopt de registratie van de domeinnaam zelf? Een verlopen domein legt website én mail
 * tegelijk plat (akkoord Erik 2-12-2026, "vooruitblik").
 *
 * Bron: openbare registratiegegevens (RDAP), één opvraging per hoofddomein.
 *
 * Tegen valse alarmen:
 * - De meeste registrars verlengen automatisch, vaak pas op of na de verloopdatum. Een datum
 *   die binnenkort is, is dus hooguit "mogelijk" een probleem: we vragen de klant te controleren
 *   of automatisch verlengen aan staat.
 * - Alleen als de registry zelf meldt dat het domein in de opzegfase zit (redemption period,
 *   pending delete) of geblokkeerd is wegens niet betalen (client hold), is het vastgesteld.
 * - SIDN (.nl) publiceert geen verloopdatum: een .nl-domein loopt door tot de registrar het
 *   opzegt. Dan zeggen we dat eerlijk (niet van toepassing), niet "in orde".
 */
export const VERLOOP_BINNENKORT_DAGEN = 30;

const OPZEGFASE = /redemption period|pending delete|pending restore/;
const GEBLOKKEERD = /client hold|server hold/;

export const domeinVerloopCheck: Check = {
  key: 'domein.verloop',
  // Niveau 1: niveau 0 maakt geen enkele verbinding, ook niet naar een registry.
  level: 1,
  group: 'domein',
  appliesTo: 'domein',
  title: 'Verloopt de registratie van je domeinnaam?',
  async run(ctx): Promise<CheckOutput> {
    if (ctx.domain !== ctx.orgDomain) {
      return { outcome: 'not_applicable', evidence: {}, message: `De registratie hoort bij ${ctx.orgDomain}, niet bij ${ctx.domain}.` };
    }
    const info = await ctx.memo(`rdap:${ctx.orgDomain}`, () => rdapVoor(ctx.net, ctx.orgDomain));
    if (!info) {
      return { outcome: 'unknown', evidence: {}, message: 'De openbare registratiegegevens antwoordden niet. We proberen het bij de volgende controle opnieuw.' };
    }
    const status = info.status ?? [];
    const evidence: Record<string, unknown> = { verlooptOp: info.verlooptOp ?? null, status, registrar: info.registrar };
    const bij = info.registrar ? ` bij ${info.registrar}` : ' bij je registrar';

    if (status.some((s) => OPZEGFASE.test(s))) {
      return {
        outcome: 'finding',
        evidence,
        findings: [
          {
            key: 'domein.opzegfase',
            certainty: 'vastgesteld',
            title: `${ctx.orgDomain} is niet verlengd en staat op het punt vrij te komen`,
            detail: `De registry meldt dat ${ctx.orgDomain} in de opzegfase zit (${status.join(', ')}). Website en mail kunnen elk moment stoppen, en daarna kan iemand anders de naam registreren. Verleng het domein vandaag nog${bij}.`,
          },
        ],
      };
    }
    if (status.some((s) => GEBLOKKEERD.test(s))) {
      return {
        outcome: 'finding',
        evidence,
        findings: [
          {
            key: 'domein.geblokkeerd',
            certainty: 'vastgesteld',
            title: `${ctx.orgDomain} is geblokkeerd bij de registry`,
            detail: `De registry meldt "${status.filter((s) => GEBLOKKEERD.test(s)).join(', ')}". Dan werken website en mail meestal niet meer. Vaak komt dat door een onbetaalde verlenging. Neem contact op${bij}.`,
          },
        ],
      };
    }
    if (!info.verlooptOp) {
      return {
        outcome: 'not_applicable',
        evidence,
        message: ctx.orgDomain.endsWith('.nl')
          ? 'Voor .nl publiceert SIDN geen verloopdatum. Een .nl-domein loopt door tot je registrar het opzegt.'
          : 'De registry publiceert geen verloopdatum voor dit domein.',
      };
    }
    const dagen = Math.floor((Date.parse(info.verlooptOp) - ctx.now.getTime()) / 86_400_000);
    evidence.dagen = dagen;
    const datum = new Date(info.verlooptOp).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' });
    if (Number.isFinite(dagen) && dagen <= VERLOOP_BINNENKORT_DAGEN) {
      return {
        outcome: 'finding',
        evidence,
        findings: [
          {
            key: 'domein.verloopt_binnenkort',
            certainty: 'mogelijk',
            title: dagen < 0 ? `De registratie van ${ctx.orgDomain} liep af op ${datum}` : `De registratie van ${ctx.orgDomain} loopt af op ${datum}`,
            detail: `Volgens de registry ${dagen < 0 ? 'liep' : 'loopt'} de registratie af op ${datum}. Meestal verlengt je registrar automatisch, maar als dat uit staat of de betaling mislukt, stoppen website en mail tegelijk. Controleer${bij} of automatisch verlengen aan staat en of de betaalgegevens kloppen.`,
          },
        ],
      };
    }
    return { outcome: 'ok', evidence, message: `De registratie loopt tot ${datum}.` };
  },
};
