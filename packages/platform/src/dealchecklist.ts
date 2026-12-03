import type { CheckResult, RdapInfo, ScanReport, WebProfiel } from '@qbicle/scanner';

/**
 * De IT- en securitypunten uit een gangbare due-diligencechecklist (dataroom-
 * indeling, Engelstalig), vertaald naar wat Qbicle Audit ermee doet. Erik,
 * 3-12-2026: "Voeg toe in ons model en scans".
 *
 * Elke regel valt in één van drie bakken:
 * - scan:          automatisch van buitenaf vast te stellen (passief, niveau 0 en 1).
 * - scan+verkoper: deels van buitenaf, de rest via vragenlijst of documenten.
 * - verkoper:      alleen via vragenlijst of documenten van de verkoper.
 * - kluis:         geregeld door de Qbicle-dealomgeving zelf (NDA, toegang).
 *
 * Regels: wat we niet zagen is "niet gecontroleerd", nooit "in orde". Een
 * document dat de verkoper nog moet aanleveren is "opvragen bij verkoper".
 * We vragen nooit om broncode, wachtwoorden of inhoud van mail.
 * Pure functies: geen database, geen netwerk.
 */

export const DD_CHECKLIST_VERSIE = 'dd-it-2026.12-v1';

export type DdDekking = 'scan' | 'scan+verkoper' | 'verkoper' | 'kluis';
export type DdPakket = 'quick' | 'deal' | 'plus';

export interface DdPunt {
  id: string;
  /** Naam zoals in de Engelstalige dataroomchecklist, zodat een adviseur hem herkent. */
  checklist: string;
  /** Sectie in die checklist. */
  sectie: string;
  /** Onderwerp in gewone taal. */
  onderwerp: string;
  dekking: DdDekking;
  /** Vanaf welk pakket we dit punt beoordelen. */
  pakket: DdPakket;
  /** Wat we van buitenaf meten (scanner-checks). Leeg bij verkoper/kluis. */
  checks: string[];
  /** Wat de scan laat zien, in één zin. */
  scanZegt?: string;
  /** De vraag aan de verkoper (vragenlijst), in gewone taal. */
  vraag?: string;
  /** Welke documenten we vragen voor de kluis. */
  documenten?: string[];
}

