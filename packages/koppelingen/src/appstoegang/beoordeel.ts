import type { Dekking } from '../google/client.ts';
import { meervoud } from '../cloud/types.ts';
import { BREDE_TOEGANG, googleRecht, msRecht, watKanDeApp, type RechtUitleg, type Toegang } from './rechten.ts';

/**
 * Apps met toegang en vergeten accounts (marktdienst 3, besluit Erik 1-12-2026).
 *
 * Twee lijstjes, uit de koppeling met Microsoft 365 of Google Workspace (alleen-lezen):
 *   1. Apps die bij mail, bestanden of het beheer kunnen, en welke daarvan meer vragen dan nodig.
 *   2. Accounts die er niet meer horen: lang niet gebruikt, of een gast die nooit kwam.
 *
 * Privacy (jurist meelezen): we tonen PER APP, nooit een lijst per medewerker. Bij een app staat
 * alleen hoeveel mensen toestemming gaven, niet wie. Accounts tonen we wel bij naam: dat is het
 * hele punt van "vergeten accounts", en die lijst laat de M365-koppeling al zien.
 *
 * Regel: "niet gecontroleerd" is nooit "in orde". Een lijst staat alleen op in orde als we alles
 * hebben kunnen lezen wat ervoor nodig is.
 */

export type AppsBron = 'microsoft365' | 'google-workspace';
export type LijstStand = 'in_orde' | 'aandacht' | 'niet_gecontroleerd';

/** Na zoveel dagen zonder inlog noemen we een account vergeten (gelijk aan controle 5 van M365). */
export const VERGETEN_DAGEN = 90;
/** Een gast die de uitnodiging na zoveel dagen nog niet accepteerde, komt niet meer. */
export const GAST_NOOIT_DAGEN = 30;

/** Eén app zoals we hem uit Microsoft of Google lazen, al per app samengevoegd. */
export interface AppRuw {
  /** Microsoft: object-ID van de bedrijfstoepassing. Google: client-ID. */
  id: string;
  /** Microsoft: app-ID (client-ID). */
  appId?: string;
  naam: string;
  /** Geverifieerde uitgever, als Microsoft die kent. */
  uitgever?: string | null;
  /** Technische namen van de rechten of scopes. */
  rechten: string[];
  /** Toestemming voor de hele organisatie (door een beheerder, of een app-recht). */
  heleOrganisatie: boolean;
  /** Werkt ook zonder dat er iemand is ingelogd (Microsoft: applicatierecht). */
  zonderGebruiker: boolean;
  /** Hoeveel mensen zelf toestemming gaven. Alleen het aantal, nooit wie. */
  gebruikers: number;
}

export interface AccountRuw {
  /** Microsoft: object-ID. Google: leeg (we lezen geen ID). */
  id?: string;
  adres: string;
  gast: boolean;
  /** Inloggen staat aan. */
  aan: boolean;
  gemaakt?: string | null;
  /** Laatste inlog; null of leeg = nooit. */
  laatsteInlog?: string | null;
  /** Alleen gasten (Microsoft): uitnodiging nog niet geaccepteerd sinds. */
  uitnodigingOpenSinds?: string | null;
}

export interface AppsToegangRuw {
  bron: AppsBron;
  /** null = niet kunnen lezen (reden in fouten.apps). */
  apps: AppRuw[] | null;
  /** Gedeeltelijk gelezen: waarom de lijst niet compleet is. */
  appsDeels?: string;
  accounts: AccountRuw[] | null;
  /** Zonder laatste inlog (Microsoft zonder Entra ID P1) zien we geen vergeten accounts. */
  laatsteInlogBekend: boolean;
  fouten: Record<string, string>;
}

export interface AppRegel {
  id: string;
  naam: string;
  uitgever: string | null;
  toegang: Toegang[];
  /** Eén zin: wat de app kan. */
  wat: string;
  /** "Hele organisatie" of "3 mensen". */
  wie: string;
  meerDanNodig: boolean;
  /** Waarom meer dan nodig, in gewone taal. */
  waarom?: string;
  /** Technische namen, voor de laag "Technisch". */
  rechten: string[];
  /** Knop "Intrekken": de juiste plek bij Microsoft of Google. */
  link: string;
}

export interface AccountRegel {
  adres: string;
  gast: boolean;
  /** Dagen sinds de laatste inlog; null = nooit ingelogd. */
  dagen: number | null;
  zin: string;
  link: string;
}

export interface AppsToegangUitkomst {
  bron: AppsBron;
  /** Het ene getal: apps die meer vragen dan nodig + vergeten accounts. */
  getal: number;
  /** De ene zin bij dat getal. */
  zin: string;
  apps: {
    stand: LijstStand;
    zin: string;
    reden?: string;
    /** Alleen apps met toegang tot gegevens; meer dan nodig eerst. */
    regels: AppRegel[];
    /** Apps die alleen inloggen gebruiken: alleen het aantal. */
    alleenInloggen: number;
  };
  accounts: { stand: LijstStand; zin: string; reden?: string; regels: AccountRegel[] };
  dekking: Dekking[];
}

