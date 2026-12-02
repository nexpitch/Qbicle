import type { SupplierDetails } from './context.ts';

/**
 * Eén mailsjabloon voor alle mail van Qbicle (docs/mail.md).
 *
 * Opbouw, altijd gelijk: kop met het woordmerk, "Beste <voornaam>,", de bevinding in één zin,
 * zo nodig een korte uitleg of lijst, één knop (bij de bewaking twee: "Dit klopt" en
 * "Dit herken ik niet"), een link "Meer info", de referentie om na te kijken en een vaste voettekst
 * (waarom je dit krijgt, instellingen of afmelden, Nexpitch BV).
 *
 * Werkt in Gmail, Outlook en Apple Mail: alleen tabellen en inline stijlen, knoppen als
 * tabelcel (ook zonder afbeeldingen zichtbaar), het woordmerk als vaste afbeelding met alt-tekst
 * op een donkere kop, zodat het ook in donkere modus leesbaar blijft. Geen tracking: het logo heeft
 * voor iedereen hetzelfde adres, zonder parameters; er is geen pixel.
 *
 * De platte tekst gaat altijd mee, met dezelfde inhoud.
 */

export interface MailKnop {
  label: string;
  href: string;
  /** hoofd = Petrol, gevuld (standaard). tweede = omlijnd. waarschuwing = omlijnd in rood. */
  soort?: 'hoofd' | 'tweede' | 'waarschuwing';
}

export interface MailRegel {
  tekst: string;
  /** Referentie per regel, bijv. QB-1A2B3C4D. */
  ref?: string;
  /** Rood label "Direct nakijken" vóór de regel. */
  urgent?: boolean;
}

export type MailBlok =
  | { soort: 'alinea'; tekst: string }
  | { soort: 'lijst'; regels: MailRegel[] }
  | { soort: 'knoppen'; knoppen: MailKnop[] };

export interface MailOpmaak {
  /** Klein label rechts in de kop, bijv. "Bewaking" of "Maandag één ding". */
  label?: string;
  /** De bevinding of boodschap in één heldere zin. */
  kop?: string;
  /** Statuslabel boven de kop. */
  ernst?: 'crit' | 'warn' | 'ok' | 'grijs';
  ernstLabel?: string;
  /** Eén getal, groot (weekmail). */
  getal?: { waarde: string; eenheid?: string; kleur?: string };
  blokken: MailBlok[];
  meerInfo?: { label?: string; href: string };
  /** Referentie om de melding in Qbicle terug te vinden, bijv. QB-1A2B3C4D. */
  referentie?: string;
  /** Moment van de melding, bij de referentie. */
  datum?: Date;
  /** Waarom krijg je deze mail, in één zin. */
  reden?: string;
  /** Link naar de meldingsinstellingen; standaard de meldingenpagina als de mail over een account gaat. */
  instellingen?: { label: string; href: string };
  /** Afmeldlink (weekmail). */
  afmelden?: string;
  /** Verborgen voorvertoningsregel in de inbox; standaard de kop. */
  voorvertoning?: string;
  /** Geen aanhef (bijv. bij een mail aan een groepsadres). */
  zonderAanhef?: boolean;
  /** Taal van de vaste teksten (aanhef, referentie, voettekst). Standaard Nederlands. */
  taal?: 'nl' | 'en';
}

export interface MailOmgeving {
  appOrigin: string;
  /** Vast adres van het woordmerk voor mail (wit op Nacht). Standaard <appOrigin>/static/woordmerk-mail.png. */
  logoUrl?: string;
  leverancier: Pick<SupplierDetails, 'naam' | 'handelsnaam' | 'kvk' | 'adres' | 'postcodePlaats'>;
  /** false: het logo-adres bleek niet bereikbaar (zie BrevoMailer); dan alleen de tekst "Qbicle". */
  logoBereikbaar?: boolean;
}

// Kleuren uit docs/merk.md en het designsysteem (Licht voor het platform).
const K = {
  nacht: '#0A2233',
  petrol: '#034D6C',
  salie: '#A9D6A0',
  mist: '#EEF4F3',
  tekst: '#0B2A3B',
  stil: '#4A6472',
  rand: '#D9E5E3',
  vlak: '#F6FAF9',
  rood: '#B42318',
  oranje: '#B54708',
  groen: '#19736E',
};
const LETTER = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const KOPLETTER = "Manrope,Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "'JetBrains Mono',SFMono-Regular,Menlo,Consolas,monospace";