export const DD_PUNTEN: DdPunt[] = [
  // IT design en registers
  {
    id: 'it-netwerk',
    checklist: 'IT network diagram',
    sectie: 'Information Technology · IT design',
    onderwerp: 'Netwerk en systemen in kaart',
    dekking: 'scan+verkoper',
    pakket: 'quick',
    checks: ['web.software', 'dns.dnssec', 'mail.mx'],
    scanZegt: 'Het assetregister toont alles wat van buitenaf zichtbaar is: domeinen, websites, mailservers en subdomeinen.',
    vraag: 'Is er een actuele tekening van het netwerk en de belangrijkste systemen? Wie houdt die bij?',
    documenten: ['Netwerktekening of overzicht van systemen (mag eenvoudig)'],
  },
  {
    id: 'it-architectuur',
    checklist: 'Other documentation of system design or architecture',
    sectie: 'Information Technology · IT design',
    onderwerp: 'Hoe de software en websites zijn opgebouwd',
    dekking: 'scan+verkoper',
    pakket: 'quick',
    checks: ['web.software'],
    scanZegt: 'We zien welke software, platforms en hosting de websites gebruiken, en of die nog updates krijgen.',
    vraag: 'Welke systemen zijn bedrijfskritisch (bijvoorbeeld boekhouding, webshop, planning)? Draaien ze in de cloud of op eigen servers?',
  },
  {
    id: 'it-hardware',
    checklist: 'IT hardware inventory',
    sectie: 'Information Technology · IT registers',
    onderwerp: 'Laptops, servers en apparaten',
    dekking: 'verkoper',
    pakket: 'deal',
    checks: [],
    vraag: 'Hoeveel laptops, telefoons en servers zijn er, hoe oud zijn ze, en worden ze automatisch bijgewerkt?',
    documenten: ['Lijst met apparaten (of export uit het beheerprogramma)', 'Lease- of huurcontracten voor apparatuur'],
  },
  {
    id: 'it-leveranciers',
    checklist: 'IT vendor list',
    sectie: 'Information Technology · IT registers',
    onderwerp: 'IT-leveranciers',
    dekking: 'scan+verkoper',
    pakket: 'quick',
    checks: ['mail.mx', 'mail.spf', 'dns.dnssec', 'domein.verloop', 'web.software'],
    scanZegt: 'Uit de openbare instellingen halen we de leveranciers die we kunnen zien: registrar, DNS, mail, hosting en diensten die mail versturen.',
    vraag: 'Welke IT-partner beheert de systemen? Zijn er leveranciers die we van buitenaf niet zien?',
    documenten: ['Leverancierslijst IT'],
  },
  // IT agreements
  {
    id: 'it-partnercontract',
    checklist: 'IT partner agreements',
    sectie: 'Information Technology · IT agreements',
    onderwerp: 'Contract met de IT-partner',
    dekking: 'verkoper',
    pakket: 'deal',
    checks: [],
    vraag: 'Is er een contract met de IT-partner, met afspraken over beschikbaarheid, beveiliging en overdracht bij vertrek?',
    documenten: ['Contract en SLA met de IT-partner'],
  },
  {
    id: 'it-onderhoud',
    checklist: 'IT warranty agreements / Maintenance contracts',
    sectie: 'Information Technology · IT agreements',
    onderwerp: 'Onderhoud en updates',
    dekking: 'scan+verkoper',
    pakket: 'quick',
    checks: ['web.software', 'web.version_disclosure'],
    scanZegt: 'We zien of software aan de buitenkant achterloopt of geen updates meer krijgt.',
    vraag: 'Wie zorgt voor updates van websites, servers en software, en hoe vaak?',
    documenten: ['Onderhoudscontracten (website, servers, software)'],
  },
  {
    id: 'it-softwarecontracten',
    checklist: 'Software agreements',
    sectie: 'Information Technology · IT agreements',
    onderwerp: 'Contracten voor software en clouddiensten',
    dekking: 'verkoper',
    pakket: 'deal',
    checks: [],
    vraag: 'Welke software- en cloudcontracten zijn er? Mogen die mee bij een overname (change of control)?',
    documenten: ['Overzicht van software- en SaaS-abonnementen met looptijd'],
  },
  {
    id: 'it-licenties',
    checklist: 'Software licenses',
    sectie: 'Information Technology · IT agreements',
    onderwerp: 'Licenties',
    dekking: 'scan+verkoper',
    pakket: 'quick',
    checks: ['web.software'],
    scanZegt: 'De software die we op de websites herkennen staat in het rapport; of daar licenties voor zijn, zien we niet.',
    vraag: 'Zijn alle gebruikte programma’s en plug-ins op naam van het bedrijf gekocht, niet op naam van een medewerker of bureau?',
    documenten: ['Licentieoverzicht'],
  },
  // Intellectual property
  {
    id: 'ip-eigen-software',
    checklist: 'Intellectual Property Schedule',
    sectie: 'Intellectual Property · IP registers',
    onderwerp: 'Eigendom van eigen software',
    dekking: 'verkoper',
    pakket: 'deal',
    checks: [],
    vraag: 'Heeft het bedrijf eigen software laten maken? Van wie is de code, en is er een escrowregeling? (We vragen niet om de code zelf.)',
    documenten: ['Overeenkomsten met ontwikkelaars over eigendom van code'],
  },
  {
    id: 'ip-domeinen',
    checklist: 'Domain name registrations',
    sectie: 'Intellectual Property · IP documentation',
    onderwerp: 'Domeinnamen',
    dekking: 'scan+verkoper',
    pakket: 'quick',
    checks: ['domein.verloop'],
    scanZegt: 'We controleren registrar, houder, registratiedatum en of het domein bijna verloopt of in de opzegfase staat.',
    vraag: 'Staan alle domeinen op naam van het bedrijf? Wie heeft de inlog bij de registrar?',
    documenten: ['Lijst met domeinnamen en registrar'],
  },
  {
    id: 'ip-iso',
    checklist: 'ISO standard certifications',
    sectie: 'Intellectual Property · IP documentation',
    onderwerp: 'ISO-certificaten',
    dekking: 'verkoper',
    pakket: 'deal',
    checks: [],
    vraag: 'Heeft het bedrijf een certificaat zoals ISO 27001 of NEN 7510? Wat valt eronder en tot wanneer is het geldig?',
    documenten: ['Certificaat met scope en geldigheid', 'Laatste auditrapport van de certificeerder'],
  },
  {
    id: 'ip-merk',
    checklist: 'Trade mark registrations',
    sectie: 'Intellectual Property · IP documentation',
    onderwerp: 'Merknaam en nagemaakte domeinen',
    dekking: 'scan+verkoper',
    pakket: 'quick',
    checks: ['mail.nagemaakt'],
    scanZegt: 'We zoeken domeinen die op de naam lijken en gebruikt kunnen worden voor nepmail.',
    vraag: 'Is de merknaam geregistreerd? Is er misbruik van de naam geweest, bijvoorbeeld nepmail of nepwebsites?',
  },
  // Legal policies
  {
    id: 'beleid-geheimhouding',
    checklist: 'Confidentiality policies',
    sectie: 'Legal · Legal Policies',
    onderwerp: 'Geheimhouding',
    dekking: 'verkoper',
    pakket: 'deal',
    checks: [],
    vraag: 'Tekenen medewerkers en leveranciers voor geheimhouding?',
    documenten: ['Geheimhoudingsbeleid of standaardclausule'],
  },
  {
    id: 'beleid-privacy',
    checklist: 'Data protection policy',
    sectie: 'Legal · Legal Policies',
    onderwerp: 'Privacy en AVG',
    dekking: 'scan+verkoper',
    pakket: 'quick',
    checks: ['web.cookies'],
    scanZegt: 'We zien hoe de websites met cookies omgaan. Cookietoestemming en privacyverklaring zitten in Audit Rapport.',
    vraag: 'Is er een verwerkingsregister, en zijn er verwerkersovereenkomsten met leveranciers die persoonsgegevens krijgen?',
    documenten: ['Privacyverklaring', 'Verwerkingsregister', 'Verwerkersovereenkomsten'],
  },
  {
    id: 'beleid-security',
    checklist: 'Security policy',
    sectie: 'Legal · Legal Policies',
    onderwerp: 'Informatiebeveiligingsbeleid',
    dekking: 'scan+verkoper',
    pakket: 'quick',
    checks: ['web.security_txt'],
    scanZegt: 'We kijken of er een meldpunt voor beveiligingslekken is (security.txt).',
    vraag: 'Is er een beveiligingsbeleid op papier, en wie is verantwoordelijk voor beveiliging?',
    documenten: ['Informatiebeveiligingsbeleid'],
  },
  // Certificates, registers, reports
  {
    id: 'compliance-certificaten',
    checklist: 'Compliance certificates / Accreditation certificates',
    sectie: 'Legal · Legal certificates and licences',
    onderwerp: 'Keurmerken en certificaten',
    dekking: 'verkoper',
    pakket: 'deal',
    checks: [],
    vraag: 'Zijn er keurmerken of verklaringen over beveiliging (ISAE 3402, SOC 2, Digitrust of vergelijkbaar)?',
    documenten: ['Certificaten en verklaringen'],
  },
  {
    id: 'register-datalekken',
    checklist: 'Breach register',
    sectie: 'Legal · Legal registers',
    onderwerp: 'Datalekken en incidenten',
    dekking: 'scan+verkoper',
    pakket: 'deal',
    checks: [],
    scanZegt: 'Met toestemming van de verkoper controleren we of mailadressen van het bedrijf in bekende datalekken staan (alleen aantallen).',
    vraag: 'Zijn er de afgelopen drie jaar datalekken, hacks of ransomware geweest? Zijn die gemeld bij de Autoriteit Persoonsgegevens?',
    documenten: ['Datalekregister', 'Meldingen aan de Autoriteit Persoonsgegevens'],
  },
  {
    id: 'register-claims',
    checklist: 'Litigation register',
    sectie: 'Legal · Legal registers',
    onderwerp: 'Claims over IT en privacy',
    dekking: 'verkoper',
    pakket: 'deal',
    checks: [],
    vraag: 'Lopen er claims of klachten over privacy, een datalek of een IT-storing?',
  },
  {
    id: 'rapport-compliance',
    checklist: 'Compliance reports / Audit Reports',
    sectie: 'Legal · Legal reports · Board reports',
    onderwerp: 'Eerdere pentests en IT-audits',
    dekking: 'verkoper',
    pakket: 'deal',
    checks: [],
    vraag: 'Is er de afgelopen twee jaar een pentest of IT-audit gedaan? Zijn de punten daaruit opgelost?',
    documenten: ['Pentest- en IT-auditrapporten met opvolging'],
  },
  {
    id: 'nis2',
    checklist: 'Business licences, regulatory approvals or registrations',
    sectie: 'Legal · Legal certificates and licences',
    onderwerp: 'NIS2 en sectorregels',
    dekking: 'verkoper',
    pakket: 'deal',
    checks: [],
    vraag: 'Valt het bedrijf onder NIS2 of andere sectorregels? Is het geregistreerd waar dat moet?',
  },
  // Corporate, board, assets, HR
  {
    id: 'continuiteit',
    checklist: 'Business continuity plan',
    sectie: 'Corporate · Corporate documentation',
    onderwerp: 'Back-ups en herstel',
    dekking: 'verkoper',
    pakket: 'deal',
    checks: [],
    vraag: 'Waar staan de back-ups, staat er een kopie los van het netwerk, en wanneer is herstellen voor het laatst getest?',
    documenten: ['Continuïteits- of herstelplan', 'Bewijs van laatste hersteltest'],
  },
  {
    id: 'risicoregister',
    checklist: 'Risk Register',
    sectie: 'Board and Management · Board Reports and Registers',
    onderwerp: 'Cyberrisico in het risicoregister',
    dekking: 'verkoper',
    pakket: 'deal',
    checks: [],
    vraag: 'Staan cyberrisico’s in het risicoregister, en bespreekt de directie ze?',
    documenten: ['Risicoregister'],
  },
  {
    id: 'verzekering',
    checklist: 'Insurance reports',
    sectie: 'Assets · Asset Reports',
    onderwerp: 'Cyberverzekering',
    dekking: 'verkoper',
    pakket: 'deal',
    checks: [],
    vraag: 'Is er een cyberverzekering? Wat is het verzekerde bedrag, en zijn er claims ingediend?',
    documenten: ['Polis cyberverzekering', 'Overzicht van claims'],
  },
  {
    id: 'training',
    checklist: 'Staff training',
    sectie: 'Human Resources · Other HR information',
    onderwerp: 'Bewustwording bij medewerkers',
    dekking: 'verkoper',
    pakket: 'deal',
    checks: [],
    vraag: 'Krijgen medewerkers training over phishing en veilig werken?',
  },
  {
    id: 'handboek',
    checklist: 'Operation manual (staff handbook)',
    sectie: 'Corporate · Corporate documentation',
    onderwerp: 'Regels voor laptops, wachtwoorden en eigen apparaten',
    dekking: 'verkoper',
    pakket: 'deal',
    checks: [],
    vraag: 'Zijn er regels voor wachtwoorden, MFA en werken op eigen apparaten?',
    documenten: ['Personeelshandboek (IT-deel)'],
  },
  {
    id: 'toegang-externen',
    checklist: 'Contractor or consultant register',
    sectie: 'Human Resources · Employee registers',
    onderwerp: 'Wie van buiten heeft toegang',
    dekking: 'scan+verkoper',
    pakket: 'deal',
    checks: [],
    scanZegt: 'Met een koppeling alleen-lezen (Microsoft 365 of Google, toestemming verkoper) zien we beheerders, gasten, MFA en oude accounts.',
    vraag: 'Welke externe partijen of oud-medewerkers hebben nog een account of beheerdersrechten?',
  },
  // Transaction
  {
    id: 'vendor-dd',
    checklist: 'Vendor Due Diligence Reports',
    sectie: 'Transaction Documents · Due diligence materials',
    onderwerp: 'Vendor due diligence (IT en security)',
    dekking: 'kluis',
    pakket: 'quick',
    checks: [],
    scanZegt: 'Dit rapport is het IT- en securitydeel van de vendor due diligence.',
  },
  {
    id: 'dataroom',
    checklist: 'Confidentiality Agreement / Dataroom protocol or rules',
    sectie: 'Transaction Documents · Rules, agreements and checklists',
    onderwerp: 'Geheimhouding en dataroomregels',
    dekking: 'kluis',
    pakket: 'quick',
    checks: [],
    scanZegt: 'Iedere deelnemer gaat akkoord met de geheimhouding; toegang en downloads komen in het logboek.',
  },
];