const DAG = 86_400_000;

/** Waar de klant iets intrekt of blokkeert. Nog te controleren in een echte tenant (zie docs/apps-met-toegang.md). */
export const LINKS = {
  microsoftApp: (a: Pick<AppRuw, 'id' | 'appId'>) => `https://entra.microsoft.com/#view/Microsoft_AAD_IAM/ManagedAppMenuBlade/~/Permissions/objectId/${encodeURIComponent(a.id)}/appId/${encodeURIComponent(a.appId ?? '')}`,
  microsoftAccount: (id?: string) => (id ? `https://entra.microsoft.com/#view/Microsoft_AAD_UsersAndTenants/UserProfileMenuBlade/~/overview/userId/${encodeURIComponent(id)}` : 'https://entra.microsoft.com/#view/Microsoft_AAD_UsersAndTenants/UserManagementMenuBlade/~/AllUsers'),
  googleApp: () => 'https://admin.google.com/ac/owl/list?tab=apps',
  googleAccount: () => 'https://admin.google.com/ac/users',
};

/** Gastaccounts heten bij Microsoft naam_bedrijf.nl#EXT#@tenant.onmicrosoft.com; toon het gewone adres. */
const leesbaar = (upn: string) => {
  const m = /^(.+)_([^_]+)#EXT#@/i.exec(upn);
  return m ? `${m[1]}@${m[2]}` : upn;
};

function beoordeelApp(bron: AppsBron, a: AppRuw): AppRegel {
  const uitleg: RechtUitleg[] = a.rechten.map(bron === 'microsoft365' ? msRecht : googleRecht);
  const toegang = [...new Set(uitleg.map((u) => u.toegang))].filter((t) => t !== 'overig' && t !== 'profiel');
  const breed = uitleg.filter((u) => BREDE_TOEGANG.includes(u.toegang));
  const redenen: string[] = [];
  if (breed.some((u) => u.schrijven && u.toegang === 'mail')) redenen.push('kan namens jullie mail versturen of mail wijzigen');
  if (breed.some((u) => u.schrijven && u.toegang === 'bestanden')) redenen.push('kan alle bestanden wijzigen of verwijderen');
  if (breed.some((u) => u.toegang === 'beheer' && u.schrijven)) redenen.push('kan accounts of instellingen van de organisatie wijzigen');
  if (a.zonderGebruiker && breed.some((u) => u.toegang === 'mail' || u.toegang === 'bestanden')) redenen.push('kan bij de mail of bestanden van iedereen, ook als niemand is ingelogd');
  const wie = a.heleOrganisatie ? 'Hele organisatie' : `${a.gebruikers} ${meervoud(a.gebruikers, 'persoon', 'mensen')}`;
  return {
    id: a.id,
    naam: a.naam || a.id,
    uitgever: a.uitgever ?? null,
    toegang,
    wat: watKanDeApp(uitleg),
    wie,
    meerDanNodig: redenen.length > 0,
    ...(redenen.length ? { waarom: `${redenen[0]!.replace(/^./, (x) => x.toUpperCase())}${redenen.length > 1 ? `, en ${redenen.slice(1).join(', ')}` : ''}.` } : {}),
    rechten: [...a.rechten].sort(),
    link: bron === 'microsoft365' ? LINKS.microsoftApp(a) : LINKS.googleApp(),
  };
}