const ERNST: Record<NonNullable<MailOpmaak['ernst']>, { kleur: string; vlak: string; label: string }> = {
  crit: { kleur: K.rood, vlak: '#FDECEA', label: 'Direct nakijken' },
  warn: { kleur: K.oranje, vlak: '#FEF3E6', label: 'Nakijken' },
  ok: { kleur: K.groen, vlak: '#E6F4F1', label: 'In orde' },
  grijs: { kleur: K.stil, vlak: '#EDF1F2', label: 'Ter info' },
};

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** "Beste Erik," met de voornaam; zonder naam "Hallo,". */
export function aanhef(naam?: string | null, taal: 'nl' | 'en' = 'nl'): string {
  const voornaam = naam?.trim().split(/\s+/)[0]?.replace(/[,;:]+$/, '');
  const ok = voornaam && voornaam.length <= 40 && !voornaam.includes('@');
  if (taal === 'en') return ok ? `Dear ${voornaam},` : 'Hello,';
  return ok ? `Beste ${voornaam},` : 'Hallo,';
}

const VAST = {
  nl: {
    ref: 'Referentie',
    refUitleg: 'Met deze referentie vind je de melding terug in Qbicle.',
    meerInfo: 'Meer info',
    reden: 'Je ontvangt deze e-mail van Qbicle over je account of je aanvraag.',
    afmelden: 'Afmelden',
    handelsnaam: (h: string, n: string) => `${h} is een handelsnaam van ${n}`,
    automatisch: 'Dit bericht is automatisch verstuurd. Qbicle vraagt nooit per mail om je wachtwoord of betaalgegevens.',
    urgent: 'Direct nakijken',
  },
  en: {
    ref: 'Reference',
    refUitleg: 'Use this reference to find the notification in Qbicle.',
    meerInfo: 'More info',
    reden: 'You are receiving this email from Qbicle about your account or your request.',
    afmelden: 'Unsubscribe',
    handelsnaam: (h: string, n: string) => `${h} is a trade name of ${n}`,
    automatisch: 'This message was sent automatically. Qbicle never asks for your password or payment details by email.',
    urgent: 'Check now',
  },
};

/** Korte, vaste referentie bij een id (uuid): QB- en de eerste acht tekens. Ook zichtbaar in Qbicle. */
export function referentieVoor(id: string): string {
  return `QB-${id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

/**
 * Adres van het woordmerk, of null als een mailprogramma het niet kan ophalen. Alleen een openbaar
 * https-adres telt (geen localhost, privé-IP of .local/.test); anders zou Gmail een kapot
 * afbeeldingsicoon tonen en zetten we alleen de tekst "Qbicle" in de kop. Een data:-adres mag
 * alleen voor de voorbeeldbestanden (mail-voorbeeld-cli), niet in verstuurde mail.
 */
export function logoUrlVoor(omg: Pick<MailOmgeving, 'appOrigin' | 'logoUrl' | 'logoBereikbaar'>): string | null {
  if (omg.logoBereikbaar === false) return null;
  const url = omg.logoUrl?.trim() || `${omg.appOrigin.replace(/\/+$/, '')}/static/woordmerk-mail.png`;
  if (url.startsWith('data:image/png;base64,')) return url;
  return isOpenbaarHttps(url) ? url : null;
}

export function isOpenbaarHttps(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h.includes('.') || h === 'localhost' || /\.(localhost|local|test|internal|lan|home|example|invalid)$/.test(h)) return false;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) return false;
  if (h.includes(':')) return false; // IPv6-adres: nooit als logo-adres
  return true;
}

/** Kop links: het woordmerk als het kan laden, anders netjes de tekst (nooit een kapot icoon). */
function logoHtml(omg: Pick<MailOmgeving, 'appOrigin' | 'logoUrl' | 'logoBereikbaar'>): string {
  const url = logoUrlVoor(omg);
  const tekst = `font-family:${KOPLETTER};font-size:22px;font-weight:700;line-height:44px;color:#FFFFFF;letter-spacing:-0.01em;`;
  if (!url) return `<span style="${tekst}">Qbicle</span>`;
  // Alt-tekst in dezelfde stijl: als het mailprogramma afbeeldingen blokkeert (Outlook doet dat vaak), staat er gewoon "Qbicle".
  return `<img src="${esc(url)}" width="104" height="44" alt="Qbicle" style="display:block;width:104px;height:44px;border:0;outline:none;text-decoration:none;${tekst}">`;
}

