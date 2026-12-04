/**
 * Eén inkomend bericht op het ontvangstadres van Qbicle (rapport.qbicle.nl), los van hoe het
 * binnenkwam (Brevo Inbound Parsing of ruwe MIME). Gedeeld door Mail namens jou (DMARC) en
 * Back-up-bewijs. De inhoud zelf bewaren we nooit: elke dienst haalt eruit wat hij nodig heeft.
 */
export interface Bijlage {
  naam: string;
  /** MIME-type zoals de afzender het opgaf (kan ontbreken of onjuist zijn). */
  type: string;
  /** Grootte in bytes zoals opgegeven, of de echte grootte als de inhoud er al is. */
  grootte: number;
  /** Inhoud, als die al in het bericht zat (MIME). Bij Brevo: via ophalen(). */
  inhoud?: Buffer;
  /** Haalt de inhoud op (Brevo: via de API, met een maximum). */
  ophalen?: () => Promise<Buffer>;
}

/** Kopregels, naam in kleine letters, in de volgorde van het bericht (bovenste eerst). */
export type Koppen = Map<string, string[]>;

export interface InkomendBericht {
  /** Uniek per bericht (Message-ID, anders een hash): voor idempotentie. */
  berichtId: string;
  /** Afzender (alleen het adres, kleine letters). */
  van: string;
  /** Alle adressen waaraan het bericht gericht was (kleine letters). */
  aan: string[];
  onderwerp: string;
  /** Platte tekst; uit de html gehaald als er geen tekst was. */
  tekst: string;
  /** Date-header, anders het ontvangstmoment. */
  datum: Date;
  bijlagen: Bijlage[];
  /** Kopregels van het bericht, als de ontvangstroute ze meegeeft (voor de afzendercontrole). */
  koppen?: Koppen;
  /** Via welke route het binnenkwam. De afzendercontrole vertrouwt alleen een route die live getest is. */
  route?: 'brevo' | 'mime';
}

/** Grenzen, zodat een bericht nooit het geheugen of de schijf kan vullen. */
export const GRENZEN = {
  /** Ruwe MIME. */
  berichtBytes: 25 * 1024 * 1024,
  /** Eén bijlage (ingepakt). */
  bijlageBytes: 10 * 1024 * 1024,
  /** Uitgepakt (gzip/zip): tegen zip-bommen. */
  uitgepaktBytes: 30 * 1024 * 1024,
  bijlagen: 20,
  tekstTekens: 200_000,
} as const;

export class OntvangstFout extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OntvangstFout';
  }
}

/** Haalt het kale adres uit "Naam <adres@x.nl>" en maakt het klein. Leeg als het geen adres is. */
export function kaalAdres(s: string | undefined | null): string {
  if (!s) return '';
  const m = s.match(/<([^<>\s]+@[^<>\s]+)>/) ?? s.match(/([^\s<>"',;:]+@[^\s<>"',;:]+)/);
  return (m?.[1] ?? '').trim().toLowerCase();
}

/** Html naar platte tekst, simpel en veilig (geen parser, geen scripts). */
export function htmlNaarTekst(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}
