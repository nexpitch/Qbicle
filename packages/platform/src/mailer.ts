/**
 * Uitgaande e-mail achter één interface: BrevoMailer (productie, zie brevo.ts),
 * ConsoleMailer (lokaal, zonder sleutel) en MemoryMailer (tests).
 */
import { maakMail, tekstNaarOpmaak, type MailOmgeving, type MailOpmaak } from './mailsjabloon.ts';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  /**
   * Optioneel: dezelfde inhoud als eenvoudige HTML (alleen voor mail met een knop, zoals de weekmail).
   * Geen afbeeldingen van buiten, geen tracking-pixels. De platte tekst blijft altijd mee gaan.
   */
  html?: string;
  /** Optioneel: extra headers, bijv. List-Unsubscribe (RFC 8058) bij de weekmail. */
  headers?: Record<string, string>;
  /** Optioneel: Brevo-tag om soorten mail uit elkaar te houden (standaard qbicle-transactioneel). */
  tag?: string;
  /**
   * Optioneel: de inhoud volgens het gedeelde mailsjabloon (mailsjabloon.ts). Dan maakt de mailer
   * er HTML én platte tekst van, met aanhef en vaste voettekst. Zonder opmaak en zonder html zet
   * de mailer de platte tekst zelf om (tekstNaarOpmaak), zodat elke mail hetzelfde oogt.
   */
  opmaak?: MailOpmaak;
  /** Naam van de ontvanger voor "Beste <voornaam>,". Leeg: de mailer zoekt hem op (LoggingMailer), anders "Hallo,". */
  naam?: string | null;
  /** Bij mail zonder eigen opmaak: klein label in de kop (bijv. "Inloggen") en waarom je de mail krijgt. */
  label?: string;
  reden?: string;
  /** Taal van aanhef en voettekst (standaard nl). */
  taal?: 'nl' | 'en';
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/**
 * Maakt de mail zoals hij de deur uitgaat: met opmaak HTML en tekst uit het sjabloon; met eigen
 * html ongewijzigd; anders de platte tekst omgezet naar het sjabloon (de tekst krijgt aanhef en voettekst).
 */
export function opgemaakt(mail: Mail, omg: MailOmgeving): Mail {
  if (mail.html && !mail.opmaak) return mail;
  const opmaak = mail.opmaak ?? { ...tekstNaarOpmaak(mail.text), ...(mail.label ? { label: mail.label } : {}), ...(mail.reden ? { reden: mail.reden } : {}), ...(mail.taal ? { taal: mail.taal } : {}) };
  const { html, text } = maakMail(mail.subject, opmaak, mail.naam, omg);
  return { ...mail, html, text };
}

export class MemoryMailer implements Mailer {
  readonly sent: Mail[] = [];
  async send(mail: Mail): Promise<void> {
    this.sent.push(mail);
  }
  last(to?: string): Mail | undefined {
    const list = to ? this.sent.filter((m) => m.to.toLowerCase() === to.toLowerCase()) : this.sent;
    return list[list.length - 1];
  }
}

export class ConsoleMailer implements Mailer {
  async send(mail: Mail): Promise<void> {
    console.log(`\n--- e-mail aan ${mail.to}: ${mail.subject}\n${mail.text}\n---\n`);
  }
}

/** Haalt een token uit een mailtekst (alleen voor tests en lokaal gebruik). */
export function extractToken(text: string, prefix: string): string | undefined {
  const m = text.match(new RegExp(`${prefix}[A-Za-z0-9_-]{43}`));
  return m?.[0];
}