export type DdStand = 'gecontroleerd' | 'deels' | 'bewijs aangeleverd' | 'beantwoord door verkoper' | 'niet gecontroleerd' | 'opvragen bij verkoper' | 'geregeld in de kluis';

/** Wat de verkoper als bewijs in de kluis zette (zie dealkluis.ts). */
export interface DdBewijs {
  /** Aantal documenten per DD-punt. */
  documenten: Record<string, number>;
  /** De koppeling alleen-lezen met Microsoft 365 of Google is gelezen. */
  koppeling: boolean;
  /** Er is minstens één lijst met bibliotheken van maatwerk. */
  bibliotheken: boolean;
}

export interface DdRegel {
  id: string;
  checklist: string;
  sectie: string;
  onderwerp: string;
  dekking: DdDekking;
  stand: DdStand;
  /** Uitleg in één zin: wat de scan liet zien of wat we nog nodig hebben. */
  uitleg: string;
  vraag: string | null;
  documenten: string[];
}

const PAKKET_RANG: Record<DdPakket, number> = { quick: 0, deal: 1, plus: 2 };
const PAKKET_NAAM: Record<DdPakket, string> = { quick: 'Quick Scan', deal: 'Audit Rapport', plus: 'Audit Plus' };

/** Package-id uit de prijslijst naar het checklistniveau. */
export function ddPakketVoor(packageId: string): DdPakket {
  if (packageId === 'audit-quick') return 'quick';
  if (packageId === 'audit-plus') return 'plus';
  return 'deal';
}

