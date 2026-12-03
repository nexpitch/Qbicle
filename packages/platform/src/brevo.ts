import { ConsoleMailer, opgemaakt, type Mail, type Mailer } from './mailer.ts';
import { DEFAULT_CONFIG } from './context.ts';
import { logoIsBereikbaar, logoUrlVoor, type MailOmgeving } from './mailsjabloon.ts';

/**
 * Verzenden via Brevo (EU), Transactional Email API v3:
 *   POST https://api.brevo.com/v3/smtp/email   header: api-key
 *
 * De API-sleutel komt alleen uit de omgeving (BREVO_API_KEY). Hij staat nooit in
 * code of repository en komt nooit in logs of foutmeldingen.
 */
export const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

export interface BrevoOptions {
  apiKey: string;
  from: { email: string; name: string };
  replyTo?: string;
  /** Brevo verwerkt de mail maar bezorgt hem niet (header X-Sib-Sandbox: drop). Voor testen. */
  sandbox?: boolean;
  timeoutMs?: number;
  /** Aantal extra pogingen bij 429 of 5xx. */
  retries?: number;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Gedeeld mailsjabloon (logo, aanhef, voettekst). Zonder: de mail gaat ongewijzigd (tests, mail:test). */
  sjabloon?: MailOmgeving;
  /** Controle of het logo-adres een afbeelding teruggeeft (standaard logoIsBereikbaar). Uitkomst wordt bewaard. */
  controleerLogo?: (url: string) => Promise<boolean>;
}

export class MailError extends Error {}

export class BrevoMailer implements Mailer {
  readonly #apiKey: string;
  readonly #opts: Required<Omit<BrevoOptions, 'apiKey' | 'replyTo' | 'sjabloon' | 'controleerLogo'>> & { replyTo?: string; sjabloon?: MailOmgeving };
  readonly #controleerLogo: (url: string) => Promise<boolean>;
  #logo: { url: string; ok: boolean; tot: number } | null = null;

  constructor(opts: BrevoOptions) {
    if (!opts.apiKey?.trim()) throw new MailError('BREVO_API_KEY ontbreekt.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(opts.from.email)) {
      throw new MailError('Zet QBICLE_MAIL_FROM op een geldig afzenderadres (geverifieerd in Brevo).');
    }
    this.#apiKey = opts.apiKey.trim();
    this.#opts = {
      from: opts.from,
      sandbox: opts.sandbox ?? false,
      timeoutMs: opts.timeoutMs ?? 10_000,
      retries: opts.retries ?? 2,
      fetch: opts.fetch ?? fetch,
      sleep: opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
      ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
      ...(opts.sjabloon ? { sjabloon: opts.sjabloon } : {}),
    };
    this.#controleerLogo = opts.controleerLogo ?? ((url) => logoIsBereikbaar(url));
  }

  /** Logo alleen als het aantoonbaar laadt; uitkomst 6 uur bewaren (mislukt: 10 minuten). */
  async #sjabloonMetLogo(omg: MailOmgeving): Promise<MailOmgeving> {
    const url = logoUrlVoor(omg);
    if (!url || url.startsWith('data:')) return omg;
    const nu = Date.now();
    if (!this.#logo || this.#logo.url !== url || this.#logo.tot < nu) {
      const ok = await this.#controleerLogo(url).catch(() => false);
      this.#logo = { url, ok, tot: nu + (ok ? 6 * 3600_000 : 10 * 60_000) };
    }
    return { ...omg, logoBereikbaar: this.#logo.ok };
  }

  /** Nooit de sleutel tonen, ook niet bij console.log(mailer). */
  toJSON(): Record<string, unknown> {
    return { soort: 'brevo', afzender: this.#opts.from.email, sandbox: this.#opts.sandbox };
  }

  async send(input: Mail): Promise<void> {
    const mail = this.#opts.sjabloon ? opgemaakt(input, await this.#sjabloonMetLogo(this.#opts.sjabloon)) : input;
    const headers: Record<string, string> = {
      'api-key': this.#apiKey,
      'content-type': 'application/json',
      accept: 'application/json',
    };
    if (this.#opts.sandbox) headers['X-Sib-Sandbox'] = 'drop';
    const body = JSON.stringify({
      sender: this.#opts.from,
      to: [{ email: mail.to }],
      subject: mail.subject,
      textContent: mail.text,
      ...(mail.html ? { htmlContent: mail.html } : {}),
      ...(mail.headers && Object.keys(mail.headers).length ? { headers: mail.headers } : {}),
      ...(this.#opts.replyTo ? { replyTo: { email: this.#opts.replyTo } } : {}),
      tags: [mail.tag ?? 'qbicle-transactioneel'],
    });

    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await this.#opts.fetch(BREVO_ENDPOINT, {
          method: 'POST',
          headers,
          body,
          signal: AbortSignal.timeout(this.#opts.timeoutMs),
        });
      } catch (err) {
        if (attempt < this.#opts.retries) {
          await this.#opts.sleep(500 * 2 ** attempt);
          continue;
        }
        throw new MailError(`Brevo niet bereikbaar: ${(err as Error).name}`);
      }
      if (res.ok) return;
      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt < this.#opts.retries) {
        await this.#opts.sleep(500 * 2 ** attempt);
        continue;
      }
      // Alleen status en Brevo-foutcode; geen headers of verzoek (daar zit de sleutel in).
      // Brevo's eigen melding (bijv. "unrecognised IP address" of "sender not valid") helpt bij
      // de diagnose en bevat nooit de sleutel; voor de zekerheid toch gefilterd.
      let code = '';
      try {
        const j = (await res.json()) as { code?: unknown; message?: unknown };
        if (typeof j.code === 'string') code = ` (${j.code.slice(0, 60)})`;
        if (typeof j.message === 'string') code += `: ${j.message.replace(/xkeysib-[A-Za-z0-9-]+/g, '<sleutel>').slice(0, 200)}`;
      } catch {
        /* geen JSON */
      }
      throw new MailError(`Brevo weigerde de mail: HTTP ${res.status}${code}`);
    }
  }
}