const datumTijd = (d: Date) =>
  new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' }).format(d);

/** Tekst met losse links: escapen en de links klikbaar maken. */
function metLinks(t: string): string {
  return esc(t).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)'"]/g, (u) => `<a class="q-link" href="${u}" style="color:${K.petrol};text-decoration:underline;word-break:break-all;">${u}</a>`);
}

function knopHtml(k: MailKnop): string {
  const s = k.soort ?? 'hoofd';
  const vol = s === 'hoofd';
  const kleur = s === 'waarschuwing' ? K.rood : K.petrol;
  return `<td class="q-knop${vol ? '' : s === 'waarschuwing' ? '-rand q-rood' : '-rand'}" align="center" bgcolor="${vol ? kleur : '#FFFFFF'}" style="border-radius:8px;background:${vol ? kleur : '#FFFFFF'};${vol ? '' : `border:1.5px solid ${kleur};`}">
<a href="${esc(k.href)}" target="_blank" style="display:inline-block;padding:12px 22px;font-family:${LETTER};font-size:15px;font-weight:600;line-height:20px;color:${vol ? '#FFFFFF' : kleur};text-decoration:none;border-radius:8px;">${esc(k.label)}</a></td>`;
}

function blokHtml(b: MailBlok): string {
  if (b.soort === 'alinea') {
    return `<tr><td class="q-stil q-pad" style="padding:0 32px 16px 32px;font-family:${LETTER};font-size:15px;line-height:24px;color:${K.stil};">${metLinks(b.tekst).replace(/\n/g, '<br>')}</td></tr>`;
  }
  if (b.soort === 'lijst') {
    const rijen = b.regels
      .map(
        (r, i) => `<tr><td style="padding:12px 16px;${i ? `border-top:1px solid ${K.rand};` : ''}font-family:${LETTER};font-size:15px;line-height:22px;color:${K.tekst};" class="q-tekst">
${r.urgent ? `<span style="display:inline-block;margin:0 6px 2px 0;padding:1px 8px;border-radius:999px;background:#FDECEA;color:${K.rood};font-size:12px;font-weight:600;line-height:18px;">Direct nakijken</span>` : ''}${metLinks(r.tekst)}${r.ref ? `<br><span class="q-stil" style="font-family:${MONO};font-size:12px;line-height:18px;color:${K.stil};">${esc(r.ref)}</span>` : ''}</td></tr>`,
      )
      .join('');
    return `<tr><td class="q-pad" style="padding:0 32px 20px 32px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="q-vlak" style="border:1px solid ${K.rand};border-radius:10px;background:${K.vlak};">${rijen}</table></td></tr>`;
  }
  // Knoppen naast elkaar; op een smal scherm vallen ze onder elkaar (q-knoppen).
  const cellen = b.knoppen.map((k, i) => `${i ? '<td width="12" style="width:12px;font-size:0;line-height:0;">&nbsp;</td>' : ''}${knopHtml(k)}`).join('');
  return `<tr><td class="q-pad" style="padding:8px 32px 20px 32px;"><table role="presentation" cellpadding="0" cellspacing="0" class="q-knoppen"><tr>${cellen}</tr></table></td></tr>`;
}

/** Voettekst, gelijk in elke mail. */
function voetRegels(o: MailOpmaak, omg: MailOmgeving): { reden: string; links: { label: string; href: string }[]; bedrijf: string } {
  const l = omg.leverancier;
  const v = VAST[o.taal ?? 'nl'];
  const bedrijf = [v.handelsnaam(l.handelsnaam, l.naam), [l.adres, l.postcodePlaats].filter(Boolean).join(', '), l.kvk ? `KvK ${l.kvk}` : '']
    .filter(Boolean)
    .join(' · ');
  const links: { label: string; href: string }[] = [];
  if (o.instellingen) links.push(o.instellingen);
  if (o.afmelden) links.push({ label: v.afmelden, href: o.afmelden });
  return { reden: o.reden ?? v.reden, links, bedrijf };
}

