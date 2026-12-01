import type { Dekking } from '../google/client.ts';
import { meervoud, sorteerCloud, tien, type CloudBevinding } from '../cloud/types.ts';
import { GraphClient, GraphFout, M365_RECHTEN, redenVanGraph } from './graph.ts';

/**
 * Microsoft 365, alleen-lezen: vijf controles (productadvies 1-12-2026, kans 5).
 *
 *   1. mfa.iedereen     Kan iedereen alleen met MFA inloggen, en is MFA verplicht?
 *   2. beheerders       Hoeveel (globale) beheerders zijn er, en hebben ze allemaal MFA?
 *   3. doorsturen       Is automatisch doorsturen naar buiten geblokkeerd (Microsoft Secure Score)?
 *   4. oud.inloggen     Zijn oude inlogmethoden zonder MFA (IMAP, POP, SMTP) geblokkeerd?
 *   5. gasten.vergeten  Gastaccounts en accounts die lang niet zijn gebruikt.
 *
 * Regel: "niet gecontroleerd" is nooit "in orde". Een controle staat alleen op in orde als we
 * alles wat ervoor nodig is echt hebben kunnen lezen.
 *
 * Nooit de inhoud van mail, bestanden, chats of agenda's. Geen toegang tot mailboxen: ook de
 * inboxregels lezen we bewust niet (daarvoor zou MailboxSettings.Read nodig zijn).
 *
 * Licentie: MFA-registratie per account en de laatste inlog geeft Microsoft alleen vrij met
 * Entra ID P1 (zit in Microsoft 365 Business Premium). Zonder P1 tonen we "niet gecontroleerd".
 */

export type ControleCode = 'mfa.iedereen' | 'beheerders' | 'doorsturen' | 'oud.inloggen' | 'gasten.vergeten';
export type ControleStand = 'in_orde' | 'aandacht' | 'niet_gecontroleerd';

export interface M365Controle {
  code: ControleCode;
  titel: string;
  stand: ControleStand;
  /** Eén zin: wat we zagen. */
  zin: string;
  /** Bij niet gecontroleerd: waarom, in gewone taal. Ook bij een gedeeltelijke controle. */
  reden?: string;
}

export const CONTROLE_TITELS: Record<ControleCode, string> = {
  'mfa.iedereen': 'MFA voor iedereen',
  beheerders: 'Beheerders: aantal en MFA',
  doorsturen: 'Mail doorsturen naar buiten',
  'oud.inloggen': 'Oude inlogmethoden',
  'gasten.vergeten': 'Gasten en vergeten accounts',
};

// ---------------------------------------------------------------------------------------
// Ruwe gegevens zoals Graph ze teruggeeft (alleen de velden die we gebruiken).
// null = niet kunnen lezen; de reden staat in `fouten`.
// ---------------------------------------------------------------------------------------

export interface M365Gebruiker {
  id: string;
  userPrincipalName: string;
  userType?: 'Member' | 'Guest' | string;
  accountEnabled?: boolean;
  createdDateTime?: string;
  externalUserState?: string | null;
  externalUserStateChangeDateTime?: string | null;
  signInActivity?: { lastSignInDateTime?: string | null; lastNonInteractiveSignInDateTime?: string | null } | null;
}

/** Per account: is er een sterke inlogmethode (MFA) geregistreerd? */
export interface M365Registratie {
  id: string;
  userPrincipalName: string;
  isMfaRegistered: boolean;
}

export interface M365Beleid {
  displayName?: string;
  state?: 'enabled' | 'disabled' | 'enabledForReportingButNotEnforced' | string;
  conditions?: {
    users?: { includeUsers?: string[]; excludeUsers?: string[]; excludeGroups?: string[]; includeRoles?: string[] };
    applications?: { includeApplications?: string[] };
    clientAppTypes?: string[];
  };
  grantControls?: { builtInControls?: string[]; authenticationStrength?: unknown } | null;
}

export interface M365RolToewijzing {
  roleDefinitionId: string;
  principal?: { '@odata.type'?: string; id?: string; userPrincipalName?: string; displayName?: string } | null;
}

/** Microsoft Secure Score: totaal en de maatregelen die we gebruiken. */
export interface M365SecureScore {
  score: number;
  max: number;
  maatregelen: { id: string; titel: string; score: number; max: number }[];
}

