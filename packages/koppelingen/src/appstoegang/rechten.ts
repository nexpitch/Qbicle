/**
 * Apps met toegang: van technische rechten (Microsoft Graph-rechten, Google-scopes) naar gewone taal.
 *
 * We delen elk recht in bij één soort toegang, en of het alleen lezen is of ook wijzigen/versturen.
 * Onbekende rechten tellen als "overig": die tonen we in "Technisch", maar ze maken een app niet breed.
 */

export type Toegang = 'mail' | 'bestanden' | 'agenda' | 'contacten' | 'chats' | 'beheer' | 'profiel' | 'overig';

export interface RechtUitleg {
  toegang: Toegang;
  /** Kan wijzigen, verwijderen of versturen (niet alleen lezen). */
  schrijven: boolean;
}

/** Soorten toegang die een app "breed" maken: bij mail, bestanden of het beheer van de organisatie. */
export const BREDE_TOEGANG: Toegang[] = ['mail', 'bestanden', 'beheer'];

const MS_SOORT: [RegExp, Toegang][] = [
  [/^(Mail\.|MailboxSettings\.|IMAP\.|POP\.|SMTP\.|EWS\.|EAS\.|full_access_as_app$|Exchange\.Manage)/i, 'mail'],
  [/^(Files\.|Sites\.|AllSites\.|MyFiles\.|TermStore\.)/i, 'bestanden'],
  [/^Calendars\./i, 'agenda'],
  [/^(Contacts\.|People\.)/i, 'contacten'],
  [/^(Chat\.|ChannelMessage\.|ChatMessage\.|Team\.|Channel\.|OnlineMeetings\.)/i, 'chats'],
  [/^(Directory\.ReadWrite|User\.ReadWrite\.All|Group\.ReadWrite|RoleManagement\.ReadWrite|Application\.ReadWrite|AppRoleAssignment\.ReadWrite|Policy\.ReadWrite|Domain\.ReadWrite|DelegatedPermissionGrant\.ReadWrite|User\.ManageIdentities)/i, 'beheer'],
  [/^(openid|profile|email|offline_access|User\.Read|User\.ReadBasic\.All)$/i, 'profiel'],
];
const MS_SCHRIJVEN = /ReadWrite|Send|full_access_as_app|FullControl|AccessAsUser|Manage|\.Write/i;

const G = 'https://www.googleapis.com/auth/';
const GOOGLE_SOORT: [RegExp, Toegang, boolean][] = [
  [/^https:\/\/mail\.google\.com\/?$/, 'mail', true],
  [/\/auth\/gmail\.(modify|send|compose|insert|settings\.basic|settings\.sharing)$/, 'mail', true],
  [/\/auth\/gmail\.(readonly|metadata|labels)$/, 'mail', false],
  [/\/auth\/drive$/, 'bestanden', true],
  [/\/auth\/drive\.(readonly|metadata\.readonly|photos\.readonly)$/, 'bestanden', false],
  [/\/auth\/drive\.(metadata|appdata|scripts)$/, 'bestanden', true],
  [/\/auth\/(spreadsheets|documents|presentations)$/, 'bestanden', true],
  [/\/auth\/(spreadsheets|documents|presentations)\.readonly$/, 'bestanden', false],
  [/\/auth\/calendar(\.events)?$/, 'agenda', true],
  [/\/auth\/calendar(\.events)?\.readonly$/, 'agenda', false],
  [/\/auth\/contacts$/, 'contacten', true],
  [/\/auth\/(contacts|directory)\.readonly$/, 'contacten', false],
  [/\/auth\/chat\./, 'chats', false],
  [/\/auth\/admin\.[a-z.]+\.readonly$/, 'overig', false],
  [/\/auth\/(admin\.|apps\.groups|cloud-identity)/, 'beheer', true],
  [/^(openid|email|profile)$|\/auth\/userinfo\.(email|profile)$/, 'profiel', false],
];

/** Uitleg van één Microsoft-recht (delegated scope of app-rol). */
export function msRecht(naam: string): RechtUitleg {
  const soort = MS_SOORT.find(([r]) => r.test(naam))?.[1] ?? 'overig';
  return { toegang: soort, schrijven: soort !== 'profiel' && MS_SCHRIJVEN.test(naam) };
}

/**
 * Uitleg van één Google-scope. `drive.file` (alleen bestanden die de app zelf maakte of die je
 * er zelf mee opende) is bewust geen brede toegang: dat is de veilige manier die Google aanraadt.
 */
export function googleRecht(scope: string): RechtUitleg {
  if (scope === `${G}drive.file`) return { toegang: 'overig', schrijven: false };
  const m = GOOGLE_SOORT.find(([r]) => r.test(scope));
  return m ? { toegang: m[1], schrijven: m[2] } : { toegang: 'overig', schrijven: false };
}

const WOORD: Record<Exclude<Toegang, 'profiel' | 'overig'>, { lezen: string; schrijven: string }> = {
  mail: { lezen: 'mail lezen', schrijven: 'mail lezen en versturen' },
  bestanden: { lezen: 'bestanden lezen', schrijven: 'bestanden lezen en wijzigen' },
  agenda: { lezen: 'agenda’s lezen', schrijven: 'agenda’s lezen en wijzigen' },
  contacten: { lezen: 'contacten lezen', schrijven: 'contacten lezen en wijzigen' },
  chats: { lezen: 'chats lezen', schrijven: 'chats lezen en versturen' },
  beheer: { lezen: 'instellingen van de organisatie lezen', schrijven: 'accounts en instellingen wijzigen' },
};

/** "Kan mail lezen en versturen, en bestanden lezen." of "Gebruikt alleen inloggen met jullie account." */
export function watKanDeApp(uitleg: RechtUitleg[]): string {
  const delen: string[] = [];
  for (const t of ['mail', 'bestanden', 'agenda', 'contacten', 'chats', 'beheer'] as const) {
    const xs = uitleg.filter((u) => u.toegang === t);
    if (xs.length) delen.push(xs.some((x) => x.schrijven) ? WOORD[t].schrijven : WOORD[t].lezen);
  }
  if (!delen.length) return uitleg.some((u) => u.toegang === 'overig') ? 'Kan beperkt meekijken: zie Technisch.' : 'Gebruikt alleen inloggen met jullie account.';
  const lijst = delen.length === 1 ? delen[0]! : `${delen.slice(0, -1).join(', ')} en ${delen.at(-1)}`;
  return `Kan ${lijst}.`;
}