export function beoordeelAppsToegang(r: AppsToegangRuw, nu: Date = new Date()): AppsToegangUitkomst {
  const dekking: Dekking[] = [];
  const t = nu.getTime();
  const google = r.bron === 'google-workspace';

  // 1. Apps ------------------------------------------------------------------------------
  let apps: AppsToegangUitkomst['apps'];
  if (!r.apps) {
    apps = { stand: 'niet_gecontroleerd', zin: 'We konden niet lezen welke apps toegang hebben.', reden: r.fouten.apps ?? 'Niet gelezen.', regels: [], alleenInloggen: 0 };
    dekking.push({ onderdeel: 'apps met toegang', status: 'niet_gecontroleerd', reden: apps.reden });
  } else {
    const alle = r.apps.map((a) => beoordeelApp(r.bron, a));
    const metGegevens = alle.filter((a) => a.toegang.length > 0);
    const breed = metGegevens.filter((a) => a.toegang.some((x) => BREDE_TOEGANG.includes(x)));
    const teVeel = metGegevens.filter((a) => a.meerDanNodig);
    const regels = [...metGegevens].sort((x, y) => Number(y.meerDanNodig) - Number(x.meerDanNodig) || Number(y.toegang.some((v) => BREDE_TOEGANG.includes(v))) - Number(x.toegang.some((v) => BREDE_TOEGANG.includes(v))) || x.naam.localeCompare(y.naam, 'nl'));
    const zin = `${breed.length} ${meervoud(breed.length, 'app kan', 'apps kunnen')} bij jullie mail of bestanden.${teVeel.length ? ` ${teVeel.length} daarvan ${meervoud(teVeel.length, 'vraagt', 'vragen')} meer dan nodig.` : ''}`;
    // Google bewaart het logboek met toestemmingen een half jaar: oudere apps zien we niet.
    const venster = google ? 'Google laat alleen toestemmingen van het laatste half jaar zien; oudere apps zien we niet.' : undefined;
    const reden = [r.appsDeels, venster].filter(Boolean).join(' ') || undefined;
    const stand: LijstStand = teVeel.length ? 'aandacht' : reden ? 'niet_gecontroleerd' : 'in_orde';
    apps = { stand, zin, ...(reden ? { reden } : {}), regels, alleenInloggen: alle.length - metGegevens.length };
    dekking.push(r.appsDeels ? { onderdeel: 'apps met toegang', status: 'niet_gecontroleerd', reden: r.appsDeels } : { onderdeel: 'apps met toegang', status: 'gecontroleerd' });
  }

  // 2. Vergeten accounts -------------------------------------------------------------------
  let accounts: AppsToegangUitkomst['accounts'];
  if (!r.accounts) {
    accounts = { stand: 'niet_gecontroleerd', zin: 'We konden de accounts niet lezen.', reden: r.fouten.accounts ?? 'Niet gelezen.', regels: [] };
    dekking.push({ onderdeel: 'vergeten accounts', status: 'niet_gecontroleerd', reden: accounts.reden });
  } else {
    const oud = (iso: string | null | undefined, dagen: number) => (iso ? Date.parse(iso) < t - dagen * DAG : false);
    const dagenSinds = (iso: string | null | undefined) => {
      const ms = iso ? Date.parse(iso) : NaN;
      // Google geeft 1970-01-01 als iemand nooit inlogde.
      return Number.isFinite(ms) && ms > 0 ? Math.floor((t - ms) / DAG) : null;
    };
    const regels: AccountRegel[] = [];
    for (const a of r.accounts.filter((x) => x.aan)) {
      const link = google ? LINKS.googleAccount() : LINKS.microsoftAccount(a.id);
      const adres = leesbaar(a.adres);
      if (a.gast && a.uitnodigingOpenSinds && oud(a.uitnodigingOpenSinds, GAST_NOOIT_DAGEN)) {
        const d = dagenSinds(a.uitnodigingOpenSinds)!;
        regels.push({ adres, gast: true, dagen: null, zin: `Gast, uitnodiging al ${d} dagen niet geaccepteerd.`, link });
        continue;
      }
      if (!r.laatsteInlogBekend || !oud(a.gemaakt, VERGETEN_DAGEN) || a.uitnodigingOpenSinds) continue;
      const d = dagenSinds(a.laatsteInlog);
      if (d !== null && d < VERGETEN_DAGEN) continue;
      regels.push({ adres, gast: a.gast, dagen: d, zin: `${a.gast ? 'Gast' : 'Account'} staat nog aan, ${d === null ? 'maar is nooit gebruikt' : `maar is al ${d} dagen niet gebruikt`}.`, link });
    }
    regels.sort((x, y) => (y.dagen ?? Infinity) - (x.dagen ?? Infinity));
    const zin = regels.length
      ? `${regels.length} ${meervoud(regels.length, 'account staat', 'accounts staan')} nog aan, maar ${meervoud(regels.length, 'wordt', 'worden')} niet gebruikt.`
      : r.laatsteInlogBekend
        ? `Geen accounts die al ${VERGETEN_DAGEN} dagen niet gebruikt zijn.`
        : 'We zien niet wanneer accounts voor het laatst gebruikt zijn.';
    const reden = r.laatsteInlogBekend ? undefined : `${r.fouten['laatste inlog'] ?? 'Laatste inlog niet gelezen.'} Zonder laatste inlog zien we alleen gasten die nooit kwamen.`;
    accounts = { stand: regels.length ? 'aandacht' : reden ? 'niet_gecontroleerd' : 'in_orde', zin, ...(reden ? { reden } : {}), regels };
    dekking.push(r.laatsteInlogBekend ? { onderdeel: 'vergeten accounts', status: 'gecontroleerd' } : { onderdeel: 'vergeten accounts', status: 'niet_gecontroleerd', reden: reden! });
  }

  // Eén getal, één zin --------------------------------------------------------------------
  const teVeel = apps.regels.filter((a) => a.meerDanNodig).length;
  const vergeten = accounts.regels.length;
  const getal = teVeel + vergeten;
  const delen = [
    ...(teVeel ? [`${teVeel} ${meervoud(teVeel, 'app vraagt', 'apps vragen')} meer dan nodig`] : []),
    ...(vergeten ? [`${vergeten} ${meervoud(vergeten, 'account hoort', 'accounts horen')} er waarschijnlijk niet meer`] : []),
  ];
  const niet = [apps, accounts].filter((x) => x.stand === 'niet_gecontroleerd').length;
  const zin = delen.length
    ? `${delen.join(', en ')}.`
    : niet
      ? `Niets gevonden, maar ${niet === 2 ? 'beide lijsten konden' : 'één lijst konden'} we niet helemaal bekijken.`
      : 'Geen apps die meer vragen dan nodig, en geen vergeten accounts.';
  return { bron: r.bron, getal, zin, apps, accounts, dekking };
}
