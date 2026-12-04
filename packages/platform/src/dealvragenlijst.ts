/**
 * De vragenlijst van Qbicle Audit: wat de verkoper zelf invult in de kluis, en
 * wat de koper daaruit wil weten (Erik, 3-12-2026):
 *  1. Hoe volwassen zijn de organisatie en de IT? (score 1-5 per onderwerp)
 *  2. Wat is de software echt waard? Standaard, aangepast of maatwerk; van wie
 *     is het; kan iemand anders het onderhouden?
 *  3. Hoe snel kan de koper zijn eigen systemen en werkwijze invoeren?
 *
 * Regels:
 * - Antwoorden van de verkoper zijn claims: in het rapport staat "volgens de
 *   verkoper", tot de scan of een document het bevestigt.
 * - "Weet ik niet" telt als onbekend, nooit als in orde. Een onderwerp met te
 *   weinig antwoorden krijgt geen score.
 * - Ziet de scan iets anders dan de verkoper zegt, dan melden we dat als
 *   tegenstrijdigheid. Dat is voor de koper het waardevolste signaal.
 * - We vragen nooit om broncode, wachtwoorden of inhoud van mail.
 * Pure functies: geen database, geen netwerk.
 */

export const VRAGENLIJST_VERSIE = 'audit-vragen-2026.12-v1';
export const MAX_APPLICATIES = 8;

export type Domein = 'beheer' | 'toegang' | 'backup' | 'beleid' | 'leveranciers' | 'incidenten' | 'ontwikkeling';

export const DOMEIN_NAAM: Record<Domein, string> = {
  beheer: 'Updates en beheer',
  toegang: 'Toegang en accounts',
  backup: 'Back-up en herstel',
  beleid: 'Beleid en verantwoordelijkheid',
  leveranciers: 'Leveranciers en contracten',
  incidenten: 'Incidenten en bewaking',
  ontwikkeling: 'Eigen softwareontwikkeling',
};

/** Niveaus, vrij naar de bekende volwassenheidsmodellen (CMMI), in gewone taal. */
export const NIVEAU_NAAM: Record<number, string> = {
  1: 'Ad hoc: het hangt af van wie er toevallig is',
  2: 'Herhaalbaar: het gebeurt, maar staat nergens',
  3: 'Vastgelegd: afspraken op papier en een vaste eigenaar',
  4: 'Gemeten: het wordt gecontroleerd en bijgehouden',
  5: 'Continu verbeterd: getest, gemeten en bijgestuurd',
};

export interface Optie {
  waarde: string;
  label: string;
  /** Volwassenheidsniveau 1-5; null = weet niet. */
  niveau: number | null;
}

export interface Vraag {
  id: string;
  domein: Domein;
  vraag: string;
  uitleg?: string;
  opties: Optie[];
  /** Punt uit de DD-checklist (dealchecklist.ts) dat deze vraag beantwoordt. */
  ddPunt?: string;
}

const WEET_NIET: Optie = { waarde: 'weet-niet', label: 'Weet ik niet', niveau: null };

