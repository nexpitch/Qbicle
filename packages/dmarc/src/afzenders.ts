/**
 * Afzenders herkennen: wie verstuurde mail namens het domein? We kijken naar wat in het
 * rapport staat (DKIM-domein d=, SPF-/envelopdomein) en naar de naam die bij het IP-adres
 * hoort (reverse DNS). Geen mailinhoud, geen probes naar de server: alleen DNS.
 *
 * De lijst is bewust klein en gericht op wat Nederlands MKB gebruikt. Onbekend blijft
 * "onbekend": we raden niet. De klant beantwoordt dan zelf "Is dit van jullie?".
 */

export type AfzenderSoort = 'maildienst' | 'nieuwsbrief' | 'boekhouding' | 'klantcontact' | 'webwinkel' | 'transactioneel' | 'hosting' | 'beveiliging' | 'onbekend';

export interface BekendeAfzender {
  sleutel: string;
  naam: string;
  soort: AfzenderSoort;
  /** Domeinen (en alles eronder) die bij deze dienst horen: in PTR, DKIM d= of envelopdomein. */
  domeinen: string[];
  /** Hoe je deze dienst goed instelt, in één zin (wordt de actie als hij nog niet klopt). */
  instellen: string;
}

export const SOORT_LABEL: Record<AfzenderSoort, string> = {
  maildienst: 'je maildienst',
  nieuwsbrief: 'nieuwsbrieven',
  boekhouding: 'facturen en boekhouding',
  klantcontact: 'klantcontact',
  webwinkel: 'webwinkel',
  transactioneel: 'automatische mail van een website of app',
  hosting: 'webhosting',
  beveiliging: 'mailbeveiliging of doorsturen',
  onbekend: 'onbekend',
};

const dkim = (waar: string) => `Zet in ${waar} de DKIM-ondertekening aan voor jullie domein en zet de records die ${waar} geeft in je DNS.`;

