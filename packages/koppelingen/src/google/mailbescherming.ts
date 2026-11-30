import type { WsGebruiker, WsPolicy } from './workspace.ts';

/**
 * E-mailbescherming in Google Workspace (Gmail), alleen-lezen.
 *
 * Uitgangspunt (advies e-mailbescherming, 29-11): Qbicle bouwt geen eigen
 * mailfilter. We laten zien of de bescherming die Google al heeft ook echt aan
 * staat, in gewone taal, met wat je moet doen als het uit staat.
 *
 * Eerlijk: elke regel is "aan", "uit" of "niet gecontroleerd". Gaf Google een
 * instelling niet terug, dan zeggen we niet dat hij goed staat.
 *
 * Bron: de Cloud Identity Policy API (scope cloud-identity.policies.readonly),
 * instellingen per organisatie-eenheid. Staat het in één eenheid uit, dan telt
 * het als uit, met de namen van die eenheden als bewijs.
 * Let op: de namen van de instellingen (settings/gmail.*) zijn nog niet
 * nagelopen op een echte omgeving. Een onbekende naam geeft "niet gecontroleerd",
 * nooit "aan".
 */

export type Stand = 'aan' | 'uit' | 'deels' | 'niet_gecontroleerd';

export interface MailbeschermingRegel {
  code: string;
  titel: string;
  /** Wat het doet, in één zin zonder jargon. */
  uitleg: string;
  stand: Stand;
  /** Hoe erg is het als het uit staat. */
  gewicht: 'hoog' | 'middel' | 'info';
  /** Wat te doen als het uit of deels aan staat. */
  actie: string;
  /** Wat we zagen: welke onderdelen of eenheden uit staan. */
  bewijs: string[];
  /** Waarom niet gecontroleerd. */
  reden?: string;
}

interface Def {
  code: string;
  titel: string;
  uitleg: string;
  type: string;
  velden: { veld: string; naam: string }[];
  gewicht: MailbeschermingRegel['gewicht'];
  actie: string;
}

const PAD = 'Admin-console → Apps → Google Workspace → Gmail → Veiligheid';

export const GMAIL_BESCHERMING: Def[] = [
  {
    code: 'gw.mail.bijlagen',
    titel: 'Bescherming tegen gevaarlijke bijlagen',
    uitleg: 'Gmail waarschuwt of houdt mail tegen met versleutelde bijlagen, bijlagen met scripts en ongebruikelijke bestandstypen.',
    type: 'gmail.email_attachment_safety',
    velden: [
      { veld: 'enableEncryptedAttachmentProtection', naam: 'versleutelde bijlagen van onbekenden' },
      { veld: 'enableAttachmentWithScriptsProtection', naam: 'bijlagen met scripts' },
      { veld: 'enableAnomalousAttachmentProtection', naam: 'ongebruikelijke bijlagen' },
    ],
    gewicht: 'hoog',
    actie: `Zet alle drie de opties onder "Bijlagen" aan (${PAD}). Kies bij twijfel "waarschuwing tonen".`,
  },
  {
    code: 'gw.mail.links',
    titel: 'Controle van links en afbeeldingen',
    uitleg: 'Gmail kijkt achter verkorte links en in afbeeldingen, en waarschuwt bij links naar onbetrouwbare domeinen.',
    type: 'gmail.links_and_external_images',
    velden: [
      { veld: 'enableShortenerScanning', naam: 'verkorte links nalopen' },
      { veld: 'enableExternalImageScanning', naam: 'links in afbeeldingen nalopen' },
      { veld: 'enableAggressiveWarningsOnUntrustedLinks', naam: 'waarschuwen bij onbetrouwbare links' },
    ],
    gewicht: 'hoog',
    actie: `Zet alle opties onder "Links en externe afbeeldingen" aan (${PAD}).`,
  },
  {
    code: 'gw.mail.nabootsen',
    titel: 'Herkennen van nagemaakte afzenders',
    uitleg: 'Gmail waarschuwt bij mail van een domein dat op het jouwe lijkt, of van iemand die zich voordoet als een collega.',
    type: 'gmail.spoofing_and_authentication',
    velden: [
      { veld: 'detectDomainNameSpoofing', naam: 'domeinen die op het jouwe lijken' },
      { veld: 'detectEmployeeNameSpoofing', naam: 'namen van collega’s' },
      { veld: 'detectDomainSpoofingFromUnauthenticatedSenders', naam: 'je eigen domein zonder geldige afzender' },
      { veld: 'detectUnauthenticatedEmails', naam: 'mail zonder controle van de afzender' },
      { veld: 'detectGroupsSpoofing', naam: 'nagemaakte groepsadressen' },
    ],
    gewicht: 'hoog',
    actie: `Zet alle opties onder "Spoofing en verificatie" aan (${PAD}). Dit is de belangrijkste bescherming tegen nepfacturen en CEO-fraude.`,
  },
  {
    code: 'gw.mail.voorscan',
    titel: 'Extra controle vóór aflevering',
    uitleg: 'Gmail kijkt verdachte mail langer na voordat die in de inbox komt.',
    type: 'gmail.enhanced_pre_delivery_message_scanning',
    velden: [{ veld: 'enableImprovedSuspiciousContentDetection', naam: 'verbeterde controle vóór aflevering' }],
    gewicht: 'middel',
    actie: `Zet "Verbeterd scannen van berichten vóór aflevering" aan (${PAD}).`,
  },
];