export const VRAGEN: Vraag[] = [
  // Updates en beheer
  {
    id: 'beheer-updates',
    domein: 'beheer',
    vraag: 'Hoe worden laptops, servers en software bijgewerkt?',
    ddPunt: 'it-onderhoud',
    opties: [
      { waarde: 'als-iemand-eraan-denkt', label: 'Als iemand eraan denkt', niveau: 1 },
      { waarde: 'it-partner-af-en-toe', label: 'De IT-partner doet het af en toe', niveau: 2 },
      { waarde: 'vaste-afspraak', label: 'Vaste afspraak, bijvoorbeeld elke maand', niveau: 3 },
      { waarde: 'automatisch-gecontroleerd', label: 'Automatisch, en we controleren of het gelukt is', niveau: 4 },
      { waarde: 'automatisch-rapport', label: 'Automatisch, met rapport en ingrijpen binnen 14 dagen bij ernstige lekken', niveau: 5 },
      WEET_NIET,
    ],
  },
  {
    id: 'beheer-overzicht',
    domein: 'beheer',
    vraag: 'Is er een actueel overzicht van alle apparaten en systemen?',
    ddPunt: 'it-hardware',
    opties: [
      { waarde: 'nee', label: 'Nee', niveau: 1 },
      { waarde: 'in-hoofd', label: 'In het hoofd van de IT-partner of een medewerker', niveau: 2 },
      { waarde: 'lijst', label: 'Ja, een lijst die af en toe wordt bijgewerkt', niveau: 3 },
      { waarde: 'beheertool', label: 'Ja, automatisch uit een beheerprogramma', niveau: 4 },
      WEET_NIET,
    ],
  },
  // Toegang en accounts
  {
    id: 'toegang-mfa',
    domein: 'toegang',
    vraag: 'Moeten medewerkers naast hun wachtwoord een tweede stap gebruiken (MFA)?',
    uitleg: 'Bijvoorbeeld een code op de telefoon bij inloggen op mail.',
    ddPunt: 'handboek',
    opties: [
      { waarde: 'nee', label: 'Nee', niveau: 1 },
      { waarde: 'sommigen', label: 'Sommige medewerkers', niveau: 2 },
      { waarde: 'iedereen-mail', label: 'Iedereen, voor mail en kantoorsoftware', niveau: 3 },
      { waarde: 'iedereen-alles', label: 'Iedereen, voor alle systemen, en het wordt afgedwongen', niveau: 5 },
      WEET_NIET,
    ],
  },
  {
    id: 'toegang-vertrek',
    domein: 'toegang',
    vraag: 'Wat gebeurt er met accounts als iemand vertrekt?',
    ddPunt: 'toegang-externen',
    opties: [
      { waarde: 'blijft-soms', label: 'Die blijven soms bestaan', niveau: 1 },
      { waarde: 'als-we-het-weten', label: 'We zetten ze uit als we eraan denken', niveau: 2 },
      { waarde: 'checklist', label: 'Er is een vaste checklist bij vertrek', niveau: 3 },
      { waarde: 'checklist-controle', label: 'Checklist, en we controleren elk kwartaal wie toegang heeft', niveau: 4 },
      WEET_NIET,
    ],
  },
  {
    id: 'toegang-beheerders',
    domein: 'toegang',
    vraag: 'Wie heeft beheerdersrechten (op mail, cloud, website, boekhouding)?',
    opties: [
      { waarde: 'veel-mensen', label: 'Veel mensen, of dat weten we niet precies', niveau: 1 },
      { waarde: 'paar-gedeeld', label: 'Een paar mensen, soms met een gedeeld account', niveau: 2 },
      { waarde: 'paar-persoonlijk', label: 'Een paar mensen, elk met een eigen account', niveau: 3 },
      { waarde: 'apart-account', label: 'Een paar mensen, met een apart beheerdersaccount en MFA', niveau: 5 },
      WEET_NIET,
    ],
  },
  // Back-up en herstel
  {
    id: 'backup-waar',
    domein: 'backup',
    vraag: 'Waar staan de back-ups van de belangrijkste gegevens?',
    ddPunt: 'continuiteit',
    opties: [
      { waarde: 'geen', label: 'Er is geen back-up, of alleen wat de cloudpartij zelf doet', niveau: 1 },
      { waarde: 'zelfde-plek', label: 'Op dezelfde server of hetzelfde netwerk', niveau: 2 },
      { waarde: 'andere-plek', label: 'Op een andere plek of bij een andere partij', niveau: 3 },
      { waarde: 'los-onveranderbaar', label: 'Op een andere plek, los van het netwerk of niet te wijzigen', niveau: 4 },
      WEET_NIET,
    ],
  },
  {
    id: 'backup-test',
    domein: 'backup',
    vraag: 'Wanneer is het terugzetten van een back-up voor het laatst getest?',
    ddPunt: 'continuiteit',
    opties: [
      { waarde: 'nooit', label: 'Nooit', niveau: 1 },
      { waarde: 'langer-dan-jaar', label: 'Langer dan een jaar geleden', niveau: 2 },
      { waarde: 'dit-jaar', label: 'Het afgelopen jaar', niveau: 3 },
      { waarde: 'vast-ritme', label: 'Elk kwartaal of vaker, met verslag', niveau: 5 },
      WEET_NIET,
    ],
  },
  // Beleid en verantwoordelijkheid
  {
    id: 'beleid-eigenaar',
    domein: 'beleid',
    vraag: 'Wie is verantwoordelijk voor IT-beveiliging?',
    ddPunt: 'beleid-security',
    opties: [
      { waarde: 'niemand', label: 'Niemand in het bijzonder', niveau: 1 },
      { waarde: 'it-partner', label: 'De IT-partner, zonder afspraak op papier', niveau: 2 },
      { waarde: 'benoemd', label: 'Een benoemde persoon of partij, met afspraken op papier', niveau: 3 },
      { waarde: 'directie-rapportage', label: 'Benoemd, en de directie bespreekt het minstens elk kwartaal', niveau: 4 },
      WEET_NIET,
    ],
  },
  {
    id: 'beleid-certificaat',
    domein: 'beleid',
    vraag: 'Heeft het bedrijf een certificaat of verklaring voor beveiliging?',
    ddPunt: 'ip-iso',
    opties: [
      { waarde: 'nee', label: 'Nee', niveau: 2 },
      { waarde: 'bezig', label: 'We werken eraan', niveau: 3 },
      { waarde: 'ja', label: 'Ja, bijvoorbeeld ISO 27001, NEN 7510 of ISAE 3402', niveau: 5 },
      WEET_NIET,
    ],
  },
  {
    id: 'beleid-training',
    domein: 'beleid',
    vraag: 'Krijgen medewerkers uitleg of training over phishing en veilig werken?',
    ddPunt: 'training',
    opties: [
      { waarde: 'nee', label: 'Nee', niveau: 1 },
      { waarde: 'bij-start', label: 'Alleen bij indiensttreding', niveau: 2 },
      { waarde: 'jaarlijks', label: 'Elk jaar', niveau: 3 },
      { waarde: 'doorlopend', label: 'Doorlopend, met oefenmails', niveau: 5 },
      WEET_NIET,
    ],
  },
  // Leveranciers en contracten
  {
    id: 'lev-contract',
    domein: 'leveranciers',
    vraag: 'Is er een contract met de IT-partner, met afspraken over beveiliging en overdracht?',
    ddPunt: 'it-partnercontract',
    opties: [
      { waarde: 'geen-partner', label: 'Er is geen vaste IT-partner', niveau: 1 },
      { waarde: 'mondeling', label: 'Alleen mondelinge afspraken', niveau: 1 },
      { waarde: 'contract', label: 'Een contract, zonder afspraken over beveiliging of overdracht', niveau: 2 },
      { waarde: 'contract-sla', label: 'Een contract met SLA, beveiliging en overdracht bij vertrek', niveau: 4 },
      WEET_NIET,
    ],
  },
  {
    id: 'lev-verwerkers',
    domein: 'leveranciers',
    vraag: 'Zijn er verwerkersovereenkomsten met partijen die persoonsgegevens krijgen?',
    ddPunt: 'beleid-privacy',
    opties: [
      { waarde: 'nee', label: 'Nee', niveau: 1 },
      { waarde: 'sommige', label: 'Met sommige partijen', niveau: 2 },
      { waarde: 'alle-register', label: 'Met alle partijen, en ze staan in een register', niveau: 4 },
      WEET_NIET,
    ],
  },
  // Incidenten en bewaking
  {
    id: 'inc-afgelopen',
    domein: 'incidenten',
    vraag: 'Zijn er de afgelopen drie jaar hacks, datalekken of ransomware geweest?',
    uitleg: 'Een eerlijk antwoord helpt de verkoper: wat later uitkomt, kost meer in de onderhandeling.',
    ddPunt: 'register-datalekken',
    opties: [
      { waarde: 'ja-niet-gemeld', label: 'Ja, en niet gemeld of vastgelegd', niveau: 1 },
      { waarde: 'ja-afgehandeld', label: 'Ja, afgehandeld en vastgelegd (en gemeld waar dat moest)', niveau: 3 },
      { waarde: 'nee-register', label: 'Nee, en we houden een register bij', niveau: 4 },
      { waarde: 'nee', label: 'Nee, niet dat we weten', niveau: 2 },
      WEET_NIET,
    ],
  },
  {
    id: 'inc-plan',
    domein: 'incidenten',
    vraag: 'Weten medewerkers wat ze moeten doen bij een hack of datalek?',
    opties: [
      { waarde: 'nee', label: 'Nee', niveau: 1 },
      { waarde: 'bel-it', label: 'Ze bellen de IT-partner', niveau: 2 },
      { waarde: 'plan', label: 'Er is een plan op papier', niveau: 3 },
      { waarde: 'plan-geoefend', label: 'Er is een plan en het is geoefend', niveau: 5 },
      WEET_NIET,
    ],
  },
  {
    id: 'inc-verzekering',
    domein: 'incidenten',
    vraag: 'Is er een cyberverzekering?',
    ddPunt: 'verzekering',
    opties: [
      { waarde: 'nee', label: 'Nee', niveau: 2 },
      { waarde: 'ja', label: 'Ja', niveau: 3 },
      { waarde: 'ja-claim', label: 'Ja, en er is al eens een claim ingediend', niveau: 3 },
      WEET_NIET,
    ],
  },
  // Eigen softwareontwikkeling (alleen als er maatwerk is)
  {
    id: 'ontw-proces',
    domein: 'ontwikkeling',
    vraag: 'Hoe komt een wijziging in de eigen software live?',
    uitleg: 'Alleen invullen als het bedrijf eigen software (maatwerk) heeft.',
    opties: [
      { waarde: 'handmatig', label: 'Iemand zet het er met de hand op', niveau: 1 },
      { waarde: 'versiebeheer', label: 'Via versiebeheer (bijv. Git), daarna met de hand live', niveau: 2 },
      { waarde: 'review-test', label: 'Met controle door een tweede ontwikkelaar en automatische tests', niveau: 4 },
      { waarde: 'pipeline', label: 'Automatisch getest en uitgerold, met controle van afhankelijkheden', niveau: 5 },
      WEET_NIET,
    ],
  },
  {
    id: 'ontw-pentest',
    domein: 'ontwikkeling',
    vraag: 'Is de eigen software de afgelopen twee jaar getest door een beveiligingsbedrijf (pentest)?',
    ddPunt: 'rapport-compliance',
    opties: [
      { waarde: 'nee', label: 'Nee', niveau: 1 },
      { waarde: 'ja-open', label: 'Ja, maar niet alle punten zijn opgelost', niveau: 3 },
      { waarde: 'ja-opgelost', label: 'Ja, en de punten zijn opgelost', niveau: 4 },
      WEET_NIET,
    ],
  },
];

