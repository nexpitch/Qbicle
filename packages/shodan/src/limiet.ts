/**
 * Teller voor het aantal IP-adressen dat we bij Shodan volgen, over alle klanten samen.
 * Eén getal, één zin: de cockpit toont het percentage en wat we moeten doen.
 *
 * Drempels (Erik, 1-12-2026): geel vanaf 70%, rood vanaf 90%, zodat we op tijd naar een
 * groter abonnement (Small Business) gaan. Instelbaar met QBICLE_SHODAN_DREMPEL_GEEL en
 * QBICLE_SHODAN_DREMPEL_ROOD (procenten). Op 100% nemen we geen nieuwe adressen aan.
 */
export type LimietNiveau = 'ok' | 'geel' | 'rood' | 'vol';

export interface LimietStand {
  inGebruik: number;
  limiet: number;
  resterend: number;
  procent: number;
  niveau: LimietNiveau;
  zin: string;
}

export interface Drempels {
  /** Fractie, bijv. 0.7. */
  geel: number;
  rood: number;
}

export const STANDAARD_DREMPELS: Drempels = { geel: 0.7, rood: 0.9 };

function procentUit(v: string | undefined): number | null {
  const n = Number((v ?? '').trim().replace('%', ''));
  return (v ?? '').trim() !== '' && Number.isFinite(n) && n > 0 && n < 100 ? n / 100 : null;
}

/** Drempels uit de omgeving. Ongeldig of rood <= geel: de standaard. */
export function drempels(env: NodeJS.ProcessEnv = process.env): Drempels {
  const geel = procentUit(env.QBICLE_SHODAN_DREMPEL_GEEL) ?? STANDAARD_DREMPELS.geel;
  const rood = procentUit(env.QBICLE_SHODAN_DREMPEL_ROOD) ?? STANDAARD_DREMPELS.rood;
  return rood > geel ? { geel, rood } : STANDAARD_DREMPELS;
}

export function limietStand(inGebruik: number, limiet: number, d: Drempels = STANDAARD_DREMPELS): LimietStand {
  const resterend = Math.max(0, limiet - inGebruik);
  const fractie = limiet > 0 ? inGebruik / limiet : 1;
  const procent = Math.min(100, Math.round(fractie * 100));
  const niveau: LimietNiveau = fractie >= 1 ? 'vol' : fractie >= d.rood ? 'rood' : fractie >= d.geel ? 'geel' : 'ok';
  const zin =
    niveau === 'vol'
      ? `Vol: ${inGebruik} van ${limiet} adressen. Nieuwe adressen nemen we niet aan tot we opschalen naar een groter Shodan-abonnement.`
      : niveau === 'rood'
        ? `${procent}% in gebruik, nog ${resterend} adressen vrij. Regel nu het grotere Shodan-abonnement (Small Business).`
        : niveau === 'geel'
          ? `${procent}% in gebruik. Plan de overstap naar een groter Shodan-abonnement (Small Business).`
          : `${resterend} van ${limiet} adressen vrij.`;
  return { inGebruik, limiet, resterend, procent, niveau, zin };
}

/**
 * Stand van de querycredits deze maand (subdomeinen via DNS en historie kosten credits;
 * een gewone adresopvraag niet). Zelfde drempels als de IP-limiet. Vanaf rood vragen we
 * geen nieuwe credits meer aan, zodat er altijd een reserve over blijft.
 */
export function creditStand(gebruikt: number, limiet: number, d: Drempels = STANDAARD_DREMPELS): LimietStand {
  const resterend = Math.max(0, limiet - gebruikt);
  const fractie = limiet > 0 ? gebruikt / limiet : 1;
  const procent = Math.min(100, Math.round(fractie * 100));
  const niveau: LimietNiveau = fractie >= 1 ? 'vol' : fractie >= d.rood ? 'rood' : fractie >= d.geel ? 'geel' : 'ok';
  const zin =
    niveau === 'vol'
      ? `Querycredits op: ${gebruikt} van ${limiet} deze maand. Subdomeinen en historie halen we pas weer op na de eerste van de maand.`
      : niveau === 'rood'
        ? `${procent}% van de querycredits gebruikt. We vragen geen nieuwe meer aan tot de eerste van de maand; overweeg Small Business (200.000 per maand).`
        : niveau === 'geel'
          ? `${procent}% van de querycredits gebruikt, nog ${resterend} deze maand.`
          : `${resterend} van ${limiet} querycredits vrij deze maand.`;
  return { inGebruik: gebruikt, limiet, resterend, procent, niveau, zin };
}

/** Mogen we nog een credit uitgeven? Alleen onder de rode drempel. */
export function creditVrij(stand: LimietStand): boolean {
  return stand.niveau === 'ok' || stand.niveau === 'geel';
}

/** Past er nog `erbij` bij? */
export function pastErbij(inGebruik: number, erbij: number, limiet: number): boolean {
  return inGebruik + erbij <= limiet;
}

/** Hoe lang een ronde minimaal duurt bij 1 verzoek per seconde (met marge). */
export function rondeDuurMinuten(adressen: number, msPerVerzoek: number): number {
  return Math.ceil((adressen * msPerVerzoek) / 60_000);
}