const INSTELLING_GEMIST = 'Google gaf deze instelling niet terug. We weten dus niet of hij aan staat.';

function eenheid(p: WsPolicy): string {
  const ou = p.policyQuery?.orgUnit ?? '';
  return ou === 'orgUnits/root' || !ou ? 'hele organisatie' : ou.replace(/^orgUnits\//, 'eenheid ');
}

function beoordeelDef(d: Def, policies: WsPolicy[]): MailbeschermingRegel {
  const basis = { code: d.code, titel: d.titel, uitleg: d.uitleg, gewicht: d.gewicht, actie: d.actie };
  const rijen = policies.filter((p) => p.setting?.type === `settings/${d.type}`);
  if (!rijen.length) return { ...basis, stand: 'niet_gecontroleerd', bewijs: [], reden: INSTELLING_GEMIST };
  const uit: string[] = [];
  let gezien = 0;
  for (const r of rijen) {
    const v = r.setting?.value ?? {};
    for (const f of d.velden) {
      if (!(f.veld in v)) continue;
      gezien++;
      if (v[f.veld] !== true) uit.push(`${f.naam} staat uit (${eenheid(r)})`);
    }
  }
  if (!gezien) return { ...basis, stand: 'niet_gecontroleerd', bewijs: [], reden: INSTELLING_GEMIST };
  const compleet = gezien === rijen.length * d.velden.length;
  if (!uit.length) {
    return compleet ? { ...basis, stand: 'aan', bewijs: [] } : { ...basis, stand: 'deels', bewijs: ['Google gaf niet alle onderdelen terug; die tellen we niet als aan.'] };
  }
  return { ...basis, stand: uit.length >= gezien ? 'uit' : 'deels', bewijs: uit.slice(0, 10) };
}

/**
 * @param policies    instellingen uit de Policy API, of null als lezen mislukte
 * @param gebruikers  accounts, of null als lezen mislukte (voor tweestapsverificatie)
 * @param reden       waarom de instellingen niet gelezen konden worden
 */
export function beoordeelMailbescherming(policies: WsPolicy[] | null, gebruikers: WsGebruiker[] | null, reden?: string): MailbeschermingRegel[] {
  const regels: MailbeschermingRegel[] = [];
  const niet = (r: string) => ({ stand: 'niet_gecontroleerd' as const, bewijs: [], reden: r });

  for (const d of GMAIL_BESCHERMING) {
    regels.push(policies ? beoordeelDef(d, policies) : { code: d.code, titel: d.titel, uitleg: d.uitleg, gewicht: d.gewicht, actie: d.actie, ...niet(reden ?? 'Instellingen niet gelezen.') });
  }

  // Tweestapsverificatie: een gestolen wachtwoord alleen is dan niet genoeg.
  const tsv = { code: 'gw.mail.tweestaps', titel: 'Tweestapsverificatie voor iedereen', uitleg: 'Na een klik op een nep-inlogpagina is een gestolen wachtwoord alleen niet genoeg om in te breken.', gewicht: 'hoog' as const, actie: 'Maak tweestapsverificatie verplicht (Admin-console → Beveiliging → Verificatie → Tweestapsverificatie).' };
  if (!gebruikers) regels.push({ ...tsv, ...niet(reden ?? 'Accounts niet gelezen.') });
  else {
    const actief = gebruikers.filter((u) => !u.suspended && !u.archived);
    const zonder = actief.filter((u) => !u.isEnrolledIn2Sv).map((u) => u.primaryEmail);
    regels.push({ ...tsv, stand: !actief.length ? 'niet_gecontroleerd' : zonder.length === 0 ? 'aan' : zonder.length === actief.length ? 'uit' : 'deels', bewijs: zonder.length ? [`${zonder.length} van de ${actief.length} accounts zonder: ${zonder.slice(0, 5).join(', ')}${zonder.length > 5 ? ', …' : ''}`] : [] });
  }

  // Automatisch doorsturen naar buiten: na een inbraak de manier om stil mee te lezen.
  const door = { code: 'gw.mail.doorsturen', titel: 'Automatisch doorsturen naar buiten geblokkeerd', uitleg: 'Een inbreker kan dan niet stilletjes alle mail naar een eigen adres laten doorsturen.', gewicht: 'hoog' as const, actie: 'Zet automatisch doorsturen uit (Admin-console → Apps → Gmail → Gebruikersinstellingen → Doorsturen).' };
  const fwd = policies?.filter((p) => p.setting?.type === 'settings/gmail.auto_forwarding') ?? [];
  if (!policies) regels.push({ ...door, ...niet(reden ?? 'Instellingen niet gelezen.') });
  else if (!fwd.some((p) => 'enableAutoForwarding' in (p.setting?.value ?? {}))) regels.push({ ...door, ...niet(INSTELLING_GEMIST) });
  else {
    const open = fwd.filter((p) => p.setting?.value?.enableAutoForwarding === true).map((p) => `doorsturen toegestaan (${eenheid(p)})`);
    regels.push({ ...door, stand: open.length ? 'uit' : 'aan', bewijs: open });
  }

  // Delegatie: iemand anders mag in je mailbox. Soms nodig (secretariaat), daarom alleen ter info.
  const del = { code: 'gw.mail.delegatie', titel: 'Geen toegang tot elkaars mailbox (delegatie uit)', uitleg: 'Medewerkers kunnen een ander toegang geven tot hun mailbox. Handig voor een secretariaat, maar controleer wie erbij kan.', gewicht: 'info' as const, actie: 'Laat dit alleen aan voor wie het echt nodig heeft (Admin-console → Apps → Gmail → Gebruikersinstellingen → Mail delegeren).' };
  const dg = policies?.filter((p) => p.setting?.type === 'settings/gmail.mail_delegation') ?? [];
  if (!policies) regels.push({ ...del, ...niet(reden ?? 'Instellingen niet gelezen.') });
  else if (!dg.some((p) => 'enableMailDelegation' in (p.setting?.value ?? {}))) regels.push({ ...del, ...niet(INSTELLING_GEMIST) });
  else {
    const aan = dg.filter((p) => p.setting?.value?.enableMailDelegation === true).map((p) => `delegatie toegestaan (${eenheid(p)})`);
    // "aan" betekent hier: de beperking staat aan (geen delegatie).
    regels.push({ ...del, stand: aan.length ? 'uit' : 'aan', bewijs: aan });
  }

  // Niet via deze koppeling te lezen: eerlijk melden in plaats van weglaten.
  regels.push({
    code: 'gw.mail.dkim',
    titel: 'Mail ondertekenen met DKIM',
    uitleg: 'Ontvangers kunnen dan controleren dat mail echt van jou komt.',
    gewicht: 'hoog',
    actie: 'Zet DKIM aan in de Admin-console (Apps → Gmail → E-mail verifiëren) en zet de sleutel in je DNS.',
    stand: 'niet_gecontroleerd',
    bewijs: [],
    reden: 'Google geeft dit niet door via de koppeling. We controleren in de domeinscan of de DKIM-sleutel in je DNS staat.',
  });
  regels.push({
    code: 'gw.mail.safe_browsing',
    titel: 'Verbeterde veilige browsefunctie',
    uitleg: 'Chrome en Gmail waarschuwen eerder voor gevaarlijke sites en downloads.',
    gewicht: 'middel',
    actie: 'Zet "Verbeterde veilige browsefunctie" aan (Admin-console → Beveiliging → Verbeterde veilige browsefunctie, of via Chrome-beleid).',
    stand: 'niet_gecontroleerd',
    bewijs: [],
    reden: 'Dit zit in het Chrome-beheer en vraagt een extra leesrecht. Dat vragen we nu nog niet.',
  });
  return regels;
}

/** Korte samenvatting: hoeveel staat aan, hoeveel niet, hoeveel weten we niet. */
export function samenvattingMailbescherming(regels: MailbeschermingRegel[]) {
  const telt = regels.filter((r) => r.gewicht !== 'info');
  return {
    aan: telt.filter((r) => r.stand === 'aan').length,
    uit: telt.filter((r) => r.stand === 'uit' || r.stand === 'deels').length,
    nietGecontroleerd: telt.filter((r) => r.stand === 'niet_gecontroleerd').length,
    totaal: telt.length,
  };
}