/**
 * Zet de checklist tegen de scanresultaten van de deal. Een check telt alleen
 * als hij echt is uitgevoerd (uitkomst ok of bevinding).
 */
export function bouwDdChecklist(checks: CheckResult[], opts: { pakket: DdPakket; beantwoord?: string[]; bewijs?: DdBewijs | null }): DdRegel[] {
  const regels = bouwDdChecklistScan(checks, opts);
  const beantwoord = new Set(opts.beantwoord ?? []);
  const bewijs = opts.bewijs;
  // Een antwoord van de verkoper is een claim: "beantwoord", nooit "gecontroleerd".
  const metAntwoorden = regels.map((r) =>
    beantwoord.has(r.id) && (r.stand === 'opvragen bij verkoper' || r.stand === 'niet gecontroleerd')
      ? { ...r, stand: 'beantwoord door verkoper' as const, uitleg: 'De verkoper heeft deze vraag beantwoord in de vragenlijst; nog niet bevestigd met een document of de scan.' }
      : beantwoord.has(r.id) && r.stand === 'deels'
        ? { ...r, uitleg: `${r.uitleg} De verkoper heeft de vragenlijst hierover ingevuld.` }
        : r,
  );
  if (!bewijs) return metAntwoorden;
  const zwak = (s: DdStand) => s === 'opvragen bij verkoper' || s === 'niet gecontroleerd' || s === 'beantwoord door verkoper';
  return metAntwoorden.map((r): DdRegel => {
    // Koppeling en bibliotheken zijn metingen; nog steeds "deels", want het register of het eigendom zelf blijft een vraag.
    if (r.id === 'toegang-externen' && bewijs.koppeling && r.stand !== 'gecontroleerd') {
      return { ...r, stand: 'deels', uitleg: 'Beheerders, gasten, MFA en oude accounts gelezen met de koppeling alleen-lezen. Vraag het register van externe partijen zelf op.' };
    }
    if (r.id === 'ip-eigen-software' && bewijs.bibliotheken && zwak(r.stand)) {
      return { ...r, stand: 'deels', uitleg: 'Lijst met gebruikte bibliotheken getoetst op bekende kwetsbaarheden en licenties, zonder broncode. Van wie de code is blijft een vraag aan de verkoper.' };
    }
    const n = bewijs.documenten[r.id] ?? 0;
    if (n > 0 && zwak(r.stand)) {
      return { ...r, stand: 'bewijs aangeleverd', uitleg: `${n === 1 ? 'Er staat een document' : `Er staan ${n} documenten`} in de kluis. Lees ${n === 1 ? 'het' : 'ze'} na: Qbicle controleert of het bestand echt is wat het lijkt, niet wat erin staat.` };
    }
    return r;
  });
}