export interface M365Ruw {
  tenantId: string;
  organisatie: { naam: string; domeinen: { name: string; isDefault?: boolean; isInitial?: boolean }[] } | null;
  gebruikers: M365Gebruiker[] | null;
  /** true als signInActivity (laatste inlog) is meegekomen; zonder Entra ID P1 niet. */
  laatsteInlogBekend: boolean;
  registraties: M365Registratie[] | null;
  securityDefaults: boolean | null;
  /** null = niet kunnen lezen. Lege lijst bij "geen licentie": dan kunnen er ook geen regels zijn. */
  beleid: M365Beleid[] | null;
  rollen: M365RolToewijzing[] | null;
  secureScore: M365SecureScore | null;
  /** Inlogs met oude methoden in de laatste 30 dagen (alleen met Entra ID P1). null = niet gelezen. */
  oudeInlogs: { upn: string; methode: string }[] | null;
  fouten: Record<string, string>;
  /** Rechten uit het token die verder gaan dan M365_RECHTEN. */
  teVeelRechten: string[];
  /** Rechten uit M365_RECHTEN die niet in het token staan. */
  ontbrekendeRechten: string[];
}

export interface M365Uitkomst {
  controles: M365Controle[];
  bevindingen: CloudBevinding[];
  dekking: Dekking[];
  assets: never[];
  teVeelRechten: string[];
  /** Microsoft Secure Score in procenten (null als niet gelezen). Ter informatie, telt niet mee. */
  secureScore: number | null;
}

/** Ingebouwde beheerdersrollen met veel macht (template-ID's van Microsoft, voor alle tenants gelijk). */
export const GLOBALE_BEHEERDER = '62e90394-69f5-4237-9190-012177145e10';
export const BEVOORRECHTE_ROLLEN: Record<string, string> = {
  [GLOBALE_BEHEERDER]: 'Globale beheerder',
  'e8611ab8-c189-46e8-94e1-60213ab1f814': 'Beheerder voor bevoorrechte rollen',
  '7be44c8a-adaf-4e2a-84d6-ab2649e08a13': 'Beheerder voor bevoorrechte verificatie',
  '194ae4cb-b126-40b2-bd5b-6091b380977d': 'Beveiligingsbeheerder',
  '29232cdf-9323-42fd-ade2-1d097af3e4de': 'Exchange-beheerder',
  'f28a1f50-f6e7-4571-818b-6a12f2af6b6c': 'SharePoint-beheerder',
  'fe930be7-5e62-47db-91af-98c3a49a38b1': 'Gebruikersbeheerder',
  'b1be1c3e-b65d-4f19-8427-f6fa0d97feb9': 'Beheerder voorwaardelijke toegang',
  'c4e39bd9-1100-46d3-8c65-fb160da0071f': 'Verificatiebeheerder',
  '9b895d92-2cd3-44c7-9d02-a6ac2d5ea5c3': 'Toepassingsbeheerder',
  '158c047a-c907-4556-b7ef-446551a6b5f7': 'Cloudtoepassingsbeheerder',
  'b0f54661-2d74-4c50-afa3-1ec803f12efe': 'Factureringsbeheerder',
  '729827e3-9c14-49f7-bb1b-9608f156bbb8': 'Helpdeskbeheerder',
};

/** Waarden van clientAppUsed in het inloglogboek die oude inlogmethoden zijn. */
export const OUDE_METHODEN = ['IMAP4', 'POP3', 'Authenticated SMTP', 'Exchange ActiveSync', 'Exchange Web Services', 'MAPI Over HTTP', 'Outlook Anywhere (RPC over HTTP)', 'Offline Address Book', 'AutoDiscover', 'Other clients'];

/** Secure Score-maatregel voor automatisch doorsturen naar buiten. Herkend op id of titel: nog niet geverifieerd in een echte tenant. */
export const DOORSTUREN_MAATREGEL = /forward/i;

const DAG = 86_400_000;

/** Gastaccounts heten bij Microsoft naam_bedrijf.nl#EXT#@tenant.onmicrosoft.com; toon het gewone adres. */
export function leesbaarAdres(upn: string): string {
  const m = /^(.+)_([^_]+)#EXT#@/i.exec(upn);
  return m ? `${m[1]}@${m[2]}` : upn;
}

// ---------------------------------------------------------------------------------------
// Lezen
// ---------------------------------------------------------------------------------------