// --- Software als bezit -----------------------------------------------------

export type AppSoort = 'saas' | 'standaard-eigen-server' | 'standaard-aangepast' | 'maatwerk';
export const APP_SOORT_NAAM: Record<AppSoort, string> = {
  saas: 'Standaard, in de cloud (SaaS)',
  'standaard-eigen-server': 'Standaard, op eigen server',
  'standaard-aangepast': 'Standaard, flink aangepast',
  maatwerk: 'Maatwerk (eigen software)',
};

export interface Applicatie {
  naam: string;
  soort: AppSoort | null;
  kritisch: boolean | null;
  /** Van wie is de code? Alleen bij maatwerk en aangepaste software. */
  eigendom: 'bedrijf' | 'leverancier' | 'onduidelijk' | null;
  gemaaktDoor: 'intern' | 'bureau' | 'freelancer' | 'leverancier' | null;
  /** Hoeveel mensen kunnen het onderhouden? */
  kenners: number | null;
  documentatie: 'geen' | 'deels' | 'goed' | null;
  laatsteUpdate: 'kwartaal' | 'jaar' | 'langer' | null;
  dataExport: boolean | null;
  overdraagbaar: boolean | null;
  opzegMaanden: number | null;
}

export type AppOordeel = 'bezit' | 'standaard' | 'aandacht' | 'last' | 'onbekend';
export const APP_OORDEEL_NAAM: Record<AppOordeel, string> = {
  bezit: 'Bezit: overdraagbaar en te onderhouden',
  standaard: 'Standaard: te vervangen of te koppelen',
  aandacht: 'Aandacht nodig',
  last: 'Last: risico voor continuïteit of eigendom',
  onbekend: 'Onbekend: te weinig antwoorden',
};