/** Eén regel voor de opstartlog: waar gaat de mail heen? Zonder sleutel. */
export function describeMailer(mailer: Mailer): string {
  if (mailer instanceof BrevoMailer) {
    const j = mailer.toJSON();
    return `mail via Brevo, afzender ${String(j.afzender)}${j.sandbox ? ' (SANDBOX: Brevo bezorgt niets)' : ''}`;
  }
  return 'mail NIET via Brevo: links verschijnen in de Terminal (echte mail: QBICLE_ECHTE_MAIL=aan bash scripts/klantomgeving.sh)';
}

/**
 * Kiest de mailer op basis van de omgeving:
 * - BREVO_API_KEY gezet: verzenden via Brevo (QBICLE_MAIL_FROM verplicht).
 * - Geen sleutel: mail naar de console, maar alleen buiten productie. In
 *   productie zou de console inloglinks in de logs zetten, dus dan weigeren we te starten.
 */
export function mailerFromEnv(env: Record<string, string | undefined> = process.env): Mailer {
  const apiKey = env.QBICLE_MAIL_CONSOLE === 'aan' && env.NODE_ENV !== 'production' ? '' : env.BREVO_API_KEY?.trim();
  if (!apiKey) {
    if (env.NODE_ENV === 'production') {
      throw new MailError('BREVO_API_KEY ontbreekt; in productie gaat mail nooit naar de console.');
    }
    return new ConsoleMailer();
  }
  const opts: BrevoOptions = {
    apiKey,
    from: { email: env.QBICLE_MAIL_FROM?.trim() ?? '', name: env.QBICLE_MAIL_FROM_NAME?.trim() || 'Qbicle' },
    sandbox: env.QBICLE_MAIL_SANDBOX === 'aan',
    sjabloon: mailOmgevingFromEnv(env),
  };
  // Lokaal: sleutel wel, afzender nog niet ingesteld? Dan niet crashen maar naar de console.
  if (env.NODE_ENV !== 'production' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(opts.from.email)) {
    console.warn('QBICLE_MAIL_FROM ontbreekt of is ongeldig: mail gaat voorlopig naar de console in plaats van naar Brevo.');
    return new ConsoleMailer();
  }
  const replyTo = env.QBICLE_MAIL_REPLY_TO?.trim();
  if (replyTo) opts.replyTo = replyTo;
  const mailer = new BrevoMailer(opts);
  if (env.NODE_ENV === 'production' && !/^https:\/\/(?!localhost|127\.|0\.0\.0\.0)/i.test(env.QBICLE_APP_ORIGIN?.trim() ?? '')) {
    // Anders gaan er mails uit met links naar http://localhost (zoals in de testmail van 2-12-2026).
    throw new MailError('Zet QBICLE_APP_ORIGIN op het echte https-adres van de app (bijv. https://app.qbicle.nl); anders wijzen links in mails naar localhost.');
  }
  return mailer;
}

/**
 * Omgeving van het mailsjabloon: basisadres voor links en het logo, en de gegevens van Nexpitch BV.
 * QBICLE_MAIL_LOGO_URL: ander vast adres voor het woordmerk (bijv. als de app lokaal op http draait
 * en mailprogramma's localhost niet kunnen bereiken).
 */
export function mailOmgevingFromEnv(env: Record<string, string | undefined> = process.env): MailOmgeving {
  const s = DEFAULT_CONFIG.supplier;
  return {
    appOrigin: env.QBICLE_APP_ORIGIN?.trim() || DEFAULT_CONFIG.appOrigin,
    ...(env.QBICLE_MAIL_LOGO_URL?.trim() ? { logoUrl: env.QBICLE_MAIL_LOGO_URL.trim() } : {}),
    leverancier: {
      naam: env.QBICLE_LEVERANCIER_NAAM?.trim() || s.naam,
      handelsnaam: s.handelsnaam,
      kvk: env.QBICLE_KVK_NUMMER?.trim() || s.kvk,
      adres: env.QBICLE_LEVERANCIER_ADRES?.trim() || s.adres,
      postcodePlaats: env.QBICLE_LEVERANCIER_POSTCODE_PLAATS?.trim() || s.postcodePlaats,
    },
  };
}
