/**
 * Catalogus van koppelingen: alleen-lezen toegang tot systemen van de klant
 * (Microsoft 365, cloudopslag, routers, ...). Per koppeling staat hier in gewone
 * taal wat we zien, wat we bewust niet zien, welke rechten we vragen en hoe de
 * IT-beheerder het verleent en weer intrekt.
 *
 * Grens (ontwerp 27-11-2026): alleen configuratie en metadata, nooit inhoud van
 * bestanden, mail of databases, en nooit schrijfrechten. Rechten die inhoud kunnen
 * lezen staan daarom niet in deze lijst; de test bewaakt dat.
 */

import { AWS_KOPPELING, AZURE_KOPPELING, CLOUDFLARE_KOPPELING, DIGITALOCEAN_KOPPELING, HETZNER_KOPPELING } from './cloud/catalogus.ts';

export type KoppelingId =
  | 'microsoft365'
  | 'google-workspace'
  | 'aws'
  | 'azure'
  | 'google-cloud'
  | 'google-search-console'
  | 'cloudflare'
  | 'hetzner'
  | 'digitalocean'
  | 'intune'
  | 'unifi'
  | 'meraki'
  | 'connector'
  | 'rmm';

export type Categorie = 'accounts' | 'website' | 'cloud' | 'netwerk' | 'beheer';

export const CATEGORIEEN: { id: Categorie; naam: string; uitleg: string }[] = [
  { id: 'accounts', naam: 'Kantoor en accounts', uitleg: 'Mail, bestanden delen, inloggen en de apps die daar toegang toe hebben.' },
  { id: 'website', naam: 'Website en vindbaarheid', uitleg: 'Wat Google zelf over je website weet: staat hij in de index, en zijn er fouten.' },
  { id: 'cloud', naam: 'Cloud, servers en opslag', uitleg: 'Opslag, servers en databases bij een cloudleverancier.' },
  { id: 'netwerk', naam: 'Netwerk en apparaten', uitleg: 'Routers, NAS, camera’s, printers en andere apparaten op kantoor.' },
  { id: 'beheer', naam: 'Laptops en servers in beheer', uitleg: 'Updates en beveiliging van apparaten die al centraal beheerd worden.' },
];

/** testmodus: de hele flow is te proberen met nepdata. binnenkort: alleen uitleg en "laat me weten". */
export type Beschikbaarheid = 'testmodus' | 'binnenkort';
export type Pakket = 'mkb' | 'business';

export interface Recht {
  /** Technische naam zoals de IT-beheerder hem in het toestemmingsscherm ziet. */
  naam: string;
  /** Wat het in gewone taal betekent. */
  uitleg: string;
}

export interface VoorbeeldBevinding {
  urgentie: 'crit' | 'warn' | 'ok';
  titel: string;
  actie: string;
}

/**
 * Optionele verdieping onder het korte stappenplan ("Meer uitleg per stap"), voor wie
 * geen IT-achtergrond heeft. De korte stappen blijven de standaard.
 */
/** Schematisch scherm bij een stap: waar je klikt. Geen echte schermafbeelding van de dienst. */
export interface StapScherm {
  icoon: 'kopieer' | 'inloggen' | 'menu' | 'delegatie' | 'toevoegen' | 'controleren' | 'downloaden' | 'plakken' | 'sleutel';
  /** Waar het scherm bij hoort, bijv. "Google Admin-console". */
  app: string;
  /** Kruimelpad bovenin, bijv. ["Beveiliging", "Toegangs- en gegevensbeheer"]. */
  pad?: string[];
  elementen: { tekst: string; soort: 'knop' | 'veld' | 'blok' | 'tekst'; klik?: boolean }[];
}

export interface Verdieping {
  /**
   * Maak de pagina persoonlijk met het domein van de klant. {domein} wordt vervangen door een
   * geverifieerd domein van de organisatie.
   */
  domeinIntro?: { titel: string; uitleg: string };
  /** Per korte stap een icoon en schematisch scherm (zelfde volgorde als stappen). Altijd zichtbaar. */
  schermen?: StapScherm[];
  /** Om te kopiëren in de klantomgeving en op de IT-pagina. waarde null = nog niet beschikbaar (met uitleg). */
  kopieer: { label: string; waarde: string | null; uitleg: string }[];
  /** Begrippen in gewone taal. */
  begrippen: { term: string; uitleg: string }[];
  /** Per korte stap, in dezelfde volgorde: wat je op het scherm ziet, en waar je op let. */
  perStap: { jeZiet: string; letOp?: string }[];
  /** Veelgemaakte fouten en wat je dan doet. */
  fouten: { probleem: string; oplossing: string }[];
  /** Intrekken, stap voor stap. */
  intrekken: string[];
  /** Kant-en-klare mail aan de IT-beheerder ([link] = deellink met het stappenplan). */
  mail: { onderwerp: string; tekst: string };
  /** Wat we wel en niet tegen Google zelf hebben gecontroleerd (eerlijk, ook voor ons). */
  gecontroleerd: string;
}

export interface Koppeling {
  id: KoppelingId;
  naam: string;
  categorie: Categorie;
  /** Eén zin voor de kaart in het overzicht. */
  kort: string;
  beschikbaarheid: Beschikbaarheid;
  /** Vanaf welk pakket de koppeling inbegrepen is. */
  pakket: Pakket;
  /** Wie het moet doen, bijv. "Globale beheerder van Microsoft 365". */
  wie: string;
  duur: string;
  /** Hoe de klant toegang geeft, in één woord voor de kaart. */
  methode: string;
  zien: string[];
  nietZien: string[];
  rechten: Recht[];
  /** Stappenplan voor de IT-beheerder of IT-partner. */
  stappen: string[];
  /** Hoe IT het aan de kant van de dienst zelf intrekt (los van Qbicle). */
  intrekkenBijDienst: string;
  voorbeeldBevindingen: VoorbeeldBevinding[];
  verdieping?: Verdieping;
  /**
   * Gesloten bèta (vlag aan voor deze organisatie, zie vlag.ts): eerst een toestemmingsstap.
   * De klant vinkt aan dat hij dit gelezen heeft; we leggen versie, wie en wanneer vast in het audit-log.
   */
  beta?: { versie: string; punten: string[] };
}