export interface AppBeoordeling {
  /** Uitkomst van de lijst met bibliotheken (alleen maatwerk), als de verkoper die aanleverde. */
  bibliotheken?: string | null;
  app: Applicatie;
  oordeel: AppOordeel;
  redenen: string[];
}

export function beoordeelApplicatie(a: Applicatie): AppBeoordeling {
  const redenen: string[] = [];
  if (!a.soort) return { app: a, oordeel: 'onbekend', redenen: ['Soort software niet ingevuld.'] };
  if (a.soort === 'saas' || a.soort === 'standaard-eigen-server') {
    if (a.dataExport === false) redenen.push('Gegevens zijn niet zelf te exporteren: overstappen is lastig.');
    if (a.overdraagbaar === false) redenen.push('Contract gaat niet automatisch mee bij een overname.');
    if (a.laatsteUpdate === 'langer' && a.soort === 'standaard-eigen-server') redenen.push('Langer dan een jaar niet bijgewerkt.');
    if (a.dataExport === null || a.overdraagbaar === null) redenen.push('Niet bekend of gegevens te exporteren zijn of het contract meegaat.');
    const zwaar = redenen.some((r) => !r.startsWith('Niet bekend'));
    return { app: a, oordeel: zwaar ? 'aandacht' : 'standaard', redenen: redenen.length ? redenen : ['Standaardsoftware: de koper kan kiezen tussen houden, koppelen of vervangen.'] };
  }
  // Maatwerk of flink aangepast: hier zit de echte waarde, of het echte risico.
  const onbekend = [a.eigendom, a.kenners, a.documentatie, a.laatsteUpdate].filter((x) => x === null).length;
  if (onbekend >= 2) return { app: a, oordeel: 'onbekend', redenen: ['Eigendom, kennis, documentatie of onderhoud niet ingevuld.'] };
  let last = false;
  if (a.eigendom === 'leverancier') (redenen.push('De code is van de leverancier, niet van het bedrijf.'), (last = true));
  if (a.eigendom === 'onduidelijk') (redenen.push('Onduidelijk van wie de code is.'), (last = true));
  if (a.kenners !== null && a.kenners <= 1) (redenen.push(`${a.kenners === 0 ? 'Niemand' : 'Eén persoon'} kan het onderhouden.`), (last = true));
  if (a.gemaaktDoor === 'freelancer') redenen.push('Gemaakt door een freelancer: leg vast wat er gebeurt als die stopt.');
  if (a.documentatie === 'geen') redenen.push('Geen documentatie.');
  if (a.laatsteUpdate === 'langer') redenen.push('Langer dan een jaar niet bijgewerkt.');
  if (a.documentatie === 'geen' && a.laatsteUpdate === 'langer') last = true;
  if (last) return { app: a, oordeel: 'last', redenen };
  const goed = a.eigendom === 'bedrijf' && (a.kenners ?? 0) >= 2 && a.documentatie === 'goed' && a.laatsteUpdate === 'kwartaal';
  if (goed) return { app: a, oordeel: 'bezit', redenen: ['Van het bedrijf, gedocumenteerd, meerdere mensen kennen het en het wordt bijgehouden.'] };
  return { app: a, oordeel: 'aandacht', redenen: redenen.length ? redenen : ['Niet alles is op orde: vraag documentatie en een overdrachtsplan.'] };
}

