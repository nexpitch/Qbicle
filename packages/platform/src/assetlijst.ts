import { ASSET_GROUPS, type AssetGroupKey, type DashboardAsset, type Level } from './dashboard.ts';
import { groepeer, leesLijstFilter, zoekMatch, type LijstFilter } from './lijstfilter.ts';

/**
 * De pagina Assets met het gedeelde lijstpatroon (zie lijstfilter.ts): standaard
 * ingedeeld per onderdeel (dezelfde zeven als de tegels op het overzicht en het filter
 * ?onderdeel= op Acties), met zoeken, filteren op status, sorteren en een teller.
 *
 * "Niet gecontroleerd" blijft altijd zichtbaar in zijn eigen onderdeel, staat boven
 * "In orde" en heeft een eigen filter: het is nooit hetzelfde als in orde.
 */

export type AssetStatus = 'urgent' | 'aandacht' | 'niet_gecontroleerd' | 'ter_info' | 'in_orde';
export type AssetSortering = 'belangrijk' | 'naam' | 'gezien';
export type AssetIndeling = 'onderdeel' | 'lijst';

export const ASSET_STATUS: Record<AssetStatus, { label: string; level: Level }> = {
  urgent: { label: 'Urgent', level: 'crit' },
  aandacht: { label: 'Aandacht', level: 'warn' },
  niet_gecontroleerd: { label: 'Niet gecontroleerd', level: 'unk' },
  ter_info: { label: 'Ter info', level: 'info' },
  in_orde: { label: 'In orde', level: 'ok' },
};
export const ASSET_STATUSSEN = Object.keys(ASSET_STATUS) as AssetStatus[];

export const ASSET_SORTERINGEN: Record<AssetSortering, string> = {
  belangrijk: 'Belangrijkste eerst',
  naam: 'Naam',
  gezien: 'Laatst gezien',
};

export const ASSET_INDELINGEN: Record<AssetIndeling, string> = {
  onderdeel: 'Per onderdeel',
  lijst: 'Eén lijst',
};

/** Belangrijkste eerst: urgent, aandacht, niet gecontroleerd (nooit onder in orde), ter info, in orde. */
const RANG: Record<Level, number> = { crit: 0, warn: 1, unk: 2, info: 3, ok: 4 };

export function statusVan(level: Level): AssetStatus {
  return (ASSET_STATUSSEN.find((s) => ASSET_STATUS[s].level === level) ?? 'niet_gecontroleerd') as AssetStatus;
}

export function leesAssetFilter(q: Record<string, string | undefined>): LijstFilter {
  return leesLijstFilter(
    q,
    { onderdelen: ASSET_GROUPS.map((g) => g.key), statussen: ASSET_STATUSSEN, sorteringen: Object.keys(ASSET_SORTERINGEN), indelingen: Object.keys(ASSET_INDELINGEN) },
    // ?soort= was de oude naam voor het onderdeel; ?filter= gebruikt het partnerportaal voor de status.
    { onderdeel: 'soort', status: 'filter' },
  );
}

const naamSort = (a: DashboardAsset, b: DashboardAsset) => a.label.localeCompare(b.label, 'nl');

export function sorteerAssets(assets: readonly DashboardAsset[], s: string | undefined): DashboardAsset[] {
  const lijst = [...assets];
  if (s === 'naam') return lijst.sort(naamSort);
  if (s === 'gezien') return lijst.sort((a, b) => b.lastSeen.getTime() - a.lastSeen.getTime() || naamSort(a, b));
  return lijst.sort((a, b) => RANG[a.level] - RANG[b.level] || b.openFindings - a.openFindings || naamSort(a, b));
}

/** Wat er overblijft na zoeken en het statusfilter (het onderdeel filtert de pagina zelf). */
export function filterAssets(assets: readonly DashboardAsset[], f: LijstFilter): DashboardAsset[] {
  return assets.filter(
    (a) =>
      (!f.onderdeel || a.group === f.onderdeel) &&
      (!f.status || statusVan(a.level) === f.status) &&
      zoekMatch(f.zoek, [a.label, a.typeLabel, a.platform ? String(a.platform) : null, ...(a.ookAls ?? []), ...(a.mx ?? []).map((m) => m.host)]),
  );
}

export interface AssetGroep {
  key: AssetGroupKey;
  label: string;
  uitleg: string;
  assets: DashboardAsset[];
  /** Hoeveel er urgent of aandacht zijn, en hoeveel we niet konden controleren. */
  aandacht: number;
  urgent: number;
  nietGecontroleerd: number;
  level: Level;
}

/**
 * Groepen per onderdeel. Het onderdeel met het belangrijkste asset staat bovenaan (zoals
 * op Acties); bij gelijke stand de vaste volgorde van de tegels op het overzicht.
 */
export function groepeerAssets(assets: readonly DashboardAsset[], s?: string): AssetGroep[] {
  const gesorteerd = sorteerAssets(assets, s);
  const groepen = groepeer(gesorteerd, (a) => a.group, ASSET_GROUPS.map((g) => g.key)).map((g) => {
    const def = ASSET_GROUPS.find((x) => x.key === g.key)!;
    const level = g.items.reduce<Level>((l, a) => (RANG[a.level] < RANG[l] ? a.level : l), 'ok');
    return {
      key: g.key,
      label: def.label,
      uitleg: def.uitleg,
      assets: g.items,
      urgent: g.items.filter((a) => a.level === 'crit').length,
      aandacht: g.items.filter((a) => a.level === 'crit' || a.level === 'warn').length,
      nietGecontroleerd: g.items.filter((a) => a.level === 'unk').length,
      level,
    };
  });
  const tegel = (k: AssetGroupKey) => ASSET_GROUPS.findIndex((g) => g.key === k);
  return groepen.sort((a, b) => RANG[a.level] - RANG[b.level] || tegel(a.key) - tegel(b.key));
}

/** Eén zin onder de kop van een groep: wat het is, en wat er speelt. */
export function groepZin(g: Pick<AssetGroep, 'uitleg' | 'assets' | 'aandacht' | 'nietGecontroleerd'>): string {
  const delen: string[] = [];
  if (g.aandacht) delen.push(`${g.aandacht} ${g.aandacht === 1 ? 'vraagt' : 'vragen'} aandacht`);
  if (g.nietGecontroleerd) delen.push(`${g.nietGecontroleerd} niet gecontroleerd`);
  return delen.length ? `${g.uitleg}. ${zinHoofdletter(delen.join(', '))}.` : `${g.uitleg}. Geen open punten.`;
}

const zinHoofdletter = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Aantal per status, voor de chips; statussen zonder assets laten we weg, behalve de gekozen. */
export function telPerStatus(assets: readonly DashboardAsset[]): Record<AssetStatus, number> {
  const n = Object.fromEntries(ASSET_STATUSSEN.map((s) => [s, 0])) as Record<AssetStatus, number>;
  for (const a of assets) n[statusVan(a.level)]++;
  return n;
}