/** De vier Workspace-scopes als één regel om te plakken (zelfde als WORKSPACE_SCOPES; de test bewaakt dat). */
export const GOOGLE_WORKSPACE_SCOPES_REGEL = [
  'https://www.googleapis.com/auth/admin.directory.user.readonly',
  'https://www.googleapis.com/auth/admin.directory.domain.readonly',
  'https://www.googleapis.com/auth/admin.reports.audit.readonly',
  'https://www.googleapis.com/auth/cloud-identity.policies.readonly',
].join(',');

export const KOPPELINGEN: Koppeling[] = [
  {
    id: 'microsoft365',
    naam: 'Microsoft 365',
    categorie: 'accounts',
    kort: 'Vijf controles: MFA voor iedereen, beheerders, doorsturen van mail, oude inlogmethoden en gasten of vergeten accounts.',
    beschikbaarheid: 'testmodus',
    pakket: 'mkb',
    wie: 'Globale beheerder van Microsoft 365',
    duur: 'ongeveer 3 minuten',
    methode: 'Toestemming via Microsoft',
    zien: [
      'Of iedereen MFA heeft ingesteld, en of MFA verplicht is',
      'Hoeveel (globale) beheerders er zijn, en of zij allemaal MFA hebben',
      'Of mail automatisch naar adressen buiten het bedrijf mag worden doorgestuurd',
      'Of oude inlogmethoden zonder MFA (IMAP, POP, SMTP) geblokkeerd zijn',
      'Gastaccounts en accounts die lang niet zijn gebruikt',
    ],
    nietZien: [
      'De inhoud van mails, bestanden, chats of agenda’s',
      'Regels of instellingen in losse mailboxen',
      'Wachtwoorden of telefoonnummers voor MFA',
      'Wijzigen kunnen we niets: alle rechten zijn alleen-lezen',
    ],
    rechten: [
      { naam: 'Organization.Read.All', uitleg: 'Naam van de organisatie en jullie domeinen lezen. Zo controleren we dat deze omgeving echt van jullie is.' },
      { naam: 'User.Read.All', uitleg: 'Lijst van accounts lezen: naam, gast of medewerker, aan of uit.' },
      { naam: 'AuditLog.Read.All', uitleg: 'Wie MFA heeft ingesteld, de laatste inlog en inlogs met oude methoden (geen inhoud).' },
      { naam: 'Policy.Read.All', uitleg: 'Beveiligingsregels lezen, zoals de beveiligingsstandaarden en voorwaardelijke toegang.' },
      { naam: 'RoleManagement.Read.Directory', uitleg: 'Lezen wie welke beheerdersrol heeft.' },
      { naam: 'SecurityEvents.Read.All', uitleg: 'De Microsoft Secure Score lezen, waaronder of doorsturen naar buiten geblokkeerd is.' },
    ],
    stappen: [
      'Klik hieronder op "Toestemming geven bij Microsoft". Je komt op de inlogpagina van Microsoft zelf.',
      'Log in met een account dat Globale beheerder is.',
      'Microsoft toont de app "Qbicle" met zes rechten. Controleer dat ze allemaal eindigen op ".Read" of ".Read.All" en klik op Accepteren.',
      'Je komt terug bij Qbicle. Klik op "Controleren": we lezen direct en tonen de vijf controles.',
    ],
    intrekkenBijDienst: 'Microsoft Entra-beheercentrum → Identiteit → Toepassingen → Bedrijfstoepassingen → Qbicle → Eigenschappen → Verwijderen.',
    verdieping: {
      kopieer: [],
      begrippen: [
        { term: 'MFA', uitleg: 'Inloggen met een tweede stap, zoals een code of de Authenticator-app op je telefoon. Met alleen een gestolen wachtwoord kom je dan niet binnen.' },
        { term: 'Globale beheerder', uitleg: 'Het account dat alles mag in Microsoft 365. Microsoft adviseert er minder dan vijf, en minstens twee.' },
        { term: 'Toestemming (admin consent)', uitleg: 'Eén klik waarmee een globale beheerder de app Qbicle toelaat in jullie omgeving, met precies de rechten die Microsoft op het scherm toont.' },
        { term: 'Entra ID P1', uitleg: 'Extra beveiliging van Microsoft, standaard in Microsoft 365 Business Premium. Zonder P1 geeft Microsoft sommige gegevens niet vrij; dan zie je "niet gecontroleerd".' },
      ],
      perStap: [
        { jeZiet: 'Een knop naar login.microsoftonline.com: het echte adres van Microsoft.' },
        { jeZiet: 'Het inlogscherm van Microsoft.', letOp: 'Een gewoon account kan geen toestemming geven voor de hele organisatie; dan krijg je de melding "beheerdersgoedkeuring vereist".' },
        { jeZiet: 'Een lijst "Aangevraagde machtigingen" met de zes rechten en de uitgever van de app.', letOp: 'Staat er iets met Write, Mail.Read of Files? Klik dan niet op Accepteren en neem contact met ons op.' },
        { jeZiet: 'Qbicle met de melding "Toestemming gegeven" en de knop Controleren.' },
      ],
      fouten: [
        { probleem: '"Beheerdersgoedkeuring vereist" of "Need admin approval"', oplossing: 'Je bent geen globale beheerder. Vraag het aan wie dat wel is, of stuur hem de link voor IT.' },
        { probleem: 'Na Controleren: "geen van die domeinen is in Qbicle geverifieerd"', oplossing: 'Verifieer eerst jullie domein onder Domeinen in Qbicle. Daarmee bewijzen we dat de Microsoft-omgeving en het Qbicle-account van hetzelfde bedrijf zijn.' },
        { probleem: 'Veel controles op "niet gecontroleerd"', oplossing: 'Jullie hebben waarschijnlijk geen Entra ID P1 (Business Standard of Basic). Dat is geen fout. Met Business Premium kunnen we alles controleren.' },
      ],
      intrekken: [
        'In Qbicle: klik op "Koppeling intrekken". We lezen daarna niets meer.',
        'Bij Microsoft: Entra-beheercentrum → Bedrijfstoepassingen → zoek "Qbicle" → Eigenschappen → Verwijderen. Daarmee vervallen ook alle rechten.',
      ],
      mail: {
        onderwerp: 'Verzoek: Qbicle alleen-lezen toegang geven tot onze Microsoft 365 (3 minuten)',
        tekst: [
          'Hoi,',
          '',
          'We gebruiken Qbicle om te zien hoe veilig onze systemen zijn die aan internet hangen. Voor Microsoft 365 doet Qbicle vijf controles: MFA voor iedereen, beheerders, doorsturen van mail naar buiten, oude inlogmethoden en gast- of vergeten accounts.',
          '',
          'Daarvoor vraagt Qbicle zes alleen-lezen rechten. Qbicle leest nooit mails, bestanden of chats en kan niets wijzigen.',
          '',
          'Wil je dit voor ons doen? Je hebt er een globale beheerder voor nodig en het kost ongeveer 3 minuten. Het stappenplan staat in deze link (7 dagen geldig):',
          '[link]',
          '',
          'Bedankt!',
        ].join('\n'),
      },
      gecontroleerd:
        'Gebouwd op 1 december 2026 tegen de documentatie van Microsoft Graph en een nagemaakte Graph. Nog niet doorlopen in een echte Microsoft 365-omgeving, dus jullie schermen kunnen er iets anders uitzien.',
    },
    beta: {
      versie: 'microsoft365-beta-2026-12-01',
      punten: [
        'Qbicle leest alleen instellingen van jullie Microsoft 365: accounts en MFA, beheerders, beveiligingsregels, de Secure Score en inlogs met oude methoden.',
        'Qbicle leest nooit de inhoud van mails, bestanden, chats of agenda’s, en kijkt niet in mailboxen. Er zijn alleen zes leesrechten; wijzigen kan niet.',
        'Jullie kunnen de toegang altijd intrekken, in Qbicle en in het Microsoft Entra-beheercentrum. Opgehaalde instellingen wissen we binnen 30 dagen.',
        'Dit is een bèta, vóór de externe beveiligingstest van januari. Uitkomsten kunnen nog onvolledig zijn. Afspraken over de verwerking staan in de bèta-afspraak met Qbicle (Nexpitch BV).',
      ],
    },
    voorbeeldBevindingen: [
      { urgentie: 'crit', titel: '3 van de 14 medewerkers loggen in zonder MFA', actie: 'Zet MFA verplicht aan voor iedereen.' },
      { urgentie: 'warn', titel: '5 globale beheerders, advies is 2 tot 4', actie: 'Geef 3 mensen een lichtere beheerdersrol.' },
      { urgentie: 'ok', titel: 'Oude inlogmethoden (IMAP, POP) zijn geblokkeerd', actie: 'Niets doen.' },
    ],
  },
  {
    id: 'google-workspace',
    naam: 'Google Workspace',
    categorie: 'accounts',
    kort: 'Tweestapsverificatie, beheerders, Gmail-instellingen, delen in Drive en apps met toegang.',
    beschikbaarheid: 'testmodus',
    pakket: 'mkb',
    wie: 'Superbeheerder van Google Workspace (het account dat alles mag)',
    duur: 'ongeveer 5 minuten',
    methode: 'Toestemming via Google',
    zien: [
      'Welke accounts er zijn en of ze tweestapsverificatie gebruiken',
      'Wie (super)beheerder is, en accounts die lang niet zijn gebruikt',
      'Gmail-instellingen: automatisch doorsturen naar buiten, POP en IMAP',
      'Of Drive-bestanden met iedereen op internet gedeeld mogen worden',
      'Welke apps van andere partijen toegang hebben gekregen tot mail of Drive (alleen de naam van de app, niet de mail zelf)',
      'Je domeinen, zodat de domeinscan ook SPF, DKIM en DMARC van je mail controleert',
    ],
    nietZien: ['De inhoud van mails, documenten, chats of agenda’s', 'Wachtwoorden', 'Privé-accounts die eindigen op @gmail.com', 'Wijzigen kunnen we niets: alle rechten zijn alleen-lezen'],
    rechten: [
      { naam: 'admin.directory.user.readonly', uitleg: 'Lijst van accounts lezen, met beheerdersrol, tweestapsverificatie en laatste inlog.' },
      { naam: 'admin.directory.domain.readonly', uitleg: 'Domeinen in de omgeving lezen.' },
      { naam: 'admin.reports.audit.readonly', uitleg: 'Logboek lezen welke apps toegang kregen (geen inhoud).' },
      { naam: 'cloud-identity.policies.readonly', uitleg: 'Instellingen van Gmail en Drive lezen, zoals doorsturen en delen.' },
    ],
    stappen: [
      'Kopieer hierboven het nummer (Client-ID) en de regel met de vier leesrechten.',
      'Ga naar admin.google.com en log in als superbeheerder: het account dat alles mag in jullie Google Workspace.',
      'Open het menu (☰) en ga naar Beveiliging → Toegangs- en gegevensbeheer → API-besturingselementen. Klik bij Domeinbrede delegatie op "Beheer domeinbrede delegatie".',
      'Klik op "Nieuw toevoegen". Plak het nummer bij Client-ID en de regel met rechten bij OAuth-scopes, en klik op "Autoriseren".',
      'Ga terug naar deze pagina, vul het e-mailadres van die superbeheerder in en klik op "Controleren".',
    ],
    intrekkenBijDienst: 'Google Admin-console → Beveiliging → Toegangs- en gegevensbeheer → API-besturingselementen → Beheer domeinbrede delegatie → Qbicle → Verwijderen.',
    verdieping: {
      domeinIntro: {
        titel: 'Koppel de Google Workspace van {domein}',
        uitleg:
          'Gmail met jullie eigen domein (zoals naam@{domein}) hoort bij Google Workspace. Het gaat dus om de zakelijke omgeving van {domein}, niet om privé-accounts die eindigen op @gmail.com: daar kijken we niet in.',
      },
      kopieer: [
        {
          label: 'Het nummer dat Google moet toelaten (Client-ID)',
          waarde: null,
          uitleg:
            'Dit nummer is van Qbicle, niet van jullie. Google herkent er de app aan die mag meekijken. In testmodus nog niet beschikbaar; straks staat hier een lange reeks cijfers.',
        },
        {
          label: 'Vier leesrechten (OAuth-scopes)',
          waarde: GOOGLE_WORKSPACE_SCOPES_REGEL,
          uitleg: 'Plak deze regel in zijn geheel, met de komma’s ertussen. Alle vier eindigen op "readonly": alleen bekijken.',
        },
      ],
      schermen: [
        {
          icoon: 'kopieer',
          app: 'Qbicle',
          elementen: [
            { tekst: 'Nummer (Client-ID)', soort: 'veld' },
            { tekst: 'Vier leesrechten (OAuth-scopes)', soort: 'veld' },
            { tekst: 'Kopieer', soort: 'knop', klik: true },
          ],
        },
        {
          icoon: 'inloggen',
          app: 'admin.google.com',
          elementen: [
            { tekst: 'E-mailadres van de superbeheerder', soort: 'veld' },
            { tekst: 'Volgende', soort: 'knop', klik: true },
          ],
        },
        {
          icoon: 'menu',
          app: 'Google Admin-console',
          pad: ['☰ Menu', 'Beveiliging', 'Toegangs- en gegevensbeheer', 'API-besturingselementen'],
          elementen: [
            { tekst: 'Domeinbrede delegatie', soort: 'tekst' },
            { tekst: 'Beheer domeinbrede delegatie', soort: 'knop', klik: true },
          ],
        },
        {
          icoon: 'toevoegen',
          app: 'Google Admin-console',
          pad: ['API-besturingselementen', 'Domeinbrede delegatie'],
          elementen: [
            { tekst: 'Nieuw toevoegen', soort: 'knop', klik: true },
            { tekst: 'Client-ID: plak het nummer', soort: 'veld' },
            { tekst: 'OAuth-scopes: plak de regel met rechten', soort: 'veld' },
            { tekst: 'Autoriseren', soort: 'knop', klik: true },
          ],
        },
        {
          icoon: 'controleren',
          app: 'Qbicle',
          elementen: [
            { tekst: 'E-mailadres van de superbeheerder', soort: 'veld' },
            { tekst: 'Controleren', soort: 'knop', klik: true },
          ],
        },
      ],
      begrippen: [
        { term: 'Superbeheerder', uitleg: 'Het account met alle rechten in jullie Google Workspace, vaak van de eigenaar of de IT-partner. Alleen een superbeheerder mag een app als Qbicle toegang geven, en alleen namens een superbeheerder laat Google de beveiligingsinstellingen zien.' },
        { term: 'Client-ID', uitleg: 'Het vaste nummer waarmee Qbicle zich bij Google meldt, zoals een klantnummer. Het is van Qbicle, niet van jullie: zo weet Google welke app de toegang krijgt. Het is geen wachtwoord en niet geheim.' },
        { term: 'OAuth-scopes', uitleg: 'Googles woord voor de rechten: de lijst van wat Qbicle mag. Alle vier eindigen op "readonly", dus alleen bekijken en nooit wijzigen.' },
        { term: 'Domeinbrede delegatie', uitleg: 'Googles naam voor: een app mag namens een beheerder meekijken in de instellingen van het hele bedrijf. Daarom vul je hier het nummer van Qbicle in: zo zeg je tegen Google welke app dat mag, en met welke rechten. Met alleen leesrechten kan Qbicle kijken, niet aankomen. Jullie beheerder kan het altijd weer verwijderen; dan stopt de toegang direct.' },
        { term: 'Wat Qbicle nooit leest', uitleg: 'De inhoud van mails, documenten, chats en agenda’s, en wachtwoorden. Daarvoor vragen we geen rechten. Krijgt Qbicle per ongeluk toch meer, dan waarschuwt Qbicle zelf.' },
      ],
      perStap: [
        {
          jeZiet: 'Twee vakken met een knop Kopieer. Het nummer is een lange reeks cijfers. De rechten zijn één lange regel die begint met https://www.googleapis.com/auth/.',
          letOp: 'Kopieer de regel met rechten in zijn geheel, zonder spaties of enters ertussen.',
        },
        {
          jeZiet: 'Het inlogscherm van Google en daarna de Google Admin-console: een startpagina met onderdelen als Gebruikers, Apps en Beveiliging.',
          letOp: 'Zie je geen Beveiliging, of krijg je een melding dat je geen toegang hebt? Dan ben je geen superbeheerder. Vraag de eigenaar van het account.',
        },
        {
          jeZiet: 'De pagina API-besturingselementen, met onder andere een blok Domeinbrede delegatie. Na de klik zie je een lijst met apps die al toegang hebben (die kan leeg zijn).',
          letOp: 'Is je Admin-console in het Engels? Dan heet het Security → Access and data control → API controls → Manage Domain Wide Delegation.',
        },
        {
          jeZiet: 'Een venster met twee invulvelden, Client-ID en OAuth-scopes, en een knop Autoriseren. Daarna staat Qbicle in de lijst.',
          letOp: 'Klik daarna bij Qbicle op "Details bekijken" en controleer dat alle vier de rechten er staan. Mist er een? Klik op Bewerken, voeg hem toe en klik opnieuw op Autoriseren.',
        },
        {
          jeZiet: 'In Qbicle een veld voor het e-mailadres en de knop Controleren. Na een paar minuten zie je de eerste uitkomst, of een melding wat er nog mist.',
          letOp: 'Het hoofddomein van jullie Google Workspace (bijvoorbeeld jullie-bedrijf.nl) moet in Qbicle onder Domeinen geverifieerd zijn. Anders weigert Qbicle, zodat niemand de omgeving van een ander bedrijf kan koppelen.',
        },
      ],
      fouten: [
        { probleem: 'Ik zie Beveiliging of API-besturingselementen niet.', oplossing: 'Je bent ingelogd met een account zonder superbeheerdersrechten. Log in met de superbeheerder, of vraag die persoon de stappen te doen (stuur de mail hieronder).' },
        { probleem: 'Qbicle zegt: "Google geeft geen toestemming voor deze rechten".', oplossing: 'Meestal is de regel met rechten niet goed geplakt (een spatie, een enter of een ontbrekend stuk), of het nummer klopt niet. Open in de Admin-console bij Qbicle "Details bekijken", vergelijk met wat Qbicle toont en pas het aan via Bewerken.' },
        { probleem: 'Alles is goed ingevuld, maar het werkt nog niet.', oplossing: 'Volgens Google werkt het meestal binnen een paar minuten, maar het kan tot 24 uur duren. Klik later nog eens op Controleren.' },
        { probleem: 'Qbicle zegt dat het beheerdersaccount niet klopt.', oplossing: 'Vul het adres in van een superbeheerder, niet van een gewone beheerder of een groepsadres. Controleer ook dat het account niet is opgeschort.' },
        { probleem: 'Qbicle weigert: het domein is niet geverifieerd.', oplossing: 'Verifieer eerst het hoofddomein van jullie Google Workspace in Qbicle onder Domeinen. Klik daarna opnieuw op Controleren.' },
        { probleem: 'Qbicle meldt "meer rechten dan nodig".', oplossing: 'Bij Qbicle staan meer dan de vier leesrechten. Haal de extra rechten weg via Bewerken. Qbicle gebruikt ze niet.' },
      ],
      intrekken: [
        'In Qbicle: klik op "Koppeling intrekken". Qbicle stopt meteen met lezen.',
        'In de Admin-console: Beveiliging → Toegangs- en gegevensbeheer → API-besturingselementen → Beheer domeinbrede delegatie.',
        'Klik op Qbicle en daarna op Verwijderen. Volgens Google houdt de toegang dan direct op.',
        'Staat goedkeuring door meerdere beheerders aan? Dan moet een tweede superbeheerder het verwijderen goedkeuren.',
      ],
      mail: {
        onderwerp: 'Verzoek: Qbicle alleen-lezen toegang geven tot onze Google Workspace (5 minuten)',
        tekst: [
          'Hoi,',
          '',
          'We gebruiken Qbicle om te zien hoe veilig onze systemen zijn die aan internet hangen. Voor Google Workspace heeft Qbicle alleen-lezen toegang nodig tot een paar beveiligingsinstellingen: tweestapsverificatie, beheerders, instellingen van Gmail en Drive, en apps met toegang.',
          '',
          'Qbicle leest nooit de inhoud van mails, documenten of agenda’s en kan niets wijzigen. Alle vier de rechten eindigen op "readonly".',
          '',
          'Wil je dit voor ons doen? Je hebt er een superbeheerdersaccount voor nodig en het kost ongeveer 5 minuten. Het stappenplan staat in deze link, met het nummer en de rechten om te kopiëren. De link werkt 7 dagen:',
          '[link]',
          '',
          'Laat je ook weten welk superbeheerdersadres ik in Qbicle moet invullen?',
          '',
          'Bedankt!',
        ].join('\n'),
      },
      gecontroleerd:
        'Gecontroleerd op 30 november 2026 tegen de hulppagina’s van Google, in het Nederlands en Engels: de menunamen, het venster "Nieuw toevoegen", de vier rechten en de wachttijd tot 24 uur. Nog niet doorlopen in een echte Google Workspace, dus jullie schermen kunnen er iets anders uitzien.',
    },
    beta: {
      versie: 'google-workspace-beta-2026-11-30',
      punten: [
        'Qbicle leest alleen instellingen van jullie Google Workspace: accounts en tweestapsverificatie, beheerders, instellingen van Gmail en Drive, apps met toegang en domeinen.',
        'Qbicle leest nooit de inhoud van mails, documenten, chats of agenda’s, en geen wachtwoorden. Er zijn alleen vier leesrechten (readonly); wijzigen kan niet.',
        'Jullie kunnen de toegang altijd intrekken, in Qbicle en in de Google Admin-console. Opgehaalde instellingen wissen we binnen 30 dagen.',
        'Dit is een bèta, vóór de externe beveiligingstest van januari. Uitkomsten kunnen nog onvolledig zijn. Afspraken over de verwerking staan in de bèta-afspraak met Qbicle (Nexpitch BV).',
      ],
    },
    voorbeeldBevindingen: [
      { urgentie: 'crit', titel: '2 beheerders zonder tweestapsverificatie', actie: 'Zet tweestapsverificatie verplicht aan voor beheerders.' },
      { urgentie: 'warn', titel: 'Medewerkers mogen mail automatisch doorsturen naar buiten', actie: 'Zet automatisch doorsturen uit in de Gmail-instellingen.' },
      { urgentie: 'warn', titel: 'Drive mag delen met iedereen op internet', actie: 'Beperk delen tot het eigen domein en vertrouwde partijen.' },
    ],
  },
  AWS_KOPPELING,
  AZURE_KOPPELING,
  {
    id: 'google-cloud',
    naam: 'Google Cloud',
    categorie: 'cloud',
    kort: 'Openbare opslag, open poorten, servers, Cloud Run en databases in je projecten.',
    beschikbaarheid: 'testmodus',
    pakket: 'business',
    wie: 'Eigenaar van het Google Cloud-project of de organisatie',
    duur: 'ongeveer 5 minuten',
    methode: 'Leesrol op project',
    zien: [
      'Opslagbuckets die voor iedereen leesbaar zijn (allUsers)',
      'Firewallregels die beheer- of databasepoorten openzetten naar internet',
      'Servers en vaste IP-adressen die vanaf internet bereikbaar zijn (die gaan mee in de scan)',
      'Cloud Run-diensten die openbaar zijn',
      'Cloud SQL-databases: bereikbaar vanaf internet, versleutelde verbindingen, back-ups',
    ],
    nietZien: ['Bestanden in opslag of gegevens in databases', 'Sleutels en wachtwoorden', 'Wijzigen kunnen we niets'],
    rechten: [{ naam: 'roles/iam.securityReviewer', uitleg: 'Lijsten en instellingen van alle onderdelen lezen, plus wie welke rechten heeft. Niet de gegevens zelf.' }],
    stappen: [
      'Kies in Qbicle Google Cloud en kopieer het e-mailadres van het Qbicle-serviceaccount.',
      'Ga in console.cloud.google.com naar IAM en beheer → IAM en kies bovenaan het project (of de hele organisatie).',
      'Klik op "Toegang verlenen", plak het serviceaccount en kies de rol "Security Reviewer". Opslaan.',
      'Zet op het project het label "qbicle" met de code die je in Qbicle ziet (IAM en beheer → Labels). Zo weten we zeker dat het project van jullie is.',
      'Vul in Qbicle de project-id in (of laat leeg voor alle projecten met dat label) en klik op "Controleren".',
    ],
    intrekkenBijDienst: 'Google Cloud-console → IAM en beheer → IAM → het Qbicle-serviceaccount → Toegang verwijderen.',
    beta: {
      versie: 'google-cloud-beta-2026-11-30',
      punten: [
        'Qbicle leest alleen instellingen van jullie Google Cloud-projecten: opslag, firewallregels, servers en IP-adressen, Cloud Run en databases.',
        'Qbicle leest nooit bestanden in opslag of gegevens in databases. Er is alleen de leesrol Security Reviewer; wijzigen kan niet.',
        'Jullie kunnen de toegang altijd intrekken, in Qbicle en in IAM van Google Cloud. Opgehaalde instellingen wissen we binnen 30 dagen.',
        'Dit is een bèta, vóór de externe beveiligingstest van januari. Uitkomsten kunnen nog onvolledig zijn. Afspraken over de verwerking staan in de bèta-afspraak met Qbicle (Nexpitch BV).',
      ],
    },
    voorbeeldBevindingen: [
      { urgentie: 'crit', titel: 'Bucket is leesbaar voor iedereen (allUsers)', actie: 'Verwijder allUsers uit de rechten van de bucket.' },
      { urgentie: 'crit', titel: 'Extern bureaublad (poort 3389) open voor heel internet', actie: 'Sta alleen het IP-adres van kantoor of een VPN toe.' },
    ],
  },
  {
    id: 'google-search-console',
    naam: 'Google Search Console',
    categorie: 'website',
    kort: 'Staat je website in Google, welke fouten ziet Google, en hoe vaak verschijn je in zoekresultaten.',
    beschikbaarheid: 'testmodus',
    pakket: 'mkb',
    wie: 'Eigenaar van de website in Google Search Console (vaak je webbouwer of marketingpartij)',
    duur: 'ongeveer 2 minuten',
    methode: 'Gebruiker toevoegen',
    zien: [
      'Of Google de voorpagina in zijn index heeft, en wanneer Google hem voor het laatst las',
      'Waarom niet, als Google dat zegt (bijvoorbeeld door noindex of robots.txt)',
      'Welk adres Google als echte versie van de voorpagina kiest',
      'Fouten die Google in je sitemaps meldt',
      'Hoe vaak je website de afgelopen 28 dagen in zoekresultaten verscheen en werd aangeklikt, volgens Google',
    ],
    nietZien: ['Op welke zoekwoorden je gevonden wordt', 'Gegevens van bezoekers', 'Websites die niet bij je bevestigde domeinen horen', 'Wijzigen kunnen we niets: we vragen alleen leesrechten'],
    rechten: [{ naam: 'webmasters.readonly (gebruiker met recht "Beperkt")', uitleg: 'Gegevens van Search Console lezen. Instellingen wijzigen of sitemaps indienen kan niet.' }],
    stappen: [
      'Kopieer hierboven het e-mailadres van het Qbicle-account.',
      'Ga naar search.google.com/search-console en kies je website (of het domein).',
      'Ga naar Instellingen → Gebruikers en rechten en klik op "Gebruiker toevoegen".',
      'Plak het e-mailadres, kies het recht "Beperkt" en klik op "Toevoegen".',
      'Ga terug naar deze pagina en klik op "Controleren".',
    ],
    intrekkenBijDienst: 'Google Search Console → Instellingen → Gebruikers en rechten → het Qbicle-account → Toegang verwijderen.',
    beta: {
      versie: 'google-search-console-beta-2026-12-04',
      punten: [
        'Qbicle leest uit Google Search Console alleen: staat de voorpagina in Google, welk adres kiest Google, fouten in sitemaps en hoe vaak je website de afgelopen 28 dagen werd getoond en aangeklikt.',
        'Qbicle leest geen zoekwoorden en geen gegevens van bezoekers, en alleen websites van domeinen die jullie in Qbicle bevestigd hebben. Wijzigen kan niet: we vragen alleen leesrechten.',
        'Intrekken in Qbicle stopt het lezen. Haal ook het Qbicle-account weg in Search Console (Instellingen → Gebruikers en rechten): pas dan heeft Qbicle helemaal geen toegang meer. Opgehaalde gegevens wissen we binnen 30 dagen.',
        'Dit is een bèta, vóór de externe beveiligingstest van januari. Uitkomsten kunnen nog onvolledig zijn. Afspraken over de verwerking staan in de bèta-afspraak met Qbicle (Nexpitch BV).',
      ],
    },
    verdieping: {
      kopieer: [
        {
          label: 'E-mailadres van het Qbicle-account',
          waarde: null,
          uitleg: 'Dit adres is van Qbicle, niet van jullie. In testmodus nog niet beschikbaar; straks staat hier een adres dat eindigt op .iam.gserviceaccount.com.',
        },
      ],
      begrippen: [
        { term: 'Search Console', uitleg: 'Gratis dienst van Google waarin de eigenaar van een website ziet hoe Google die website leest en toont.' },
        { term: 'Eigendom', uitleg: 'Een website of domein in Search Console. Wij lezen alleen eigendommen van domeinen die je in Qbicle bevestigd hebt.' },
        { term: 'Beperkt', uitleg: 'Het laagste recht in Search Console: alleen gegevens bekijken.' },
      ],
      perStap: [
        { jeZiet: 'Het e-mailadres met een kopieerknop.' },
        { jeZiet: 'Links bovenin een keuzelijst met je websites.', letOp: 'Zie je je website niet? Vraag je webbouwer of marketingpartij: die heeft Search Console vaak ingesteld.' },
        { jeZiet: 'Een lijst met gebruikers en rechts bovenin de knop "Gebruiker toevoegen".', letOp: 'Alleen een eigenaar van het eigendom kan gebruikers toevoegen.' },
        { jeZiet: 'Een venster met een veld voor het e-mailadres en een keuze voor het recht.' },
        { jeZiet: 'Binnen een minuut verschijnt hier wat Google over je website weet.' },
      ],
      fouten: [
        { probleem: '"We zien nog geen Search Console-eigendom van je bevestigde domeinen."', oplossing: 'Controleer of het adres goed geplakt is en of het eigendom bij een domein hoort dat je in Qbicle bevestigd hebt.' },
        { probleem: 'De knop "Gebruiker toevoegen" ontbreekt.', oplossing: 'Je bent geen eigenaar van het eigendom. Vraag de eigenaar (vaak je webbouwer) om het te doen.' },
        { probleem: 'Je hebt geen Search Console voor je website.', oplossing: 'Vraag je webbouwer of marketingpartij om Search Console in te stellen. Het is gratis; daarna kun je Qbicle toevoegen.' },
      ],
      intrekken: ['Ga in Search Console naar Instellingen → Gebruikers en rechten.', 'Klik bij het Qbicle-account op de drie puntjes en kies "Toegang verwijderen".', 'Klik in Qbicle op "Ontkoppelen".'],
      mail: {
        onderwerp: 'Qbicle toegang geven tot Google Search Console',
        tekst: 'Hoi,\n\nWe willen in Qbicle zien wat Google over onze website weet. Kun je in Google Search Console het Qbicle-account toevoegen als gebruiker met recht "Beperkt"? Dat kost ongeveer 2 minuten. Het stappenplan staat hier: [link]\n\nQbicle kan alleen lezen, niets wijzigen.\n\nBedankt!',
      },
      gecontroleerd: 'De route (gebruiker toevoegen met recht Beperkt, scope webmasters.readonly, URL-inspectie, sitemaps en zoekresultaten) volgt de documentatie van Google. Nog niet getest in een echte Search Console.',
    },
    voorbeeldBevindingen: [
      { urgentie: 'warn', titel: 'Volgens Google staat de voorpagina niet in de index, door een noindex in de pagina.', actie: 'Vraag je webbouwer of marketingpartij of dit bewust is.' },
      { urgentie: 'warn', titel: 'Google meldt 3 fouten in de sitemap.', actie: 'Laat je webbouwer de sitemap herstellen.' },
    ],
  },
  CLOUDFLARE_KOPPELING,
  HETZNER_KOPPELING,
  DIGITALOCEAN_KOPPELING,
  {
    id: 'intune',
    naam: 'Microsoft Intune',
    categorie: 'beheer',
    kort: 'Laptops en telefoons: versleuteling, besturingssysteem en of ze aan de regels voldoen.',
    beschikbaarheid: 'binnenkort',
    pakket: 'business',
    wie: 'Globale beheerder of Intune-beheerder',
    duur: 'ongeveer 2 minuten (bovenop Microsoft 365)',
    methode: 'Extra toestemming via Microsoft',
    zien: ['Welke laptops en telefoons er zijn', 'Schijfversleuteling aan of uit', 'Versie van het besturingssysteem', 'Laatste keer gezien'],
    nietZien: ['Bestanden of apps op het apparaat', 'Locatie van het apparaat', 'Wijzigen of wissen kunnen we niets'],
    rechten: [
      { naam: 'DeviceManagementManagedDevices.Read.All', uitleg: 'Lijst van beheerde apparaten en hun status lezen.' },
      { naam: 'DeviceManagementConfiguration.Read.All', uitleg: 'Ingestelde regels lezen.' },
    ],
    stappen: ['Zorg dat Microsoft 365 al gekoppeld is.', 'Klik in Qbicle op "Intune toevoegen" en accepteer de twee extra rechten bij Microsoft.'],
    intrekkenBijDienst: 'Zelfde als Microsoft 365: verwijder de app Qbicle in Entra.',
    voorbeeldBevindingen: [{ urgentie: 'warn', titel: '4 laptops zonder schijfversleuteling', actie: 'Zet BitLocker of FileVault aan via Intune.' }],
  },
  {
    id: 'unifi',
    naam: 'UniFi (Ubiquiti)',
    categorie: 'netwerk',
    kort: 'Routers, access points en welke apparaten er in je netwerk hangen.',
    beschikbaarheid: 'testmodus',
    pakket: 'business',
    wie: 'Eigenaar of beheerder van de UniFi Site Manager',
    duur: 'ongeveer 3 minuten',
    methode: 'API-sleutel (alleen-lezen)',
    zien: ['Firmware van routers en access points', 'Poorten die naar binnen zijn doorgezet', 'Apparaten in het netwerk (soort en merk)'],
    nietZien: ['Wat er over het netwerk verstuurd wordt', 'Wifi-wachtwoorden', 'Wijzigen kunnen we niets'],
    rechten: [{ naam: 'Site Manager API-sleutel', uitleg: 'Een sleutel die alleen kan lezen. UniFi biedt geen schrijfrechten via deze sleutel.' }],
    stappen: [
      'Log in op unifi.ui.com en ga naar API.',
      'Klik op "Create API Key", noem hem "Qbicle" en kopieer de sleutel.',
      'Plak de sleutel in Qbicle en klik op "Controleren".',
    ],
    intrekkenBijDienst: 'unifi.ui.com → API → sleutel "Qbicle" → Verwijderen.',
    voorbeeldBevindingen: [
      { urgentie: 'warn', titel: 'Poort 8080 doorgezet naar een camera', actie: 'Haal de doorzetting weg en gebruik de app van de fabrikant of een VPN.' },
      { urgentie: 'ok', titel: 'Firmware van router is actueel', actie: 'Niets doen.' },
    ],
  },
  {
    id: 'meraki',
    naam: 'Cisco Meraki',
    categorie: 'netwerk',
    kort: 'Firewalls, switches en access points: firmware en open poorten.',
    beschikbaarheid: 'testmodus',
    pakket: 'business',
    wie: 'Organisatiebeheerder in het Meraki-dashboard',
    duur: 'ongeveer 5 minuten',
    methode: 'API-sleutel (alleen-lezen)',
    zien: ['Firmware van apparaten', 'Firewallregels en doorgezette poorten', 'Apparaten in het netwerk'],
    nietZien: ['Netwerkverkeer', 'Wijzigen kunnen we niets'],
    rechten: [{ naam: 'API-sleutel van een account met "Read-only" op de organisatie', uitleg: 'Maak een apart account met alleen leesrechten en gebruik daarvan de sleutel.' }],
    stappen: [
      'Maak in het Meraki-dashboard een beheerder "qbicle@jouwbedrijf.nl" met organisatierechten "Read-only".',
      'Log in als die beheerder, ga naar Mijn profiel → API-toegang en maak een sleutel.',
      'Plak de sleutel in Qbicle en klik op "Controleren".',
    ],
    intrekkenBijDienst: 'Meraki-dashboard → Organisatie → Beheerders → qbicle verwijderen.',
    voorbeeldBevindingen: [{ urgentie: 'warn', titel: 'Firmware van firewall is 2 versies achter', actie: 'Plan de update in het Meraki-dashboard.' }],
  },
  {
    id: 'connector',
    naam: 'Qbicle Connector',
    categorie: 'netwerk',
    kort: 'Een kleine app in je netwerk die NAS, printers, camera’s en andere apparaten herkent.',
    beschikbaarheid: 'testmodus',
    pakket: 'business',
    wie: 'Iemand met een computer op kantoor die aan blijft staan',
    duur: 'ongeveer 5 minuten',
    methode: 'App met koppelcode',
    zien: ['Apparaten in het netwerk: soort, merk en model', 'Firmwareversie van NAS en camera’s (waar het apparaat die zelf laat zien)', 'Of beheerpagina’s van apparaten van buiten bereikbaar zijn'],
    nietZien: ['Bestanden op de NAS of computers', 'Netwerkverkeer', 'Namen van apparaten en MAC-adressen gaan niet naar Qbicle', 'Actief zoeken alleen met een getekende scanopdracht'],
    rechten: [{ naam: 'Koppelcode (15 minuten geldig)', uitleg: 'Koppelt de app aan jouw organisatie. Per Connector een eigen sleutel die je kunt intrekken.' }],
    stappen: [
      'Kies in Qbicle Connector en klik op "Koppelcode maken".',
      'Download de app voor Mac of Windows (of de Docker-versie voor IT-partners) en start hem.',
      'Vul de koppelcode in. De app zoekt rustig naar apparaten zonder iets te testen of aan te passen.',
    ],
    intrekkenBijDienst: 'Verwijder de app van de computer. Intrekken in Qbicle maakt de sleutel direct ongeldig.',
    voorbeeldBevindingen: [
      { urgentie: 'crit', titel: 'NAS (Synology) met firmware met bekend lek', actie: 'Installeer de update via DSM → Configuratiescherm → Bijwerken.' },
      { urgentie: 'warn', titel: 'Printer met beheerpagina zonder wachtwoord', actie: 'Stel een beheerderswachtwoord in op de printer.' },
    ],
  },
  {
    id: 'rmm',
    naam: 'Beheertool van je IT-partner',
    categorie: 'beheer',
    kort: 'Updates en antivirus van servers en laptops via NinjaOne, Datto of N-able.',
    beschikbaarheid: 'binnenkort',
    pakket: 'business',
    wie: 'Je IT-partner',
    duur: 'ongeveer 10 minuten',
    methode: 'Lees-API van de beheertool',
    zien: ['Ontbrekende updates per server en laptop', 'Antivirus aan of uit', 'Systemen zonder ondersteuning (bijv. Windows Server 2012)'],
    nietZien: ['Bestanden op apparaten', 'Op afstand meekijken of ingrijpen kunnen we niet'],
    rechten: [{ naam: 'API-sleutel met alleen leesrechten', uitleg: 'Je IT-partner maakt een sleutel aan die alleen apparaten en hun status kan lezen.' }],
    stappen: ['Je IT-partner maakt in de beheertool een API-sleutel met alleen leesrechten.', 'Je IT-partner plakt de sleutel in Qbicle bij jouw organisatie.'],
    intrekkenBijDienst: 'In de beheertool de API-sleutel "Qbicle" verwijderen.',
    voorbeeldBevindingen: [{ urgentie: 'crit', titel: 'Server mist beveiligingsupdates van 3 maanden', actie: 'Laat je IT-partner de updates deze week installeren.' }],
  },
];

/** Rechten die inhoud lezen of iets wijzigen. Mogen nooit in de catalogus staan. */
export const VERBODEN_RECHTEN = [
  /^Mail\./i,
  /^Files\./i,
  /^Sites\.Read/i,
  /^Chat\./i,
  /^Calendars\./i,
  /ReadWrite/i,
  /s3:GetObject/i,
  /Storage Blob Data/i,
  /^drive(\.|$)/i,
  /^gmail/i,
  /database:read/i,
  /Read & Write/i,
  /:(create|update|delete)$/i,
];

export function vindKoppeling(id: string): Koppeling | undefined {
  return KOPPELINGEN.find((k) => k.id === id);
}

/** Is de koppeling inbegrepen bij het pakket van de klant? */
export function inPakket(k: Koppeling, plan: string | null | undefined): boolean {
  if (k.pakket === 'mkb') return true;
  return plan === 'business';
}