// --- Integratie bij de koper ------------------------------------------------

export interface KoperPlan {
  /** Wat de koper wil met het bedrijf. */
  ambitie: 'zelfstandig' | 'deels' | 'volledig' | null;
  /** Kantoorsoftware en accounts van de koper. */
  kantoor: 'microsoft365' | 'google' | 'anders' | null;
  /** Kernsystemen van de koper (vrije tekst, bijv. "Exact, HubSpot"). */
  kernsystemen: string | null;
}

export interface VerkoperIntegratie {
  medewerkers: number | null;
  kantoor: 'microsoft365' | 'google' | 'anders' | null;
  eigenServers: boolean | null;
}

export interface IntegratieFase {
  wanneer: string;
  wat: string;
  wekenLaag: number;
  wekenHoog: number;
  /** Wat de fase kan vertragen. */
  let_op: string[];
}

export interface Integratie {
  ambitie: KoperPlan['ambitie'];
  fases: IntegratieFase[];
  totaalWeken: { laag: number; hoog: number } | null;
  /** Vroegste moment waarop alle contracten zijn op te zeggen, in maanden na closing. */
  contractVrijNaMaanden: number | null;
  onbekend: string[];
}

export function schatIntegratie(plan: KoperPlan, v: VerkoperIntegratie, apps: AppBeoordeling[], opts: { domeinHouderOnbekend: boolean }): Integratie {
  const onbekend: string[] = [];
  const fases: IntegratieFase[] = [];
  fases.push({
    wanneer: 'Dag 1 tot week 2',
    wat: 'Beheerdersrechten, domeinen en wachtwoordkluis overnemen; oude accounts en externe toegang intrekken; MFA overal aan.',
    wekenLaag: 1,
    wekenHoog: 2,
    let_op: opts.domeinHouderOnbekend ? ['De houder van een of meer domeinen is niet openbaar: regel de overdracht in de koopovereenkomst.'] : [],
  });
  if (!plan.ambitie) onbekend.push('De koper heeft nog niet aangegeven hoe ver de integratie moet gaan.');
  if (plan.ambitie === 'zelfstandig') {
    fases.push({ wanneer: 'Maand 1 tot 3', wat: 'Beveiligingsbasis van de koper invoeren (MFA, back-up los van het netwerk, bewaking); systemen blijven zoals ze zijn.', wekenLaag: 4, wekenHoog: 12, let_op: [] });
  }
  if (plan.ambitie === 'deels' || plan.ambitie === 'volledig') {
    const n = v.medewerkers ?? 0;
    const extra = n > 100 ? 6 : n > 50 ? 3 : 0;
    if (v.medewerkers === null) onbekend.push('Aantal medewerkers met een account.');
    if (!v.kantoor || !plan.kantoor) onbekend.push('Kantoorsoftware van koper of verkoper.');
    const zelfde = v.kantoor && plan.kantoor && v.kantoor === plan.kantoor && v.kantoor !== 'anders';
    fases.push({
      wanneer: 'Maand 1 tot 4',
      wat: zelfde
        ? `Mail en accounts overzetten naar de omgeving van de koper (beide ${plan.kantoor === 'google' ? 'Google Workspace' : 'Microsoft 365'}).`
        : 'Mail en accounts overzetten naar een ander platform: plan extra tijd voor training en het omzetten van bestanden en agenda’s.',
      wekenLaag: (zelfde ? 4 : 8) + extra,
      wekenHoog: (zelfde ? 8 : 16) + extra,
      let_op: v.eigenServers ? ['Er staan eigen servers: bepaal per server of die mee naar de cloud gaat of verdwijnt.'] : [],
    });
  }
  if (plan.ambitie === 'volledig') {
    const kern = apps.filter((a) => a.app.kritisch !== false);
    const let_op: string[] = [];
    let laag = 8;
    let hoog = 16;
    for (const a of kern) {
      if (a.oordeel === 'last') {
        laag = Math.max(laag, 26);
        hoog = Math.max(hoog, 52);
        let_op.push(`${a.app.naam}: maatwerk met risico; reken op herbouw of een overgangsperiode met de huidige maker.`);
      } else if (a.oordeel === 'aandacht' && (a.app.soort === 'maatwerk' || a.app.soort === 'standaard-aangepast')) {
        laag = Math.max(laag, 12);
        hoog = Math.max(hoog, 26);
        let_op.push(`${a.app.naam}: eerst documenteren en kennis overdragen, dan koppelen of vervangen.`);
      } else if (a.oordeel === 'onbekend') {
        let_op.push(`${a.app.naam}: te weinig bekend om te schatten.`);
      }
      if (a.app.dataExport === false) let_op.push(`${a.app.naam}: gegevens zijn niet zelf te exporteren.`);
    }
    if (kern.length === 0) onbekend.push('De verkoper heeft nog geen applicaties ingevuld.');
    fases.push({ wanneer: 'Maand 2 tot 12', wat: `Kernsystemen samenvoegen met die van de koper${plan.kernsystemen ? ` (${plan.kernsystemen})` : ''}: houden, koppelen of vervangen.`, wekenLaag: laag, wekenHoog: hoog, let_op });
  }
  const opzeg = apps.map((a) => a.app.opzegMaanden).filter((x): x is number => typeof x === 'number');
  const contractVrijNaMaanden = opzeg.length ? Math.max(...opzeg) : null;
  if (contractVrijNaMaanden !== null && contractVrijNaMaanden >= 12) {
    fases[fases.length - 1]!.let_op.push(`Een contract loopt nog ${contractVrijNaMaanden} maanden door na opzeggen.`);
  }
  // De fases lopen deels tegelijk; het totaal is de langste eindtijd, niet de som.
  const totaalWeken = plan.ambitie ? { laag: Math.max(...fases.map((f) => f.wekenLaag)), hoog: Math.max(...fases.map((f) => f.wekenHoog)) } : null;
  return { ambitie: plan.ambitie, fases, totaalWeken, contractVrijNaMaanden, onbekend };
}