function bouwDdChecklistScan(checks: CheckResult[], opts: { pakket: DdPakket }): DdRegel[] {
  const uitgevoerd = new Set(checks.filter((c) => c.outcome === 'ok' || c.outcome === 'finding').map((c) => c.checkKey));
  return DD_PUNTEN.map((p): DdRegel => {
    const basis = { id: p.id, checklist: p.checklist, sectie: p.sectie, onderwerp: p.onderwerp, dekking: p.dekking, vraag: p.vraag ?? null, documenten: p.documenten ?? [] };
    if (p.dekking === 'kluis') return { ...basis, stand: 'geregeld in de kluis', uitleg: p.scanZegt ?? '' };
    const inPakket = PAKKET_RANG[opts.pakket] >= PAKKET_RANG[p.pakket];
    if (p.dekking === 'verkoper') {
      return {
        ...basis,
        stand: inPakket ? 'opvragen bij verkoper' : 'niet gecontroleerd',
        uitleg: inPakket ? 'Alleen te beoordelen met antwoorden of documenten van de verkoper.' : `Zit in ${PAKKET_NAAM[p.pakket]}, met vragenlijst aan de verkoper.`,
      };
    }
    const gemeten = p.checks.filter((k) => uitgevoerd.has(k)).length;
    if (!inPakket || p.checks.length === 0 || gemeten === 0) {
      return {
        ...basis,
        stand: 'niet gecontroleerd',
        uitleg: !inPakket ? `Zit in ${PAKKET_NAAM[p.pakket]}${p.scanZegt ? `. ${p.scanZegt}` : '.'}` : 'De scan kon dit van buitenaf niet vaststellen. Vraag het na bij de verkoper.',
      };
    }
    if (p.dekking === 'scan') return { ...basis, stand: 'gecontroleerd', uitleg: p.scanZegt ?? '' };
    return { ...basis, stand: 'deels', uitleg: `${p.scanZegt ?? 'Van buitenaf gemeten.'} De rest vragen we aan de verkoper.` };
  });
}