/**
 * Leest alles wat de vijf controles nodig hebben. Mislukt het token, dan gooit dit een fout
 * (dan heeft de rest geen zin); elk ander onderdeel dat mislukt komt in `fouten`.
 * `organisatie` mag al gelezen zijn (eigendomscontrole), zodat we hem niet twee keer opvragen.
 */
export async function leesM365(c: GraphClient, nu: Date = new Date(), al?: { organisatie: M365Ruw['organisatie'] }): Promise<M365Ruw> {
  const fouten: Record<string, string> = {};
  const poging = async <T>(onderdeel: string, f: () => Promise<T>): Promise<T | null> => {
    try {
      return await f();
    } catch (e) {
      fouten[onderdeel] = redenVanGraph(e);
      return null;
    }
  };

  const claims = await c.claims();
  const rollenToken = claims.roles ?? [];
  const teVeelRechten = rollenToken.filter((r) => !(M365_RECHTEN as readonly string[]).includes(r)).sort();
  const ontbrekendeRechten = M365_RECHTEN.filter((r) => !rollenToken.includes(r));

  const organisatie = al?.organisatie ?? (await poging('organisatie', () => leesOrganisatie(c)));

  // Accounts, met laatste inlog als de licentie dat toestaat.
  const velden = 'id,userPrincipalName,userType,accountEnabled,createdDateTime,externalUserState,externalUserStateChangeDateTime';
  let laatsteInlogBekend = true;
  const gebruikers = await poging('accounts', async () => {
    try {
      return await c.alles<M365Gebruiker>(`/users?$select=${velden},signInActivity&$top=999`, 20_000);
    } catch (e) {
      if (!(e instanceof GraphFout) || (e.soort !== 'licentie' && e.soort !== 'geen_recht')) throw e;
      laatsteInlogBekend = false;
      fouten['laatste inlog'] = e.soort === 'licentie' ? 'Microsoft geeft de laatste inlog alleen vrij met Entra ID P1 (zit in Business Premium).' : 'Geen leesrecht op het inloglogboek (AuditLog.Read.All).';
      return await c.alles<M365Gebruiker>(`/users?$select=${velden}&$top=999`, 20_000);
    }
  });
  const leden = (gebruikers ?? []).filter((u) => u.userType !== 'Guest' && u.accountEnabled !== false);

  // MFA-registratie per account: alleen met Entra ID P1. Zonder P1 niet gecontroleerd.
  const registraties = await poging('mfa-registratie', async () => {
    const r = await c.alles<M365Registratie & { userType?: string }>(`/reports/authenticationMethods/userRegistrationDetails?$select=id,userPrincipalName,isMfaRegistered,userType&$top=999`, 20_000);
    return r.map(({ id, userPrincipalName, isMfaRegistered }) => ({ id, userPrincipalName, isMfaRegistered }));
  });

  const securityDefaults = await poging('beveiligingsstandaarden', async () => (await c.get<{ isEnabled?: boolean }>('/policies/identitySecurityDefaultsEnforcementPolicy')).isEnabled === true);
  const beleid = await poging('voorwaardelijke toegang', async () => {
    try {
      return await c.alles<M365Beleid>('/identity/conditionalAccess/policies', 500);
    } catch (e) {
      // Zonder Entra ID P1 bestaan er geen regels voor voorwaardelijke toegang: dat is een lege lijst, geen onbekende.
      if (e instanceof GraphFout && e.soort === 'licentie') return [];
      throw e;
    }
  });
  const rollen = await poging('beheerders', () => c.alles<M365RolToewijzing>('/roleManagement/directory/roleAssignments?$expand=principal', 2_000));

  // Microsoft Secure Score: het totaal en de maatregel voor doorsturen naar buiten.
  const secureScore = await poging('secure score', async () => {
    const d = await c.get<{ value?: { currentScore?: number; maxScore?: number; controlScores?: { controlName?: string; score?: number }[] }[] }>('/security/secureScores?$top=1');
    const laatste = d.value?.[0];
    if (!laatste) throw new GraphFout('niet_gevonden', 'Microsoft heeft nog geen Secure Score berekend voor deze tenant.');
    const profielen = await c.alles<{ id?: string; title?: string; maxScore?: number }>('/security/secureScoreControlProfiles', 1_000);
    const max = new Map(profielen.map((p) => [p.id ?? '', p]));
    return {
      score: laatste.currentScore ?? 0,
      max: laatste.maxScore ?? 0,
      maatregelen: (laatste.controlScores ?? []).map((x) => ({ id: x.controlName ?? '', titel: max.get(x.controlName ?? '')?.title ?? x.controlName ?? '', score: x.score ?? 0, max: max.get(x.controlName ?? '')?.maxScore ?? 0 })),
    };
  });

  // Inlogs met oude methoden, laatste 30 dagen (alleen met P1; anders blijft het null en telt het niet).
  const oudeInlogs = await poging('inloglogboek', async () => {
    const sinds = new Date(nu.getTime() - 30 * DAG).toISOString();
    const filter = `createdDateTime ge ${sinds} and (${OUDE_METHODEN.map((m) => `clientAppUsed eq '${m}'`).join(' or ')})`;
    const r = await c.alles<{ userPrincipalName?: string; clientAppUsed?: string; status?: { errorCode?: number } }>(`/auditLogs/signIns?$filter=${encodeURIComponent(filter)}&$select=userPrincipalName,clientAppUsed,status&$top=200`, 1_000);
    return r.filter((x) => (x.status?.errorCode ?? 0) === 0).map((x) => ({ upn: x.userPrincipalName ?? '?', methode: x.clientAppUsed ?? '?' }));
  });

  return { tenantId: c.tenantId, organisatie, gebruikers, laatsteInlogBekend, registraties, securityDefaults, beleid, rollen, secureScore, oudeInlogs, fouten, teVeelRechten, ontbrekendeRechten };
}