// --- Volwassenheid ----------------------------------------------------------

export interface DomeinScore {
  domein: Domein;
  naam: string;
  niveau: number | null;
  beantwoord: number;
  vragen: number;
  bron: 'verkoper' | 'verkoper, tegengesproken door scan' | 'verkoper, tegengesproken door koppeling' | 'verkoper, bevestigd door koppeling';
}

export interface Tegenstrijdigheid {
  domein: Domein;
  tekst: string;
  bron?: 'scan' | 'koppeling';
}

/** Uitkomst van de koppeling alleen-lezen naast een antwoord (zie dealbewijs.toetsClaims). */
export interface KoppelingToets {
  vraag: string;
  uitkomst: 'bevestigd' | 'tegengesproken' | 'niet te toetsen';
  claimtGoed: boolean;
  tekst: string;
}

/** Wat de scan zegt, voor de vergelijking met de antwoorden. */
export interface ScanSignalen {
  softwareAchter: boolean;
  mailNaTeMaken: boolean;
  geenMeldpunt: boolean;
}

export interface Volwassenheid {
  niveau: number | null;
  zin: string;
  domeinen: DomeinScore[];
  tegenstrijdigheden: Tegenstrijdigheid[];
}

export type Antwoorden = Record<string, string>;

export function beoordeelVolwassenheid(antwoorden: Antwoorden, opts: { heeftMaatwerk: boolean; scan: ScanSignalen | null; koppeling?: KoppelingToets[] }): Volwassenheid {
  const tegen: Tegenstrijdigheid[] = [];
  const s = opts.scan;
  const niveauVan = (id: string) => VRAGEN.find((v) => v.id === id)?.opties.find((o) => o.waarde === antwoorden[id])?.niveau ?? null;
  if (s?.softwareAchter && (niveauVan('beheer-updates') ?? 0) >= 4) {
    tegen.push({ domein: 'beheer', bron: 'scan', tekst: 'De verkoper zegt dat updates automatisch gaan, maar de scan ziet software die achterloopt of geen updates meer krijgt.' });
  }
  if (s?.mailNaTeMaken && (niveauVan('beleid-eigenaar') ?? 0) >= 3) {
    tegen.push({ domein: 'beleid', bron: 'scan', tekst: 'Er is een verantwoordelijke voor beveiliging, maar mail van het bedrijf is na te maken (SPF of DMARC ontbreekt). Dat is basiswerk.' });
  }
  // De koppeling alleen-lezen (Microsoft 365 of Google) weegt net als de scan zwaarder dan een claim.
  const koppeling = opts.koppeling ?? [];
  const domeinVan = (vraag: string) => VRAGEN.find((v) => v.id === vraag)?.domein ?? null;
  for (const k of koppeling) {
    const d = domeinVan(k.vraag);
    if (d && k.uitkomst === 'tegengesproken' && k.claimtGoed) tegen.push({ domein: d, bron: 'koppeling', tekst: k.tekst });
  }
  const bevestigd = new Set(koppeling.filter((k) => k.uitkomst === 'bevestigd').map((k) => domeinVan(k.vraag)));
  const domeinen: DomeinScore[] = (Object.keys(DOMEIN_NAAM) as Domein[])
    .filter((d) => d !== 'ontwikkeling' || opts.heeftMaatwerk)
    .map((d) => {
      const vragen = VRAGEN.filter((v) => v.domein === d);
      const niveaus = vragen.map((v) => niveauVan(v.id)).filter((n): n is number => n !== null);
      const genoeg = niveaus.length > 0 && niveaus.length * 2 >= vragen.length;
      let niveau = genoeg ? Math.floor(niveaus.reduce((a, b) => a + b, 0) / niveaus.length) : null;
      const tegenD = tegen.filter((t) => t.domein === d);
      // De scan weegt zwaarder dan een claim: met een tegenstrijdigheid hooguit niveau 2.
      if (niveau !== null && tegenD.length) niveau = Math.min(niveau, 2);
      const bron: DomeinScore['bron'] = tegenD.some((t) => t.bron === 'koppeling')
        ? 'verkoper, tegengesproken door koppeling'
        : tegenD.length
          ? 'verkoper, tegengesproken door scan'
          : bevestigd.has(d)
            ? 'verkoper, bevestigd door koppeling'
            : 'verkoper';
      return { domein: d, naam: DOMEIN_NAAM[d], niveau, beantwoord: niveaus.length, vragen: vragen.length, bron };
    });
  const bekend = domeinen.filter((d) => d.niveau !== null);
  // Het totaal is het zwakste onderwerp, afgerond naar boven op het gemiddelde als dat maar één niveau scheelt:
  // een organisatie is zo sterk als haar zwakste schakel.
  const niveau = bekend.length * 2 >= domeinen.length ? Math.min(...bekend.map((d) => d.niveau!), Math.round(bekend.reduce((a, d) => a + d.niveau!, 0) / bekend.length)) : null;
  const zwakste = bekend.filter((d) => d.niveau === Math.min(...bekend.map((x) => x.niveau!))).map((d) => d.naam.toLowerCase());
  const zin =
    niveau === null
      ? 'Te weinig antwoorden om de volwassenheid te beoordelen. Wat niet is ingevuld telt niet als in orde.'
      : `Niveau ${niveau} van 5 volgens de antwoorden van de verkoper${tegen.length ? `, met ${tegen.length} ${tegen.length === 1 ? 'punt' : 'punten'} waar de scan of de koppeling iets anders ziet` : ''}. Zwakste punt: ${zwakste.slice(0, 2).join(' en ')}.`;
  return { niveau, zin, domeinen, tegenstrijdigheden: tegen };
}