export interface GemaakteMail {
  html: string;
  text: string;
}

/** Maakt de HTML en de platte tekst uit de opmaak. */
export function maakMail(subject: string, o: MailOpmaak, naam: string | null | undefined, omg: MailOmgeving): GemaakteMail {
  return { html: maakHtml(subject, o, naam, omg), text: maakTekst(o, naam, omg) };
}

export function maakHtml(subject: string, o: MailOpmaak, naam: string | null | undefined, omg: MailOmgeving): string {
  const voet = voetRegels(o, omg);
  const v = VAST[o.taal ?? 'nl'];
  const ernst = o.ernst ? ERNST[o.ernst] : null;
  const voorvertoning = o.voorvertoning ?? o.kop ?? subject;
  const ref =
    o.referentie || o.datum
      ? `<tr><td class="q-pad" style="padding:4px 32px 28px 32px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="q-stil q-lijn" style="border-top:1px solid ${K.rand};padding-top:16px;font-family:${LETTER};font-size:13px;line-height:20px;color:${K.stil};">${
          o.referentie ? `${v.ref} <span class="q-tekst" style="font-family:${MONO};font-size:13px;color:${K.tekst};font-weight:600;">${esc(o.referentie)}</span>` : ''
        }${o.referentie && o.datum ? ' &middot; ' : ''}${o.datum ? esc(datumTijd(o.datum)) : ''}${o.referentie ? `<br>${esc(v.refUitleg)}` : ''}</td></tr></table></td></tr>`
      : '';
  const meerInfo = o.meerInfo
    ? `<tr><td class="q-pad" style="padding:0 32px 20px 32px;font-family:${LETTER};font-size:14px;line-height:22px;"><a class="q-link" href="${esc(o.meerInfo.href)}" target="_blank" style="color:${K.petrol};font-weight:600;text-decoration:underline;">${esc(o.meerInfo.label ?? v.meerInfo)}</a></td></tr>`
    : '';
  return `<!doctype html>
<html lang="${o.taal ?? 'nl'}" xmlns="http://www.w3.org/1999/xhtml"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="x-ua-compatible" content="ie=edge">
<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${esc(subject)}</title>
<style>
body{margin:0!important;padding:0!important;width:100%!important;-webkit-text-size-adjust:100%;}
a{color:${K.petrol};}
@media (max-width:600px){.q-pad{padding-left:20px!important;padding-right:20px!important;}.q-knoppen td{display:block!important;width:100%!important;}.q-knoppen td a{display:block!important;}.q-knoppen td[width="12"]{height:10px!important;}}
@media (prefers-color-scheme:dark){
.q-body,.q-buiten{background:${K.nacht}!important;}
.q-kaart{background:#0F3550!important;border-color:#1D4A66!important;}
.q-tekst,.q-kop{color:#EEF4F3!important;}
.q-stil{color:#B8CCD0!important;}
.q-vlak{background:#0C2C42!important;border-color:#1D4A66!important;}
.q-knop-rand{background:transparent!important;border-color:#8FD3CC!important;}.q-knop-rand a{color:#8FD3CC!important;}
.q-knop-rand.q-rood{border-color:#FF9C92!important;}.q-knop-rand.q-rood a{color:#FF9C92!important;}
.q-link{color:#8FD3CC!important;}
.q-lijn{border-color:#1D4A66!important;}
.q-voet,.q-voet a{color:#B8CCD0!important;}
}
</style></head>
<body class="q-body" style="margin:0;padding:0;background:${K.mist};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${esc(voorvertoning)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="q-buiten" bgcolor="${K.mist}" style="background:${K.mist};"><tr><td align="center" style="padding:28px 12px;">
<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="q-kaart" style="max-width:560px;background:#FFFFFF;border:1px solid ${K.rand};border-radius:14px;overflow:hidden;">
<tr><td bgcolor="${K.nacht}" style="background:${K.nacht};padding:20px 32px;" class="q-pad">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td align="left" valign="middle" height="44" style="height:44px;">${logoHtml(omg)}</td>
${o.label ? `<td align="right" valign="middle" style="font-family:${LETTER};font-size:13px;line-height:18px;color:${K.salie};font-weight:600;">${esc(o.label)}</td>` : ''}
</tr></table></td></tr>
<tr><td style="height:28px;line-height:28px;font-size:0;">&nbsp;</td></tr>
${o.zonderAanhef ? '' : `<tr><td class="q-tekst q-pad" style="padding:0 32px 14px 32px;font-family:${LETTER};font-size:15px;line-height:24px;color:${K.tekst};">${esc(aanhef(naam, o.taal))}</td></tr>`}
${ernst ? `<tr><td class="q-pad" style="padding:0 32px 10px 32px;"><span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${ernst.vlak};color:${ernst.kleur};font-family:${LETTER};font-size:12px;font-weight:700;line-height:18px;letter-spacing:.02em;">${esc(o.ernstLabel ?? ernst.label)}</span></td></tr>` : ''}
${o.getal ? `<tr><td class="q-pad" style="padding:0 32px 12px 32px;font-family:${KOPLETTER};font-size:44px;line-height:48px;font-weight:700;color:${o.getal.kleur ?? K.petrol};">${esc(o.getal.waarde)}${o.getal.eenheid ? `<span class="q-stil" style="font-family:${LETTER};font-size:15px;font-weight:500;color:${K.stil};"> ${esc(o.getal.eenheid)}</span>` : ''}</td></tr>` : ''}
${o.kop ? `<tr><td class="q-kop q-pad" style="padding:0 32px 14px 32px;font-family:${KOPLETTER};font-size:21px;line-height:29px;font-weight:700;color:${K.nacht};">${metLinks(o.kop)}</td></tr>` : ''}
${o.blokken.map(blokHtml).join('\n')}
${meerInfo}
${ref || '<tr><td style="height:8px;line-height:8px;font-size:0;">&nbsp;</td></tr>'}
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;"><tr><td class="q-voet q-pad" style="padding:20px 32px 8px 32px;font-family:${LETTER};font-size:12px;line-height:19px;color:${K.stil};">
${esc(voet.reden)}${voet.links.length ? `<br>${voet.links.map((l) => `<a href="${esc(l.href)}" target="_blank" style="color:${K.stil};text-decoration:underline;">${esc(l.label)}</a>`).join(' &middot; ')}` : ''}
<br><br>${esc(voet.bedrijf)}<br>${esc(v.automatisch)}
</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`;
}

export function maakTekst(o: MailOpmaak, naam: string | null | undefined, omg: MailOmgeving): string {
  const voet = voetRegels(o, omg);
  const v = VAST[o.taal ?? 'nl'];
  const delen: string[] = [];
  if (o.label) delen.push(`Qbicle · ${o.label}`);
  if (!o.zonderAanhef) delen.push(aanhef(naam, o.taal));
  if (o.getal) delen.push(`${o.getal.waarde}${o.getal.eenheid ? ` ${o.getal.eenheid}` : ''}`);
  const kop = [o.ernst ? `[${o.ernstLabel ?? ERNST[o.ernst].label}]` : '', o.kop ?? ''].filter(Boolean).join(' ');
  if (kop) delen.push(kop);
  for (const b of o.blokken) {
    if (b.soort === 'alinea') delen.push(b.tekst);
    else if (b.soort === 'lijst') delen.push(b.regels.map((r) => `- ${r.urgent ? '[Direct nakijken] ' : ''}${r.tekst}${r.ref ? ` (${r.ref})` : ''}`).join('\n'));
    else delen.push(b.knoppen.map((k) => `${k.label}:\n${k.href}`).join('\n\n'));
  }
  if (o.meerInfo) delen.push(`${o.meerInfo.label ?? v.meerInfo}:\n${o.meerInfo.href}`);
  if (o.referentie || o.datum) {
    delen.push([o.referentie ? `${v.ref}: ${o.referentie}` : '', o.datum ? datumTijd(o.datum) : ''].filter(Boolean).join(' · '));
  }
  const voetTekst = ['--', voet.reden, ...voet.links.map((l) => `${l.label}: ${l.href}`), voet.bedrijf].join('\n');
  return `${delen.join('\n\n')}\n\n${voetTekst}\n`;
}

const URL_REGEL = /^(https?:\/\/\S+)$/;
const LABEL_URL = /^(.{2,80}?):\s*(https?:\/\/\S+)$/;

/**
 * Zet een bestaande platte-tekstmail om naar de opmaak, zodat elke mail er hetzelfde uitziet,
 * ook mail die (nog) geen eigen opmaak heeft. Regels:
 * - alinea's = blokken gescheiden door een lege regel;
 * - regels die met "- " beginnen = een lijst;
 * - een losse link, met de regel ervoor eindigend op ":" als tekst, wordt een knop
 *   ("Bekijk het overzicht:\nhttps://..." of "Opzeggen: https://...");
 * - een korte eerste alinea wordt de kop.
 */
export function tekstNaarOpmaak(text: string): MailOpmaak {
  const blokken: MailBlok[] = [];
  let knoppen = 0;
  // Een eigen aanhef in de tekst ("Hallo," of "Beste Anna,") vervalt: het sjabloon zet hem er zelf in.
  const zonderAanhef = text.replace(/\r\n/g, '\n').replace(/^\s*(Hallo|Hoi|Beste [^\n,]{1,40}|Hello|Dear [^\n,]{1,40}),\s*\n/, '');
  const alineas = zonderAanhef.split(/\n{2,}/).map((a) => a.trim()).filter(Boolean);
  for (const alinea of alineas) {
    const regels = alinea.split('\n').map((r) => r.trimEnd());
    let tekst: string[] = [];
    let lijst: MailRegel[] = [];
    const sluitTekst = () => {
      if (tekst.length) blokken.push({ soort: 'alinea', tekst: tekst.join('\n') });
      tekst = [];
    };
    const sluitLijst = () => {
      if (lijst.length) blokken.push({ soort: 'lijst', regels: lijst });
      lijst = [];
    };
    for (const r of regels) {
      const los = URL_REGEL.exec(r.trim());
      const metLabel = LABEL_URL.exec(r.trim());
      if (/^- /.test(r)) {
        sluitTekst();
        const t = r.slice(2);
        const urgent = t.startsWith('[Direct nakijken] ');
        lijst.push({ tekst: urgent ? t.slice(18) : t, ...(urgent ? { urgent } : {}) });
        continue;
      }
      sluitLijst();
      if (los) {
        const vorige = tekst[tekst.length - 1];
        const label = vorige && vorige.endsWith(':') && vorige.length <= 80 ? (tekst.pop()!.slice(0, -1) as string) : 'Openen in Qbicle';
        sluitTekst();
        blokken.push({ soort: 'knoppen', knoppen: [{ label, href: los[1]!, soort: knoppen++ ? 'tweede' : 'hoofd' }] });
        continue;
      }
      if (metLabel && !/\s(https?:)/.test(metLabel[1]!)) {
        sluitTekst();
        blokken.push({ soort: 'knoppen', knoppen: [{ label: metLabel[1]!, href: metLabel[2]!, soort: knoppen++ ? 'tweede' : 'hoofd' }] });
        continue;
      }
      tekst.push(r);
    }
    sluitTekst();
    sluitLijst();
  }
  // Een korte eerste zin (zonder link) wordt de kop; de rest blijft uitleg.
  const eerste = blokken[0];
  if (eerste?.soort === 'alinea' && eerste.tekst.length <= 140 && !eerste.tekst.includes('\n') && !/https?:/.test(eerste.tekst)) {
    blokken.shift();
    return { kop: eerste.tekst, blokken };
  }
  return { blokken };
}

/**
 * Kijkt of het logo echt te laden is: een openbaar https-adres dat een afbeelding teruggeeft.
 * Alleen dan komt het als afbeelding in de mail; anders zou bijv. iPhone Mail een vakje met een
 * vraagteken tonen.
 */
export async function logoIsBereikbaar(url: string, f: typeof fetch = fetch, timeoutMs = 4000): Promise<boolean> {
  if (!isOpenbaarHttps(url)) return false;
  try {
    const res = await f(url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
    const soort = res.headers.get('content-type') ?? '';
    await res.body?.cancel().catch(() => undefined);
    return res.ok && soort.startsWith('image/');
  } catch {
    return false;
  }
}