export const BEKENDE_AFZENDERS: BekendeAfzender[] = [
  { sleutel: 'google', naam: 'Google Workspace (Gmail)', soort: 'maildienst', domeinen: ['google.com', 'googlemail.com', '1e100.net', 'gappssmtp.com'], instellen: 'Zet in de Google-beheerconsole bij Gmail > Verificatie (DKIM) de ondertekening aan en zet het record in je DNS.' },
  { sleutel: 'microsoft', naam: 'Microsoft 365 (Outlook)', soort: 'maildienst', domeinen: ['outlook.com', 'protection.outlook.com', 'onmicrosoft.com', 'hotmail.com', 'office365.com'], instellen: 'Zet in Microsoft Defender bij E-mailverificatie > DKIM de ondertekening aan voor jullie domein (twee CNAME-records in je DNS).' },
  { sleutel: 'mailchimp', naam: 'Mailchimp', soort: 'nieuwsbrief', domeinen: ['mcsv.net', 'mcdlv.net', 'rsgsv.net', 'mailchimpapp.net', 'mandrillapp.com', 'mailchimp.com'], instellen: dkim('Mailchimp (Domains > Authenticate)') },
  { sleutel: 'brevo', naam: 'Brevo (Sendinblue)', soort: 'nieuwsbrief', domeinen: ['sendinblue.com', 'brevo.com', 'sib.email', 'brevosend.com', 'mailin.fr', 'sendibm1.com', 'sendibt2.com', 'sendibt3.com'], instellen: dkim('Brevo (Afzenders & domeinen)') },
  { sleutel: 'laposta', naam: 'Laposta', soort: 'nieuwsbrief', domeinen: ['laposta.nl', 'lapostamail.nl'], instellen: dkim('Laposta') },
  { sleutel: 'activecampaign', naam: 'ActiveCampaign (MailBlue)', soort: 'nieuwsbrief', domeinen: ['acems1.com', 'acems2.com', 'acems3.com', 'activecampaign.com', 'mailblue.nl', 'emsend1.com'], instellen: dkim('ActiveCampaign') },
  { sleutel: 'mailerlite', naam: 'MailerLite', soort: 'nieuwsbrief', domeinen: ['mailerlite.com', 'mlsend.com', 'mlsend2.com'], instellen: dkim('MailerLite') },
  { sleutel: 'hubspot', naam: 'HubSpot', soort: 'nieuwsbrief', domeinen: ['hubspotemail.net', 'hubspot.com', 'hs-analytics.net', 'hubspotservicehub.com'], instellen: dkim('HubSpot (Instellingen > Domeinen)') },
  { sleutel: 'exact', naam: 'Exact Online', soort: 'boekhouding', domeinen: ['exactonline.nl', 'exactonline.com', 'exact.com', 'exactonline.be'], instellen: dkim('Exact Online') },
  { sleutel: 'moneybird', naam: 'Moneybird', soort: 'boekhouding', domeinen: ['moneybird.com', 'moneybird.nl'], instellen: dkim('Moneybird (Instellingen > E-mail)') },
  { sleutel: 'twinfield', naam: 'Twinfield', soort: 'boekhouding', domeinen: ['twinfield.com', 'twinfield.nl', 'wolterskluwer.com'], instellen: dkim('Twinfield') },
  { sleutel: 'eboekhouden', naam: 'e-Boekhouden.nl', soort: 'boekhouding', domeinen: ['e-boekhouden.nl'], instellen: dkim('e-Boekhouden.nl') },
  { sleutel: 'snelstart', naam: 'SnelStart', soort: 'boekhouding', domeinen: ['snelstart.nl'], instellen: dkim('SnelStart') },
  { sleutel: 'afas', naam: 'AFAS', soort: 'boekhouding', domeinen: ['afas.nl', 'afasonline.nl', 'afasfocus.nl'], instellen: dkim('AFAS') },
  { sleutel: 'visma', naam: 'Visma', soort: 'boekhouding', domeinen: ['visma.com', 'visma.net', 'vismaonline.com'], instellen: dkim('Visma') },
  { sleutel: 'teamleader', naam: 'Teamleader', soort: 'klantcontact', domeinen: ['teamleader.eu', 'teamleader.be'], instellen: dkim('Teamleader') },
  { sleutel: 'salesforce', naam: 'Salesforce', soort: 'klantcontact', domeinen: ['salesforce.com', 'exacttarget.com', 'force.com'], instellen: dkim('Salesforce') },
  { sleutel: 'zendesk', naam: 'Zendesk', soort: 'klantcontact', domeinen: ['zendesk.com', 'zdsys.com'], instellen: dkim('Zendesk') },
  { sleutel: 'freshdesk', naam: 'Freshdesk', soort: 'klantcontact', domeinen: ['freshdesk.com', 'freshemail.io', 'freshworks.com'], instellen: dkim('Freshdesk') },
  { sleutel: 'shopify', naam: 'Shopify', soort: 'webwinkel', domeinen: ['shopify.com', 'shopifyemail.com'], instellen: dkim('Shopify (Instellingen > Meldingen > Afzender)') },
  { sleutel: 'lightspeed', naam: 'Lightspeed', soort: 'webwinkel', domeinen: ['lightspeedhq.com', 'webshopapp.com', 'seoshop.nl'], instellen: dkim('Lightspeed') },
  { sleutel: 'wix', naam: 'Wix', soort: 'webwinkel', domeinen: ['wix.com', 'wixemails.com', 'wixsite.com'], instellen: dkim('Wix') },
  { sleutel: 'sendgrid', naam: 'SendGrid (Twilio)', soort: 'transactioneel', domeinen: ['sendgrid.net', 'sendgrid.com'], instellen: dkim('SendGrid (Sender Authentication)') },
  { sleutel: 'amazonses', naam: 'Amazon SES', soort: 'transactioneel', domeinen: ['amazonses.com', 'amazonaws.com'], instellen: dkim('Amazon SES (Easy DKIM)') },
  { sleutel: 'mailgun', naam: 'Mailgun', soort: 'transactioneel', domeinen: ['mailgun.org', 'mailgun.net', 'mailgun.info'], instellen: dkim('Mailgun') },
  { sleutel: 'postmark', naam: 'Postmark', soort: 'transactioneel', domeinen: ['postmarkapp.com', 'mtasv.net'], instellen: dkim('Postmark') },
  { sleutel: 'mailjet', naam: 'Mailjet', soort: 'transactioneel', domeinen: ['mailjet.com', 'mjrelay.com'], instellen: dkim('Mailjet') },
  { sleutel: 'zoho', naam: 'Zoho Mail', soort: 'maildienst', domeinen: ['zoho.com', 'zoho.eu', 'zohomail.com', 'zohomail.eu'], instellen: dkim('Zoho Mail') },
  { sleutel: 'transip', naam: 'TransIP', soort: 'hosting', domeinen: ['transip.nl', 'transip.email', 'transip.net'], instellen: dkim('het TransIP-controlepaneel') },
  { sleutel: 'hostnet', naam: 'Hostnet', soort: 'hosting', domeinen: ['hostnet.nl'], instellen: dkim('het Hostnet-controlepaneel') },
  { sleutel: 'antagonist', naam: 'Antagonist', soort: 'hosting', domeinen: ['antagonist.nl'], instellen: dkim('DirectAdmin van Antagonist') },
  { sleutel: 'strato', naam: 'Strato', soort: 'hosting', domeinen: ['strato.de', 'strato.nl', 'rzone.de'], instellen: dkim('het Strato-controlepaneel') },
  { sleutel: 'onecom', naam: 'one.com', soort: 'hosting', domeinen: ['one.com', 'one-mail.net'], instellen: dkim('het one.com-controlepaneel') },
  { sleutel: 'versio', naam: 'Versio', soort: 'hosting', domeinen: ['versio.nl'], instellen: dkim('het Versio-controlepaneel') },
  { sleutel: 'vimexx', naam: 'Vimexx', soort: 'hosting', domeinen: ['vimexx.nl'], instellen: dkim('het Vimexx-controlepaneel') },
  { sleutel: 'mijndomein', naam: 'Mijndomein', soort: 'hosting', domeinen: ['mijndomein.nl'], instellen: dkim('het Mijndomein-controlepaneel') },
  { sleutel: 'godaddy', naam: 'GoDaddy', soort: 'hosting', domeinen: ['secureserver.net', 'godaddy.com'], instellen: dkim('GoDaddy') },
  { sleutel: 'mimecast', naam: 'Mimecast', soort: 'beveiliging', domeinen: ['mimecast.com', 'mimecast-offshore.com'], instellen: 'Mimecast verstuurt namens jullie: laat je IT-partner DKIM-ondertekening in Mimecast aanzetten.' },
  { sleutel: 'proofpoint', naam: 'Proofpoint', soort: 'beveiliging', domeinen: ['pphosted.com', 'ppe-hosted.com', 'proofpoint.com'], instellen: 'Proofpoint verstuurt namens jullie: laat je IT-partner DKIM-ondertekening in Proofpoint aanzetten.' },
  { sleutel: 'spamexperts', naam: 'SpamExperts (N-able)', soort: 'beveiliging', domeinen: ['spamexperts.com', 'spamexperts.eu', 'antispamcloud.com'], instellen: 'SpamExperts verstuurt namens jullie: laat je IT-partner of hoster DKIM-ondertekening aanzetten.' },
];