export async function leesOrganisatie(c: GraphClient): Promise<NonNullable<M365Ruw['organisatie']>> {
  const d = await c.get<{ value?: { displayName?: string; verifiedDomains?: { name: string; isDefault?: boolean; isInitial?: boolean }[] }[] }>('/organization?$select=displayName,verifiedDomains');
  const o = d.value?.[0];
  if (!o) throw new GraphFout('niet_gevonden', 'Geen organisatie gevonden in deze tenant.');
  return { naam: o.displayName ?? '', domeinen: (o.verifiedDomains ?? []).map(({ name, isDefault, isInitial }) => ({ name: name.toLowerCase(), isDefault, isInitial })) };
}

// ---------------------------------------------------------------------------------------
// Beoordelen (puur, zonder netwerk: ook gebruikt door de teststand)
// ---------------------------------------------------------------------------------------

/** Een regel voor voorwaardelijke toegang die voor iedereen en alle apps geldt en aan staat. */
const voorIedereen = (b: M365Beleid) =>
  b.state === 'enabled' && (b.conditions?.users?.includeUsers ?? []).includes('All') && (b.conditions?.applications?.includeApplications ?? []).includes('All');
const eistMfa = (b: M365Beleid) => Boolean(b.grantControls?.authenticationStrength) || (b.grantControls?.builtInControls ?? []).includes('mfa');
const blokkeertOud = (b: M365Beleid) => {
  const apps = b.conditions?.clientAppTypes ?? [];
  return (b.grantControls?.builtInControls ?? []).includes('block') && apps.includes('exchangeActiveSync') && apps.includes('other');
};