export interface Leverancier {
  rol: 'Registrar' | 'DNS' | 'E-mail' | 'Verstuurt mail namens het bedrijf' | 'Hosting';
  naam: string;
  /** Waar we het zagen. */
  bron: string;
}

/** Bekende diensten in SPF-includes, zodat de leverancierslijst leesbaar is. */
const SPF_DIENSTEN: [RegExp, string][] = [
  [/spf\.protection\.outlook\.com$/i, 'Microsoft 365'],
  [/_spf\.google\.com$/i, 'Google Workspace'],
  [/mailchimp|mcsv\.net|mandrillapp/i, 'Mailchimp'],
  [/sendgrid/i, 'SendGrid'],
  [/mailgun/i, 'Mailgun'],
  [/amazonses/i, 'Amazon SES'],
  [/hubspot/i, 'HubSpot'],
  [/salesforce|exacttarget/i, 'Salesforce'],
  [/zendesk/i, 'Zendesk'],
  [/freshdesk|freshworks/i, 'Freshworks'],
  [/brevo|sendinblue|sib\.com/i, 'Brevo'],
  [/mailjet/i, 'Mailjet'],
  [/exact\.(nl|com)|exactonline/i, 'Exact'],
  [/zoho/i, 'Zoho'],
  [/postmark|mtasv\.net/i, 'Postmark'],
  [/transip/i, 'TransIP'],
  [/mijndomein/i, 'Mijndomein'],
  [/strato/i, 'Strato'],
  [/one\.com/i, 'one.com'],
  [/secureserver|godaddy/i, 'GoDaddy'],
];