export interface Herkenning {
  sleutel: string;
  naam: string;
  soort: AfzenderSoort;
  instellen: string | null;
  /** Waarop we het herkenden, voor de technische laag. */
  via: 'dkim' | 'ptr' | 'spf' | null;
}

function hoortBij(host: string, domein: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  return h === domein || h.endsWith(`.${domein}`);
}

function zoek(host: string | null | undefined): BekendeAfzender | undefined {
  if (!host) return undefined;
  return BEKENDE_AFZENDERS.find((a) => a.domeinen.some((d) => hoortBij(host, d)));
}

/** Tweedelige achtervoegsels waarvoor het "hoofddomein" drie delen heeft. */
const TWEEDELIG = new Set(['co.uk', 'com.au', 'co.nz', 'com.br', 'co.jp', 'com.tr', 'co.za', 'com.cn']);

/** Hoofddomein van een hostnaam (mail-out3.voorbeeld.nl -> voorbeeld.nl). */
export function hoofddomein(host: string): string {
  const delen = host.toLowerCase().replace(/\.$/, '').split('.').filter(Boolean);
  if (delen.length <= 2) return delen.join('.');
  const laatste2 = delen.slice(-2).join('.');
  return delen.slice(TWEEDELIG.has(laatste2) ? -3 : -2).join('.');
}

/**
 * Herken de afzender van één rij. `eigenDomein` is het domein van de klant: een DKIM-handtekening
 * van het eigen domein zegt niets over welke dienst het is (dan kijken we naar PTR en envelop).
 */
export function herkenAfzender(r: { ip: string; ptr: string | null; dkimDomeinen: string[]; envelopDomein: string | null }, eigenDomein: string): Herkenning {
  const eigen = (h: string) => hoortBij(h, eigenDomein);
  for (const d of r.dkimDomeinen.filter((x) => !eigen(x))) {
    const a = zoek(d);
    if (a) return { sleutel: a.sleutel, naam: a.naam, soort: a.soort, instellen: a.instellen, via: 'dkim' };
  }
  const viaPtr = zoek(r.ptr);
  if (viaPtr) return { sleutel: viaPtr.sleutel, naam: viaPtr.naam, soort: viaPtr.soort, instellen: viaPtr.instellen, via: 'ptr' };
  if (r.envelopDomein && !eigen(r.envelopDomein)) {
    const a = zoek(r.envelopDomein);
    if (a) return { sleutel: a.sleutel, naam: a.naam, soort: a.soort, instellen: a.instellen, via: 'spf' };
  }
  // Onbekend: groeperen op het hoofddomein van de servernaam, anders op het IP-adres zelf.
  if (r.ptr) {
    const h = hoofddomein(r.ptr);
    if (eigen(h)) return { sleutel: `eigen:${h}`, naam: `Eigen server (${r.ptr.replace(/\.$/, '')})`, soort: 'onbekend', instellen: null, via: 'ptr' };
    return { sleutel: `ptr:${h}`, naam: h, soort: 'onbekend', instellen: null, via: 'ptr' };
  }
  return { sleutel: `ip:${r.ip}`, naam: r.ip, soort: 'onbekend', instellen: null, via: null };
}
