import type pg from 'pg';
import type { Mailer } from './mailer.ts';
import type { TxtResolver } from './dns.ts';
import type { Catalog } from './catalog.ts';
import type { PaymentProvider } from './payments.ts';
import type { ViesClient } from './btw.ts';
import type { AanmeldConfig } from './oidc.ts';
import type { Kluis } from './kluis.ts';
import type { IpBron } from './poortscan.ts';
import type { AansluitingBron } from './aansluiting.ts';
import type { Prober } from '@qbicle/aansluiting';

export interface PlatformConfig {
  /** Basisadres van de web-app, bijv. https://app.qbicle.nl (voor links in e-mails). */
  appOrigin: string;
  /** Eigen ingang van Qbicle Audit, bijv. https://audit.qbicle.nl. Leeg: zelfde adres als de app (lokaal /audit). */
  auditOrigin?: string;
  loginTokenMinutes: number;
  sessionIdleDays: number;
  sessionMaxDays: number;
  invitationDays: number;
  domainMailHours: number;
  /** Na zoveel dagen zonder geslaagde hercontrole vervalt een DNS-verificatie. */
  dnsReverifyDays: number;
  /** Zo lang blijft een registratie geldig als de inloglink nog niet gebruikt is. */
  signupHours: number;
  /**
   * Leverancier op de factuur: Qbicle is een handelsnaam van Nexpitch BV (Erik, 27-11-2026).
   * KvK, btw-nummer en adres komen uit de omgeving (QBICLE_KVK_NUMMER, QBICLE_BTW_NUMMER, ...).
   * Het btw-nummer gaat ook mee naar VIES, zodat die een consultatienummer teruggeeft.
   */
  supplier: SupplierDetails;
  /** Zo lang (dagen) telt een geldige VIES-controle voor btw verleggen; daarna eerst opnieuw controleren. */
  vatCheckMaxDays: number;
}

export interface SupplierDetails {
  /** Rechtspersoon, bijv. Nexpitch BV. */
  naam: string;
  /** Handelsnaam waaronder we leveren, bijv. Qbicle. */
  handelsnaam: string;
  kvk: string | null;
  btwNummer: string | null;
  adres: string | null;
  postcodePlaats: string | null;
}

export const DEFAULT_CONFIG: PlatformConfig = {
  appOrigin: 'http://localhost:3000',
  loginTokenMinutes: 15,
  sessionIdleDays: 7,
  sessionMaxDays: 30,
  invitationDays: 7,
  domainMailHours: 24,
  dnsReverifyDays: 30,
  signupHours: 24,
  // Gegevens van Nexpitch BV zoals Erik ze aanleverde (27-11-2026). Adres "op dit moment": wijzig via QBICLE_LEVERANCIER_ADRES.
  supplier: { naam: 'Nexpitch BV', handelsnaam: 'Qbicle', kvk: '62097563', btwNummer: 'NL854647910B01', adres: 'Maasdijk 3', postcodePlaats: '6624 KN Heerewaarden' },
  vatCheckMaxDays: 31,
};

/** Alles wat de platformlogica van buiten nodig heeft; in tests vervangen. */
export interface Platform {
  pool: pg.Pool;
  mailer: Mailer;
  /**
   * Waar de mail heen gaat. 'console' = lokale testmodus: links staan in de Terminal en er gaat
   * geen echte mail uit. De web-app zegt dat er dan bij, zodat "verstuurd" niet misleidt.
   */
  mailMode?: 'brevo' | 'console';
  /** Eén regel voor de opstartlog (zonder sleutel), zie describeMailer. */
  mailDescription?: string;
  dns: TxtResolver;
  config: PlatformConfig;
  /** Prijzen en pakketten (config/abonnementen.json). */
  catalog: Catalog;
  /** Betaalprovider: nu testbetaling, later Mollie. */
  payments: PaymentProvider;
  /** VIES-btw-nummercheck van de EU. Zonder: elke controle telt als storing (dus geen 0%). */
  vies?: ViesClient;
  /** Registreren en inloggen met Microsoft of Google (zie oidc.ts). Zonder: alleen e-mail. */
  aanmelden?: AanmeldConfig;
  /** Alleen voor tests: vervangt fetch naar het token-endpoint van Microsoft/Google. */
  oidcFetch?: typeof fetch;
  /** Kluis voor geheimen die we terug moeten lezen (webhook-adressen). Zonder: geen Teams/Slack. */
  kluis?: Kluis;
  /** Algemene webhook (Zapier, Make, eigen systeem) aan? Feature-vlag QBICLE_WEBHOOK_AAN, uit tot na de pentest. */
  webhookAan?: boolean;
  /** Wie een mail krijgt bij een nieuwe offerte-aanvraag (QBICLE_OFFERTE_MELDING_AAN). Leeg: alle actieve cockpit-beheerders. */
  offerteMeldingAan?: string[];
  /** RIPE/RDAP, reverse DNS en webbestand voor de poortscan. Zonder: de echte bronnen. */
  ipbron?: IpBron;
  /** Reverse DNS (PTR) voor de afzenders in DMARC-rapporten. Zonder: de DNS van het systeem. */
  ptr?: (ip: string) => Promise<string[]>;
  /** Openbare bronnen voor het herkennen van de kantooraansluiting (RDAP, PTR, ASN); in tests vervangen. */
  aansluitingBron?: AansluitingBron;
  /** Alleen voor tests: vervangt de TCP-handdruk van de bereikbaarheidscheck. */
  aansluitingProber?: Prober;
}