const MAIL_NAAM: Record<string, string> = { microsoft365: 'Microsoft 365', 'google-workspace': 'Google Workspace' };

function spfIncludes(records: unknown): string[] {
  if (!Array.isArray(records)) return [];
  const out: string[] = [];
  for (const r of records) {
    if (typeof r !== 'string') continue;
    for (const m of r.matchAll(/\b(?:include|redirect)[:=]([^\s]+)/gi)) out.push(m[1]!.toLowerCase());
  }
  return out;
}

const hoofddomein = (host: string) => host.replace(/\.$/, '').split('.').slice(-2).join('.');

/**
 * De leveranciers die van buitenaf te zien zijn, afgeleid uit gegevens die de
 * scan al heeft (openbare DNS, registratiegegevens, website). Geen extra verkeer.
 */
export function leveranciersVanBuitenaf(reports: ScanReport[], rdaps: (RdapInfo | null)[], profielen: WebProfiel[]): Leverancier[] {
  const uit = new Map<string, Leverancier>();
  const zet = (l: Leverancier) => {
    const k = `${l.rol}|${l.naam.toLowerCase()}`;
    if (!uit.has(k)) uit.set(k, l);
  };
  for (const r of rdaps) if (r?.registrar) zet({ rol: 'Registrar', naam: r.registrar, bron: 'registratiegegevens (RDAP)' });
  for (const rep of reports) {
    for (const c of rep.checks) {
      const e = c.evidence ?? {};
      if (c.checkKey === 'dns.dnssec' && Array.isArray(e.ns)) {
        for (const ns of new Set((e.ns as unknown[]).filter((x): x is string => typeof x === 'string').map(hoofddomein))) zet({ rol: 'DNS', naam: ns, bron: `nameservers van ${rep.domain}` });
      }
      if (c.checkKey === 'mail.mx') {
        const prov = typeof e.provider === 'string' ? e.provider : null;
        if (prov) zet({ rol: 'E-mail', naam: MAIL_NAAM[prov] ?? prov, bron: `MX-records van ${rep.domain}` });
        else if (Array.isArray(e.mx)) for (const mx of new Set((e.mx as unknown[]).filter((x): x is string => typeof x === 'string').map(hoofddomein))) zet({ rol: 'E-mail', naam: mx, bron: `MX-records van ${rep.domain}` });
      }
      if (c.checkKey === 'mail.spf') {
        for (const inc of spfIncludes(e.records)) {
          const dienst = SPF_DIENSTEN.find(([re]) => re.test(inc))?.[1] ?? hoofddomein(inc);
          zet({ rol: 'Verstuurt mail namens het bedrijf', naam: dienst, bron: `SPF van ${rep.domain}` });
        }
      }
    }
  }
  for (const p of profielen) if (p.hosting?.naam) zet({ rol: 'Hosting', naam: p.hosting.naam, bron: p.website });
  const volgorde = ['Registrar', 'DNS', 'E-mail', 'Verstuurt mail namens het bedrijf', 'Hosting'];
  return [...uit.values()].sort((a, b) => volgorde.indexOf(a.rol) - volgorde.indexOf(b.rol) || a.naam.localeCompare(b.naam));
}
