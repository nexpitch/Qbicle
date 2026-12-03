import type { Queryable } from '@qbicle/platform';
import { claimSignaalMeldingen, geefSignaalMeldingenVrij } from '@qbicle/platform';

/**
 * Eén wijziging, één melding: legt eerst vast (bewaking_mail), meldt dan alleen wat nog niet gemeld
 * was. Ging de melding naar niemand ('mislukt') of gaf hij een fout, dan wordt de vastlegging
 * teruggedraaid: liever later nog een mail dan een ingeslikte melding.
 */
export async function meldEenmaal<T extends { id: string }>(
  pool: Queryable,
  melden: T[],
  verstuur: (nieuw: T[]) => Promise<'verstuurd' | 'niemand' | 'mislukt'>,
): Promise<void> {
  if (!melden.length) return;
  let nieuw: T[];
  try {
    const geclaimd = await claimSignaalMeldingen(pool, melden.map((m) => m.id));
    nieuw = melden.filter((m) => geclaimd.has(m.id));
  } catch {
    // Vastleggen lukt niet: toch melden. Een dubbele melding is beter dan geen.
    await verstuur(melden);
    return;
  }
  if (!nieuw.length) return;
  let uitslag: Awaited<ReturnType<typeof verstuur>>;
  try {
    uitslag = await verstuur(nieuw);
  } catch (err) {
    await geefSignaalMeldingenVrij(pool, nieuw.map((m) => m.id)).catch(() => undefined);
    throw err;
  }
  if (uitslag === 'mislukt') await geefSignaalMeldingenVrij(pool, nieuw.map((m) => m.id));
}