// --- Invoer uit het formulier -----------------------------------------------

export interface VragenlijstInvoer {
  antwoorden: Antwoorden;
  apps: Applicatie[];
  verkoper: VerkoperIntegratie;
}

const bool = (x: unknown): boolean | null => (x === 'ja' ? true : x === 'nee' ? false : null);
const num = (x: unknown, max: number): number | null => {
  const n = typeof x === 'number' ? x : typeof x === 'string' && x.trim() !== '' ? Number(x) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n) : null;
};
const een = <T extends string>(x: unknown, opties: readonly T[]): T | null => (typeof x === 'string' && (opties as readonly string[]).includes(x) ? (x as T) : null);
const tekst = (x: unknown, max: number): string | null => (typeof x === 'string' && x.trim() ? x.trim().slice(0, max) : null);

/** Leest het platte formulier (vraag-id's, app_1_naam, ...) en gooit alles weg wat niet klopt. */
export function leesVragenlijst(body: Record<string, unknown>): VragenlijstInvoer {
  const antwoorden: Antwoorden = {};
  for (const v of VRAGEN) {
    const w = body[v.id];
    if (typeof w === 'string' && v.opties.some((o) => o.waarde === w)) antwoorden[v.id] = w;
  }
  const apps: Applicatie[] = [];
  for (let i = 1; i <= MAX_APPLICATIES; i++) {
    const naam = tekst(body[`app_${i}_naam`], 80);
    if (!naam) continue;
    apps.push({
      naam,
      soort: een(body[`app_${i}_soort`], ['saas', 'standaard-eigen-server', 'standaard-aangepast', 'maatwerk'] as const),
      kritisch: bool(body[`app_${i}_kritisch`]),
      eigendom: een(body[`app_${i}_eigendom`], ['bedrijf', 'leverancier', 'onduidelijk'] as const),
      gemaaktDoor: een(body[`app_${i}_gemaaktdoor`], ['intern', 'bureau', 'freelancer', 'leverancier'] as const),
      kenners: num(body[`app_${i}_kenners`], 1000),
      documentatie: een(body[`app_${i}_documentatie`], ['geen', 'deels', 'goed'] as const),
      laatsteUpdate: een(body[`app_${i}_update`], ['kwartaal', 'jaar', 'langer'] as const),
      dataExport: bool(body[`app_${i}_export`]),
      overdraagbaar: bool(body[`app_${i}_overdraagbaar`]),
      opzegMaanden: num(body[`app_${i}_opzeg`], 120),
    });
  }
  return {
    antwoorden,
    apps,
    verkoper: {
      medewerkers: num(body.medewerkers, 100000),
      kantoor: een(body.kantoor, ['microsoft365', 'google', 'anders'] as const),
      eigenServers: bool(body.eigen_servers),
    },
  };
}

export function leesKoperPlan(body: Record<string, unknown>): KoperPlan {
  return {
    ambitie: een(body.ambitie, ['zelfstandig', 'deels', 'volledig'] as const),
    kantoor: een(body.koper_kantoor, ['microsoft365', 'google', 'anders'] as const),
    kernsystemen: tekst(body.koper_kernsystemen, 200),
  };
}