export function beoordeelM365(r: M365Ruw, nu: Date = new Date()): M365Uitkomst {
  const b: CloudBevinding[] = [];
  const controles: M365Controle[] = [];
  const dekking: Dekking[] = [];
  const dek = (onderdeel: string, ok: boolean, reden?: string) =>
    dekking.push(ok ? { onderdeel, status: 'gecontroleerd' } : { onderdeel, status: 'niet_gecontroleerd', reden: reden ?? r.fouten[onderdeel] ?? 'Niet gelezen.' });
  const controle = (code: ControleCode, stand: ControleStand, zin: string, reden?: string) => controles.push({ code, titel: CONTROLE_TITELS[code], stand, zin, ...(reden ? { reden } : {}) });
  const n = (xs: unknown[]) => xs.length;

  const leden = r.gebruikers?.filter((u) => u.userType !== 'Guest' && u.accountEnabled !== false) ?? null;
  const regPerId = new Map((r.registraties ?? []).map((x) => [x.id, x]));
  const mfaVan = (id: string | undefined): boolean | undefined => (id ? regPerId.get(id)?.isMfaRegistered : undefined);

  // Is MFA verplicht? Beveiligingsstandaarden of voorwaardelijke toegang voor iedereen.
  const caMfa = r.beleid?.filter((x) => voorIedereen(x) && eistMfa(x)) ?? [];
  const verplicht: boolean | null = r.securityDefaults === true || caMfa.length > 0 ? true : r.securityDefaults === null || r.beleid === null ? null : false;
  dek('beveiligingsstandaarden', r.securityDefaults !== null);
  dek('voorwaardelijke toegang', r.beleid !== null);

  // 1. MFA voor iedereen -------------------------------------------------------------
  dek('accounts', r.gebruikers !== null);
  dek('mfa-registratie', r.registraties !== null);
  if ((!leden || !r.registraties) && verplicht === false) {
    // Wie MFA heeft weten we niet, maar wel dat het nergens verplicht is: dat is al een bevinding.
    b.push({
      code: 'm365.mfa.niet_verplicht',
      onderdeel: 'mfa.iedereen',
      urgentie: 'crit',
      titel: 'MFA is niet voor iedereen verplicht',
      actie: 'Zet in Microsoft Entra de beveiligingsstandaarden aan (gratis, één schakelaar). Dan moet iedereen MFA instellen en zijn oude inlogmethoden meteen geblokkeerd.',
      bewijs: [],
    });
    controle('mfa.iedereen', 'aandacht', 'MFA is niet verplicht: beveiligingsstandaarden staan uit en er is geen regel die MFA voor iedereen eist.', `Wie MFA al wel heeft ingesteld, konden we niet lezen: ${(r.fouten['mfa-registratie'] ?? r.fouten.accounts ?? 'niet gelezen').replace(/\.$/, '').replace(/^./, (x) => x.toLowerCase())}.`);
  } else if (!leden || !r.registraties) {
    controle('mfa.iedereen', 'niet_gecontroleerd', 'We konden niet lezen wie MFA heeft ingesteld.', r.fouten['mfa-registratie'] ?? r.fouten.accounts);
  } else {
    const bekeken = leden.filter((u) => regPerId.has(u.id));
    const zonder = bekeken.filter((u) => !mfaVan(u.id));
    const deels = bekeken.length < leden.length;
    const bereikTekst = deels ? `Van ${leden.length - bekeken.length} ${meervoud(leden.length - bekeken.length, 'account', 'accounts')} gaf Microsoft geen MFA-gegevens.` : undefined;
    if (zonder.length) {
      b.push({
        code: 'm365.mfa.accounts',
        onderdeel: 'mfa.iedereen',
        urgentie: 'crit',
        titel: `${n(zonder)} van de ${bekeken.length} ${meervoud(bekeken.length, 'account kan', 'accounts kunnen')} inloggen zonder MFA`,
        actie: 'Laat deze mensen vandaag MFA instellen (de Microsoft Authenticator-app) en zet daarna MFA verplicht aan.',
        bewijs: tien(zonder.map((u) => u.userPrincipalName)),
      });
    }
    if (verplicht === false) {
      b.push({
        code: 'm365.mfa.niet_verplicht',
        onderdeel: 'mfa.iedereen',
        urgentie: zonder.length ? 'crit' : 'warn',
        titel: 'MFA is niet voor iedereen verplicht',
        actie: 'Zet in Microsoft Entra de beveiligingsstandaarden aan, of maak met Business Premium een regel voor voorwaardelijke toegang: MFA voor alle gebruikers.',
        bewijs: [],
      });
    }
    if (zonder.length || verplicht === false) {
      controle('mfa.iedereen', 'aandacht', zonder.length ? `${n(zonder)} van de ${bekeken.length} accounts hebben geen MFA.` : 'Iedereen heeft MFA, maar het is niet verplicht: nieuwe accounts hoeven het niet in te stellen.', bereikTekst);
    } else if (deels) {
      controle('mfa.iedereen', 'niet_gecontroleerd', `Alle ${bekeken.length} bekeken accounts hebben MFA.`, bereikTekst);
    } else if (verplicht === null) {
      controle('mfa.iedereen', 'niet_gecontroleerd', `Alle ${leden.length} accounts hebben MFA.`, 'We konden niet lezen of MFA verplicht is (beveiligingsstandaarden of voorwaardelijke toegang).');
    } else {
      controle('mfa.iedereen', 'in_orde', `Alle ${leden.length} accounts hebben MFA, en MFA is verplicht.`);
    }
  }

  // 2. Beheerders ----------------------------------------------------------------------
  dek('beheerders', r.rollen !== null);
  if (!r.rollen) {
    controle('beheerders', 'niet_gecontroleerd', 'We konden niet lezen wie beheerder is.', r.fouten.beheerders);
  } else {
    const bevoorrecht = r.rollen.filter((x) => BEVOORRECHTE_ROLLEN[x.roleDefinitionId]);
    const isGebruiker = (x: M365RolToewijzing) => (x.principal?.['@odata.type'] ?? '#microsoft.graph.user') === '#microsoft.graph.user';
    const perPersoon = new Map<string, { upn: string; rollen: Set<string> }>();
    for (const x of bevoorrecht.filter(isGebruiker)) {
      const id = x.principal?.id ?? x.principal?.userPrincipalName ?? '?';
      const p = perPersoon.get(id) ?? { upn: x.principal?.userPrincipalName ?? x.principal?.displayName ?? id, rollen: new Set() };
      p.rollen.add(BEVOORRECHTE_ROLLEN[x.roleDefinitionId]!);
      perPersoon.set(id, p);
    }
    const globaal = [...perPersoon].filter(([, p]) => p.rollen.has('Globale beheerder'));
    const viaGroep = bevoorrecht.filter((x) => !isGebruiker(x) && x.principal?.['@odata.type'] === '#microsoft.graph.group');
    const zonderMfa = r.registraties ? [...perPersoon].filter(([id]) => mfaVan(id) === false) : [];
    const mfaOnbekend = [...perPersoon].filter(([id]) => mfaVan(id) === undefined);
    const problemen: string[] = [];
    if (zonderMfa.length) {
      b.push({
        code: 'm365.beheerders.mfa',
        onderdeel: 'beheerders',
        urgentie: 'crit',
        titel: `${n(zonderMfa)} ${meervoud(n(zonderMfa), 'beheerder heeft', 'beheerders hebben')} geen MFA`,
        actie: 'Laat deze beheerders vandaag MFA instellen, liefst met een beveiligingssleutel of de Authenticator-app. Een beheerdersaccount zonder MFA is de makkelijkste weg naar alles.',
        bewijs: tien(zonderMfa.map(([, p]) => `${p.upn} (${[...p.rollen].join(', ')})`)),
      });
      problemen.push(`${n(zonderMfa)} zonder MFA`);
    }
    if (globaal.length > 4) {
      b.push({
        code: 'm365.beheerders.te_veel',
        onderdeel: 'beheerders',
        urgentie: 'warn',
        titel: `${n(globaal)} globale beheerders, advies is 2 tot 4`,
        actie: 'Geef de anderen een lichtere rol, zoals Gebruikersbeheerder of Exchange-beheerder.',
        bewijs: tien(globaal.map(([, p]) => p.upn)),
      });
      problemen.push('meer dan 4 globale beheerders');
    }
    if (globaal.length === 1) {
      b.push({
        code: 'm365.beheerders.een',
        onderdeel: 'beheerders',
        urgentie: 'warn',
        titel: 'Maar één globale beheerder',
        actie: 'Maak een tweede globale beheerder (met MFA), zodat jullie niet buitengesloten raken als dit account niet werkt.',
        bewijs: globaal.map(([, p]) => p.upn),
      });
      problemen.push('maar één globale beheerder');
    }
    const telZin = `${n(globaal)} globale ${meervoud(n(globaal), 'beheerder', 'beheerders')}, ${perPersoon.size} ${meervoud(perPersoon.size, 'persoon', 'mensen')} met een beheerdersrol`;
    const groepTekst = viaGroep.length ? ` ${n(viaGroep)} ${meervoud(n(viaGroep), 'rol is', 'rollen zijn')} via een groep gegeven; die leden hebben we niet apart bekeken.` : '';
    const onbekendTekst = mfaOnbekend.length ? `Van ${n(mfaOnbekend)} ${meervoud(n(mfaOnbekend), 'beheerder', 'beheerders')} weten we niet of MFA is ingesteld${r.registraties ? '' : ' (dat laat Microsoft alleen zien met Entra ID P1)'}.` : '';
    if (problemen.length) controle('beheerders', 'aandacht', `${telZin}: ${problemen.join(', ')}.`, `${onbekendTekst}${groepTekst}`.trim() || undefined);
    else if (globaal.length === 0) controle('beheerders', 'niet_gecontroleerd', `${telZin}.`, `We zagen geen persoon met de rol Globale beheerder.${groepTekst}`);
    else if (mfaOnbekend.length || viaGroep.length) controle('beheerders', 'niet_gecontroleerd', `${telZin}.`, `${onbekendTekst}${groepTekst}`.trim());
    else controle('beheerders', 'in_orde', `${telZin}, allemaal met MFA.`);
  }

  // 3. Mail doorsturen naar buiten (Secure Score) -----------------------------------
  dek('secure score', r.secureScore !== null);
  const noot = 'Dit is de instelling voor de hele organisatie. Regels in losse mailboxen bekijken we bewust niet: daarvoor zou Qbicle in elke mailbox moeten kunnen kijken.';
  const maatregel = r.secureScore?.maatregelen.find((x) => DOORSTUREN_MAATREGEL.test(x.id) || DOORSTUREN_MAATREGEL.test(x.titel));
  if (!r.secureScore) {
    controle('doorsturen', 'niet_gecontroleerd', 'We konden de Microsoft Secure Score niet lezen.', r.fouten['secure score']);
  } else if (!maatregel || !maatregel.max) {
    controle('doorsturen', 'niet_gecontroleerd', 'Microsoft gaf geen gegevens over automatisch doorsturen.', 'De maatregel voor doorsturen staat niet in de Secure Score van jullie tenant.');
  } else if (maatregel.score < maatregel.max) {
    b.push({
      code: 'm365.mail.doorsturen',
      onderdeel: 'doorsturen',
      urgentie: 'warn',
      titel: 'Mail mag automatisch worden doorgestuurd naar buiten',
      actie: 'Zet automatisch doorsturen naar externe adressen uit in het uitgaande spambeleid (Microsoft Defender → Beleid → Antispam → Uitgaand). Inbrekers gebruiken doorsturen om stil mee te lezen.',
      bewijs: [`Secure Score: ${maatregel.titel} (${maatregel.score} van ${maatregel.max} punten)`],
    });
    controle('doorsturen', 'aandacht', 'Automatisch doorsturen naar adressen buiten het bedrijf is niet geblokkeerd.', noot);
  } else {
    controle('doorsturen', 'in_orde', 'Automatisch doorsturen naar buiten is geblokkeerd.', noot);
  }

  // 4. Oude inlogmethoden ------------------------------------------------------------------
  const caOud = r.beleid?.filter((x) => voorIedereen(x) && blokkeertOud(x)) ?? [];
  const geblokkeerd: boolean | null = r.securityDefaults === true || caOud.length > 0 ? true : r.securityDefaults === null || r.beleid === null ? null : false;
  const gebruikt = r.oudeInlogs ?? [];
  if (geblokkeerd === null) {
    controle('oud.inloggen', 'niet_gecontroleerd', 'We konden niet lezen of oude inlogmethoden geblokkeerd zijn.', r.fouten.beveiligingsstandaarden ?? r.fouten['voorwaardelijke toegang']);
  } else if (!geblokkeerd) {
    const methoden = [...new Set(gebruikt.map((x) => x.methode))];
    b.push({
      code: 'm365.oud.niet_geblokkeerd',
      onderdeel: 'oud.inloggen',
      urgentie: gebruikt.length ? 'crit' : 'warn',
      titel: gebruikt.length ? `Oude inlogmethoden zonder MFA zijn de afgelopen 30 dagen ${n(gebruikt)} keer gebruikt` : 'Oude inlogmethoden zonder MFA zijn niet geblokkeerd',
      actie: 'Zet de beveiligingsstandaarden aan, of blokkeer met Business Premium "Exchange ActiveSync-clients" en "Andere clients" met voorwaardelijke toegang. Kijk eerst of een printer of scanner nog via SMTP mailt.',
      bewijs: tien(gebruikt.length ? [...new Set(gebruikt.map((x) => `${x.upn} (${x.methode})`))] : []),
    });
    controle('oud.inloggen', 'aandacht', gebruikt.length ? `Niet geblokkeerd, en gebruikt via ${methoden.join(', ')}.` : 'Niet geblokkeerd: wie het wachtwoord kent, kan via IMAP, POP of SMTP zonder MFA inloggen.', r.oudeInlogs === null ? 'Of ze echt gebruikt worden, laat Microsoft alleen zien met Entra ID P1.' : undefined);
  } else {
    controle('oud.inloggen', 'in_orde', r.securityDefaults ? 'Geblokkeerd door de beveiligingsstandaarden van Microsoft.' : `Geblokkeerd met voorwaardelijke toegang (${caOud[0]!.displayName ?? 'regel'}).`);
  }
  dek('inloglogboek', r.oudeInlogs !== null, r.fouten.inloglogboek);

  // 5. Gasten en vergeten accounts --------------------------------------------------------
  if (!r.gebruikers) {
    controle('gasten.vergeten', 'niet_gecontroleerd', 'We konden de accounts niet lezen.', r.fouten.accounts);
  } else {
    const t = nu.getTime();
    const oud = (iso: string | null | undefined, dagen: number) => (iso ? Date.parse(iso) < t - dagen * DAG : false);
    const laatste = (u: M365Gebruiker) => {
      const a = u.signInActivity?.lastSignInDateTime ? Date.parse(u.signInActivity.lastSignInDateTime) : 0;
      const c = u.signInActivity?.lastNonInteractiveSignInDateTime ? Date.parse(u.signInActivity.lastNonInteractiveSignInDateTime) : 0;
      return Math.max(a, c);
    };
    const actief = r.gebruikers.filter((u) => u.accountEnabled !== false);
    const gasten = actief.filter((u) => u.userType === 'Guest');
    const nooitAangenomen = gasten.filter((u) => u.externalUserState === 'PendingAcceptance' && oud(u.externalUserStateChangeDateTime ?? u.createdDateTime, 30));
    const slapendeGasten = r.laatsteInlogBekend ? gasten.filter((u) => u.externalUserState !== 'PendingAcceptance' && oud(u.createdDateTime, 90) && laatste(u) < t - 90 * DAG) : [];
    const slapend = r.laatsteInlogBekend ? (leden ?? []).filter((u) => oud(u.createdDateTime, 90) && laatste(u) < t - 90 * DAG) : [];
    const gastProbleem = [...nooitAangenomen, ...slapendeGasten];
    if (gastProbleem.length) {
      b.push({
        code: 'm365.gasten.ongebruikt',
        onderdeel: 'gasten.vergeten',
        urgentie: 'warn',
        titel: `${n(gastProbleem)} ${meervoud(n(gastProbleem), 'gastaccount wordt', 'gastaccounts worden')} niet gebruikt`,
        actie: 'Verwijder gasten die niet meer met jullie samenwerken (Entra → Gebruikers → filter op Gast). Stel liefst een toegangsbeoordeling in.',
        bewijs: tien([...nooitAangenomen.map((u) => `${leesbaarAdres(u.userPrincipalName)} (gast, uitnodiging nooit geaccepteerd)`), ...slapendeGasten.map((u) => `${leesbaarAdres(u.userPrincipalName)} (gast, 90 dagen niet ingelogd)`)]),
      });
    }
    if (slapend.length) {
      b.push({
        code: 'm365.accounts.vergeten',
        onderdeel: 'gasten.vergeten',
        urgentie: 'warn',
        titel: `${n(slapend)} ${meervoud(n(slapend), 'account is', 'accounts zijn')} al 90 dagen niet gebruikt`,
        actie: 'Blokkeer het inloggen voor accounts van oud-medewerkers, of zet ze om naar een gedeelde mailbox. Een vergeten account is een makkelijke ingang.',
        bewijs: tien(slapend.map((u) => u.userPrincipalName)),
      });
    }
    const zin = `${n(gasten)} ${meervoud(n(gasten), 'gastaccount', 'gastaccounts')}${gastProbleem.length ? `, waarvan ${n(gastProbleem)} ongebruikt` : ''}${r.laatsteInlogBekend ? `; ${n(slapend)} ${meervoud(n(slapend), 'eigen account', 'eigen accounts')} 90 dagen niet gebruikt` : ''}.`;
    if (gastProbleem.length || slapend.length) controle('gasten.vergeten', 'aandacht', zin, r.laatsteInlogBekend ? undefined : r.fouten['laatste inlog']);
    else if (!r.laatsteInlogBekend) controle('gasten.vergeten', 'niet_gecontroleerd', zin, `${r.fouten['laatste inlog'] ?? 'Laatste inlog niet gelezen.'} Zonder laatste inlog zien we geen vergeten accounts.`);
    else controle('gasten.vergeten', 'in_orde', zin);
  }
  dek('laatste inlog', r.laatsteInlogBekend);

  const secureScore = r.secureScore && r.secureScore.max ? Math.round((r.secureScore.score / r.secureScore.max) * 100) : null;
  return { controles, bevindingen: sorteerCloud(b), dekking, assets: [], teVeelRechten: r.teVeelRechten, secureScore };
}