/** Hoeveel van de vragenlijst is ingevuld (voor de voortgangsbalk). */
export function vragenlijstVoortgang(v: VragenlijstInvoer): { beantwoord: number; totaal: number } {
  const heeftMaatwerk = v.apps.some((a) => a.soort === 'maatwerk' || a.soort === 'standaard-aangepast');
  const vragen = VRAGEN.filter((q) => q.domein !== 'ontwikkeling' || heeftMaatwerk);
  const beantwoord = vragen.filter((q) => v.antwoorden[q.id] && v.antwoorden[q.id] !== 'weet-niet').length + (v.apps.length ? 1 : 0) + (v.verkoper.medewerkers !== null ? 1 : 0);
  return { beantwoord, totaal: vragen.length + 2 };
}

/**
 * Bibliotheken naast het oordeel over een applicatie: een bekende kwetsbaarheid of
 * een licentie die kan verplichten eigen code te delen maakt van "bezit" "aandacht".
 */
function metBibliotheken(
  b: AppBeoordeling,
  lijsten: { applicatie: string; zin: string; kwetsbaar: number; sterkCopyleft: number; kwetsbaarGecontroleerd: boolean }[],
): AppBeoordeling {
  if (b.app.soort !== 'maatwerk' && b.app.soort !== 'standaard-aangepast') return b;
  const l = lijsten.find((x) => x.applicatie.trim().toLowerCase() === b.app.naam.trim().toLowerCase());
  if (!l) return { ...b, bibliotheken: null };
  const redenen = [...b.redenen];
  if (l.kwetsbaar) redenen.push(`${l.kwetsbaar} ${l.kwetsbaar === 1 ? 'bibliotheek heeft' : 'bibliotheken hebben'} een bekende kwetsbaarheid: laat ze bijwerken.`);
  if (l.sterkCopyleft) redenen.push(`${l.sterkCopyleft} ${l.sterkCopyleft === 1 ? 'bibliotheek heeft' : 'bibliotheken hebben'} een licentie die kan verplichten eigen code te delen: laat een jurist kijken.`);
  const zwaar = l.kwetsbaar > 0 || l.sterkCopyleft > 0;
  const oordeel: AppOordeel = zwaar && b.oordeel === 'bezit' ? 'aandacht' : b.oordeel;
  return { ...b, oordeel, redenen: oordeel !== b.oordeel ? redenen.filter((r) => !r.startsWith('Van het bedrijf, gedocumenteerd')) : redenen, bibliotheken: l.zin };
}

export interface VragenlijstUitkomst {
  ingediendOp: string | null;
  /** "mail (rol)" van wie indiende: verkoper of koperskant. */
  ingediendDoor?: string | null;
  /** Laatste keer opgeslagen na het indienen (de koper ziet dan de nieuwe antwoorden). */
  gewijzigdOp?: string | null;
  gewijzigdDoor?: string | null;
  /** Ingediend of gewijzigd na de oplevering: niet door de reviewer gezien. */
  naOplevering?: boolean;
  volwassenheid: Volwassenheid;
  software: AppBeoordeling[];
  integratie: Integratie;
  /** DD-checklistpunten die de verkoper heeft beantwoord (geen 'weet niet'). */
  beantwoordePunten: string[];
}

export function beoordeelVragenlijst(
  v: VragenlijstInvoer,
  plan: KoperPlan,
  opts: {
    scan: ScanSignalen | null;
    domeinHouderOnbekend: boolean;
    ingediendOp: Date | null;
    koppeling?: KoppelingToets[];
    bibliotheken?: { applicatie: string; zin: string; kwetsbaar: number; sterkCopyleft: number; kwetsbaarGecontroleerd: boolean }[];
  },
): VragenlijstUitkomst {
  const software = v.apps.map((a) => metBibliotheken(beoordeelApplicatie(a), opts.bibliotheken ?? []));
  const heeftMaatwerk = v.apps.some((a) => a.soort === 'maatwerk' || a.soort === 'standaard-aangepast');
  const beantwoordePunten = [...new Set(VRAGEN.filter((q) => q.ddPunt && v.antwoorden[q.id] && v.antwoorden[q.id] !== 'weet-niet').map((q) => q.ddPunt!))];
  if (v.apps.length) beantwoordePunten.push('it-architectuur', 'it-softwarecontracten', 'ip-eigen-software');
  return {
    ingediendOp: opts.ingediendOp?.toISOString() ?? null,
    volwassenheid: beoordeelVolwassenheid(v.antwoorden, { heeftMaatwerk, scan: opts.scan, koppeling: opts.koppeling }),
    software,
    integratie: schatIntegratie(plan, v.verkoper, software, { domeinHouderOnbekend: opts.domeinHouderOnbekend }),
    beantwoordePunten: [...new Set(beantwoordePunten)],
  };
}
