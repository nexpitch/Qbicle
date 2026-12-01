import type { Koppeling, StapScherm } from '../catalogus.ts';
import { AWS_ROL } from './aws.ts';
import { CLOUDFLARE_RECHTEN } from './cloudflare.ts';
import { DIGITALOCEAN_RECHTEN, DIGITALOCEAN_SCOPES } from './digitalocean.ts';
import { HETZNER_RECHTEN } from './hetzner.ts';

/**
 * Catalogusregels voor AWS, Azure en Cloudflare (cloudkoppelingen, 30-11-2026).
 * Ontwerpregel: één getal, één zin, één knop. Korte stappen met een icoon en een schets;
 * de uitleg voor wie het nooit deed zit in de uitklapper.
 */

const BETA_SLOT =
  'Dit is een bèta, vóór de externe beveiligingstest van januari. Uitkomsten kunnen nog onvolledig zijn. Afspraken over de verwerking staan in de bèta-afspraak met Qbicle (Nexpitch BV).';

export const AWS_KOPPELING: Koppeling = {
  id: 'aws',
  naam: 'Amazon Web Services (AWS)',
  categorie: 'cloud',
  kort: "Servers, IP-adressen, load balancers, API's en opslag die vanaf internet bereikbaar zijn, plus open poorten.",
  beschikbaarheid: 'testmodus',
  pakket: 'business',
  wie: 'Iemand die in AWS rollen mag aanmaken (beheerder van het account)',
  duur: 'ongeveer 5 minuten',
  methode: 'Leesrol via één bestand',
  zien: [
    'Servers en vaste IP-adressen die vanaf internet bereikbaar zijn (die gaan mee in de scan)',
    "Load balancers, API's (API Gateway), CloudFront en DNS-records in Route 53",
    'Beveiligingsgroepen die beheer- of databasepoorten openzetten naar heel internet',
    'Per opslagbucket: openbaar of niet',
    'Databases met een openbaar adres',
    'Of het hoofdaccount (root) MFA heeft, hoe oud toegangssleutels zijn en of logging aan staat',
  ],
  nietZien: [
    'Bestanden in opslag, gegevens in databases of logboeken: die zijn in de rol zelfs uitdrukkelijk verboden',
    'Wachtwoorden, geheimen en API-sleutels',
    'Wijzigen kunnen we niets: elke actie in de rol is Describe, List of Get',
  ],
  rechten: [
    { naam: `Rol ${AWS_ROL} (eigen beleid, alleen lezen)`, uitleg: 'Een korte lijst leesacties voor precies wat Qbicle laat zien. Bewust niet ReadOnlyAccess: die leest ook bestanden.' },
    { naam: 'Verbod op inhoud en geheimen (Deny)', uitleg: 'Bestanden, databaserecords, geheimen en logboeken lezen is in de rol verboden. Een verbod wint in AWS altijd, ook als iemand later meer rechten toevoegt.' },
    { naam: 'Externe ID (jullie eigen code)', uitleg: 'Alleen Qbicle mét jullie code kan de rol gebruiken. Zo kan geen andere klant van Qbicle bij jullie account.' },
  ],
  stappen: [
    'Download het bestand voor jullie AWS-account. Jullie eigen code staat er al in.',
    'Log in op console.aws.amazon.com en open CloudFormation (typ het in de zoekbalk bovenaan).',
    'Klik op "Stack maken", kies "Een sjabloonbestand uploaden" en upload het bestand. Noem de stack Qbicle.',
    'Klik door naar het laatste scherm, vink onderaan aan dat AWS een rol mag maken en klik op "Verzenden". Wacht tot er CREATE_COMPLETE staat.',
    'Open het tabblad Uitvoer, kopieer de waarde bij RolArn, plak hem hier en klik op "Controleren".',
  ],
  intrekkenBijDienst: 'AWS-console → CloudFormation → stack "Qbicle" → Verwijderen. De rol verdwijnt dan direct en Qbicle kan niets meer lezen.',
  verdieping: {
    kopieer: [],
    schermen: [
      { icoon: 'downloaden', app: 'Qbicle', elementen: [{ tekst: 'Bestand downloaden', soort: 'knop', klik: true }, { tekst: 'qbicle-aws-account.json', soort: 'tekst' }] },
      { icoon: 'inloggen', app: 'console.aws.amazon.com', elementen: [{ tekst: 'Zoeken: CloudFormation', soort: 'veld', klik: true }] },
      {
        icoon: 'toevoegen',
        app: 'CloudFormation',
        pad: ['Stacks', 'Stack maken'],
        elementen: [{ tekst: 'Een sjabloonbestand uploaden', soort: 'veld', klik: true }, { tekst: 'Stacknaam: Qbicle', soort: 'veld' }, { tekst: 'Volgende', soort: 'knop', klik: true }],
      },
      {
        icoon: 'controleren',
        app: 'CloudFormation',
        pad: ['Stack maken', 'Controleren'],
        elementen: [{ tekst: '☐ Ik ga ermee akkoord dat AWS CloudFormation IAM-resources maakt', soort: 'veld', klik: true }, { tekst: 'Verzenden', soort: 'knop', klik: true }],
      },
      { icoon: 'plakken', app: 'CloudFormation', pad: ['Stacks', 'Qbicle', 'Uitvoer'], elementen: [{ tekst: 'RolArn  arn:aws:iam::…:role/QbicleAlleenLezen', soort: 'blok', klik: true }] },
    ],
    begrippen: [
      { term: 'CloudFormation', uitleg: 'Een onderdeel van AWS dat dingen voor je aanmaakt volgens een bestand. Zo hoef je niets zelf in te stellen: het bestand maakt precies één rol aan, en verder niets.' },
      { term: 'Stack', uitleg: 'Wat CloudFormation van het bestand maakt. Verwijder je de stack, dan verdwijnt de rol ook weer.' },
      { term: 'Rol', uitleg: 'Een set rechten die een andere partij mag aannemen, zonder wachtwoord of sleutel. Qbicle krijgt geen eigen account bij jullie.' },
      { term: 'Externe ID', uitleg: 'Een code die alleen bij jullie organisatie in Qbicle hoort. AWS laat Qbicle de rol alleen gebruiken met die code. Geheim is hij niet; kiezen of wijzigen kan alleen Qbicle.' },
      { term: 'RolArn', uitleg: 'Het volledige “adres” van de rol, bijv. arn:aws:iam::123456789012:role/QbicleAlleenLezen. Dat plak je in Qbicle.' },
    ],
    perStap: [
      { jeZiet: 'Een knop om het bestand te downloaden. Het heet qbicle-aws-account.json.', letOp: 'Pas het bestand niet aan. Bekijken mag: het is gewone tekst, en je ziet precies welke rechten erin staan.' },
      { jeZiet: 'De startpagina van de AWS-console. Bovenaan staat een zoekbalk.', letOp: 'Rechtsboven staat een regio, bijv. Frankfurt. Welke je kiest maakt niet uit: een rol geldt voor het hele account.' },
      { jeZiet: 'Een scherm met "Sjabloon opgeven". Kies "Een sjabloonbestand uploaden" en klik op "Bestand kiezen".', letOp: 'Bij Parameters staat jullie code (ExterneId) al ingevuld. Laat die zo.' },
      { jeZiet: 'Een paar schermen met instellingen. Die hoef je niet te wijzigen: klik steeds op Volgende. Op het laatste scherm staat een vinkje over IAM-resources.', letOp: 'Zonder dat vinkje weigert AWS. De status staat eerst op CREATE_IN_PROGRESS; ververs na een minuut.' },
      { jeZiet: 'Het tabblad Uitvoer (Outputs) met één regel: RolArn.', letOp: 'Kopieer de hele waarde, van arn: tot en met QbicleAlleenLezen.' },
    ],
    fouten: [
      { probleem: 'De stack staat op ROLLBACK_COMPLETE of CREATE_FAILED.', oplossing: 'Kijk in het tabblad Gebeurtenissen. Meestal mist het vinkje of mag je account geen rollen maken. Verwijder de mislukte stack en probeer het opnieuw met een beheerdersaccount.' },
      { probleem: '"Role with name QbicleAlleenLezen already exists".', oplossing: 'De koppeling is al eens gemaakt. Gebruik de bestaande stack (tabblad Uitvoer), of verwijder de oude stack eerst.' },
      { probleem: 'Qbicle zegt: "AWS laat Qbicle deze rol niet gebruiken".', oplossing: 'Controleer dat de stack klaar is (CREATE_COMPLETE) en dat je het bestand uit deze organisatie in Qbicle gebruikte. Een bestand van een andere organisatie heeft een andere code.' },
      { probleem: 'Qbicle meldt "meer rechten dan nodig".', oplossing: 'Iemand heeft extra beleid aan de rol gehangen, zoals ReadOnlyAccess. Haal dat weg in IAM → Rollen → QbicleAlleenLezen. Qbicle gebruikt het niet, en inhoud blijft door het verbod toch onleesbaar.' },
      { probleem: 'Bij een onderdeel staat "niet gecontroleerd".', oplossing: 'Dat betekent niet dat het in orde is. Soms is er een nieuwere versie van het bestand: werk de stack bij met het nieuwe bestand (Stack bijwerken → Huidig sjabloon vervangen).' },
    ],
    intrekken: [
      'In Qbicle: klik op "Koppeling intrekken". Qbicle stopt meteen.',
      'In AWS: CloudFormation → Stacks → Qbicle → Verwijderen. De rol is dan weg en niemand kan hem nog gebruiken.',
    ],
    mail: {
      onderwerp: 'Verzoek: Qbicle alleen-lezen toegang geven tot ons AWS-account (5 minuten)',
      tekst: [
        'Hoi,',
        '',
        "We gebruiken Qbicle om te zien welke systemen van ons aan internet hangen en hoe veilig ze zijn. Voor AWS heeft Qbicle een rol nodig die alleen leest: servers, IP-adressen, load balancers, API's, opslag (openbaar of niet) en een paar beveiligingsinstellingen.",
        '',
        'Bestanden, gegevens in databases, logboeken en geheimen zijn in de rol uitdrukkelijk verboden. Wijzigen kan niet.',
        '',
        'Het stappenplan en het bestand staan in deze link (7 dagen geldig). Het bestand maakt via CloudFormation één rol aan:',
        '[link]',
        '',
        'Wil je mij daarna de RolArn uit het tabblad Uitvoer sturen?',
        '',
        'Bedankt!',
      ].join('\n'),
    },
    gecontroleerd:
      'Gecontroleerd op 30 november 2026 tegen de documentatie van AWS (CloudFormation, IAM en StackSets). De bestanden zijn nog niet in een echt AWS-account uitgevoerd; menunamen in de Nederlandse console kunnen iets afwijken.',
  },
  beta: {
    versie: 'aws-beta-2026-11-30',
    punten: [
      "Qbicle leest alleen internetgerichte onderdelen en beveiligingsinstellingen van jullie AWS-account: servers, IP-adressen, load balancers, API's, opslag, databases en een paar accountinstellingen.",
      'Qbicle leest nooit bestanden, databaserecords, logboeken of geheimen. Dat is in de rol zelfs uitdrukkelijk verboden; wijzigen kan niet.',
      'Jullie kunnen de toegang altijd intrekken, in Qbicle en door de stack in AWS te verwijderen. Opgehaalde instellingen wissen we binnen 30 dagen.',
      BETA_SLOT,
    ],
  },
  voorbeeldBevindingen: [
    { urgentie: 'crit', titel: 'Bucket "facturen-backup" is voor iedereen leesbaar', actie: 'Zet "Block Public Access" aan op deze bucket.' },
    { urgentie: 'crit', titel: 'Extern bureaublad (poort 3389) open voor heel internet', actie: 'Sta alleen het IP-adres van kantoor of de VPN toe.' },
  ],
};

/** Stappen voor een hele AWS-organisatie (één bestand in het beheeraccount). */
export const AWS_ORGANISATIE_STAPPEN: { tekst: string; scherm: StapScherm }[] = [
  {
    tekst: 'Zet eenmalig "vertrouwde toegang" voor StackSets aan: CloudFormation → StackSets → bovenaan "Vertrouwde toegang inschakelen". Staat het al aan, sla dit over.',
    scherm: { icoon: 'controleren', app: 'CloudFormation', pad: ['StackSets'], elementen: [{ tekst: 'Vertrouwde toegang met AWS Organizations inschakelen', soort: 'knop', klik: true }] },
  },
  {
    tekst: 'Kopieer in AWS Organizations het id van de wortel (Root). Het begint met r-, bijvoorbeeld r-ab12.',
    scherm: { icoon: 'kopieer', app: 'AWS Organizations', pad: ['AWS-accounts'], elementen: [{ tekst: 'Root  r-ab12', soort: 'blok', klik: true }] },
  },
  {
    tekst: 'Download het bestand voor de hele organisatie en maak er in het beheeraccount een stack van in CloudFormation, zoals bij één account. Plak bij Organisatiewortel het id van de wortel.',
    scherm: { icoon: 'downloaden', app: 'CloudFormation', pad: ['Stack maken', 'Parameters'], elementen: [{ tekst: 'ExterneId: qbicle-… (staat er al)', soort: 'veld' }, { tekst: 'Organisatiewortel: r-ab12', soort: 'veld', klik: true }] },
  },
  {
    tekst: 'Vink aan dat AWS rollen mag maken en klik op "Verzenden". Het bestand zet de rol in het beheeraccount én in alle andere accounts, ook in accounts die later bijkomen.',
    scherm: { icoon: 'controleren', app: 'CloudFormation', pad: ['Stack maken', 'Controleren'], elementen: [{ tekst: '☐ AWS CloudFormation mag IAM-resources met eigen namen maken', soort: 'veld', klik: true }, { tekst: 'Verzenden', soort: 'knop', klik: true }] },
  },
  {
    tekst: 'Wacht tot er CREATE_COMPLETE staat, kopieer RolArn uit het tabblad Uitvoer, plak hem hier en klik op "Controleren".',
    scherm: { icoon: 'plakken', app: 'CloudFormation', pad: ['Stacks', 'Qbicle', 'Uitvoer'], elementen: [{ tekst: 'RolArn  arn:aws:iam::…:role/QbicleAlleenLezen', soort: 'blok', klik: true }] },
  },
];

export const AZURE_KOPPELING: Koppeling = {
  id: 'azure',
  naam: 'Microsoft Azure',
  categorie: 'cloud',
  kort: "Openbare IP-adressen, websites, API's, opslag en databases die vanaf internet bereikbaar zijn, plus open poorten.",
  beschikbaarheid: 'testmodus',
  pakket: 'business',
  wie: 'Globale beheerder van Microsoft, en eigenaar van het Azure-abonnement',
  duur: 'ongeveer 5 minuten',
  methode: 'Toestemming + leesrol, zonder geheim',
  zien: [
    'Openbare IP-adressen en waar ze aan hangen (die gaan mee in de scan)',
    "Load balancers, application gateways, Front Door, websites (App Service), API's en Azure DNS",
    'Netwerkregels die beheer- of databasepoorten openzetten naar heel internet',
    'Opslagaccounts die openbare toegang toestaan',
    'Databases die vanaf heel internet bereikbaar zijn',
  ],
  nietZien: ['Bestanden in opslag of gegevens in databases', 'Sleutels van opslagaccounts en geheimen in Key Vault', 'Wijzigen kunnen we niets'],
  rechten: [
    { naam: 'Lezer (Reader) op het abonnement', uitleg: 'De ingebouwde rol van Microsoft om instellingen te bekijken. Geeft geen sleutels en geen toegang tot bestanden of gegevens.' },
    { naam: 'Toestemming voor de app Qbicle', uitleg: 'Zo komt de app Qbicle in jullie omgeving, zodat je hem de rol kunt geven. Jullie hoeven geen app te maken of een geheim over te typen.' },
  ],
  stappen: [
    'Klik op "Toestemming geven bij Microsoft" en log in met een account dat Globale beheerder is. Klik op Accepteren.',
    'Ga in portal.azure.com naar Abonnementen, kies het abonnement en open Toegangsbeheer (IAM).',
    'Klik op Toevoegen → Roltoewijzing toevoegen, kies de rol Lezer en klik op Volgende.',
    'Klik op "Leden selecteren", zoek "Qbicle", kies de app en klik op "Beoordelen en toewijzen".',
    'Kom terug naar deze pagina en klik op "Controleren".',
  ],
  intrekkenBijDienst: 'Azure-portal → Abonnement → Toegangsbeheer (IAM) → Roltoewijzingen → Qbicle verwijderen. Helemaal weg: Microsoft Entra → Bedrijfstoepassingen → Qbicle → Verwijderen.',
  verdieping: {
    kopieer: [],
    schermen: [
      { icoon: 'inloggen', app: 'login.microsoftonline.com', elementen: [{ tekst: 'Qbicle vraagt toestemming', soort: 'tekst' }, { tekst: 'Accepteren', soort: 'knop', klik: true }] },
      { icoon: 'menu', app: 'portal.azure.com', pad: ['Abonnementen', 'jullie abonnement', 'Toegangsbeheer (IAM)'], elementen: [{ tekst: 'Toegangsbeheer (IAM)', soort: 'knop', klik: true }] },
      { icoon: 'toevoegen', app: 'portal.azure.com', pad: ['Toegangsbeheer (IAM)', 'Roltoewijzing toevoegen'], elementen: [{ tekst: '+ Toevoegen', soort: 'knop', klik: true }, { tekst: 'Rol: Lezer', soort: 'veld', klik: true }] },
      { icoon: 'sleutel', app: 'portal.azure.com', pad: ['Roltoewijzing toevoegen', 'Leden'], elementen: [{ tekst: 'Leden selecteren: Qbicle', soort: 'veld', klik: true }, { tekst: 'Beoordelen en toewijzen', soort: 'knop', klik: true }] },
      { icoon: 'controleren', app: 'Qbicle', elementen: [{ tekst: 'Controleren', soort: 'knop', klik: true }] },
    ],
    begrippen: [
      { term: 'Abonnement', uitleg: 'Het “account” in Azure waar jullie servers en opslag onder vallen, en waar de rekening bij hoort. Hebben jullie er meer, geef dan per abonnement de rol, of één keer op de beheergroep erboven.' },
      { term: 'Lezer', uitleg: 'De ingebouwde rol van Microsoft om te kijken, niet om aan te komen. Sleutels van opslag en bestanden vallen er niet onder.' },
      { term: 'Toestemming', uitleg: 'Microsoft vraagt een beheerder of de app Qbicle in jullie omgeving mag. Pas daarna kun je Qbicle in Azure een rol geven.' },
    ],
    perStap: [
      { jeZiet: 'Het inlogscherm van Microsoft en daarna een scherm "Aangevraagde machtigingen" voor de app Qbicle.', letOp: 'Zie je "Beheerdersgoedkeuring vereist"? Dan ben je geen Globale beheerder. Stuur de mail hieronder naar je beheerder.' },
      { jeZiet: 'Een lijst abonnementen. Klik op de naam en daarna links op Toegangsbeheer (IAM).', letOp: 'Zie je geen abonnement? Dan heb je er geen rechten op. Vraag de eigenaar.' },
      { jeZiet: 'Een lijst rollen. Typ "Lezer" (of "Reader") in de zoekbalk.', letOp: 'Kies niet Bijdrager of Eigenaar: die mogen wijzigen.' },
      { jeZiet: 'Een zoekvenster voor gebruikers, groepen en apps. Typ Qbicle.', letOp: 'Staat Qbicle er niet tussen, dan is stap 1 nog niet gelukt.' },
      { jeZiet: 'In Qbicle de uitkomst: welke abonnementen we zien.', letOp: 'Azure kan er tot een paar minuten over doen voor de rol werkt.' },
    ],
    fouten: [
      { probleem: 'Ik kan Qbicle niet vinden bij "Leden selecteren".', oplossing: 'De toestemming in stap 1 is nog niet gegeven of is met een gewoon account gedaan. Doe stap 1 opnieuw met een Globale beheerder.' },
      { probleem: 'Qbicle ziet geen abonnement.', oplossing: 'De rol Lezer staat nog niet op het abonnement, of Azure is nog bezig. Wacht vijf minuten en klik opnieuw op Controleren.' },
      { probleem: 'Qbicle meldt "meer rechten dan nodig".', oplossing: 'Qbicle heeft een rol als Bijdrager of Eigenaar gekregen. Verwijder die bij Toegangsbeheer (IAM) en laat alleen Lezer staan.' },
    ],
    intrekken: [
      'In Qbicle: klik op "Koppeling intrekken". Qbicle stopt meteen.',
      'In Azure: Abonnement → Toegangsbeheer (IAM) → Roltoewijzingen → Qbicle → Verwijderen.',
      'Helemaal weg: Microsoft Entra → Bedrijfstoepassingen → Qbicle → Eigenschappen → Verwijderen. Let op: dat stopt ook een koppeling met Microsoft 365.',
    ],
    mail: {
      onderwerp: 'Verzoek: Qbicle alleen-lezen toegang geven tot ons Azure-abonnement (5 minuten)',
      tekst: [
        'Hoi,',
        '',
        "We gebruiken Qbicle om te zien welke systemen van ons aan internet hangen en hoe veilig ze zijn. Voor Azure heeft Qbicle de ingebouwde rol Lezer nodig op ons abonnement: IP-adressen, websites, API's, opslag en netwerkregels.",
        '',
        'Qbicle krijgt geen sleutels en kan geen bestanden of gegevens lezen of iets wijzigen. Er is geen app-registratie of geheim nodig.',
        '',
        'Het stappenplan staat in deze link (7 dagen geldig):',
        '[link]',
        '',
        'Bedankt!',
      ].join('\n'),
    },
    gecontroleerd:
      'Gecontroleerd op 30 november 2026 tegen de documentatie van Microsoft (beheerderstoestemming, Azure RBAC en de rol Lezer). Nog niet doorlopen met een echte Azure-omgeving; menunamen kunnen iets afwijken.',
  },
  beta: {
    versie: 'azure-beta-2026-11-30',
    punten: [
      "Qbicle leest alleen internetgerichte onderdelen en hun beveiligingsinstellingen in jullie Azure-abonnement: IP-adressen, netwerkregels, websites, API's, opslag en databases.",
      'Qbicle krijgt alleen de rol Lezer. Geen sleutels, geen bestanden of gegevens, en wijzigen kan niet.',
      'Jullie kunnen de toegang altijd intrekken, in Qbicle en in Azure. Opgehaalde instellingen wissen we binnen 30 dagen.',
      BETA_SLOT,
    ],
  },
  voorbeeldBevindingen: [{ urgentie: 'crit', titel: 'Opslagaccount staat openbare toegang toe', actie: 'Zet "Anonieme toegang tot blobs toestaan" uit.' }],
};

export const CLOUDFLARE_KOPPELING: Koppeling = {
  id: 'cloudflare',
  naam: 'Cloudflare',
  categorie: 'cloud',
  kort: 'Al je domeinen en DNS-records in Cloudflare, wat er rechtstreeks naar een server gaat, en de SSL-instellingen.',
  beschikbaarheid: 'testmodus',
  pakket: 'mkb',
  wie: 'Iemand die kan inloggen op het Cloudflare-account',
  duur: 'ongeveer 3 minuten',
  methode: 'Token met alleen leesrechten',
  zien: [
    'Alle domeinen (zones) in Cloudflare, ook die nog niet in Qbicle staan',
    'Alle DNS-records, en welke rechtstreeks naar een server gaan in plaats van via Cloudflare (die IP-adressen gaan mee in de scan)',
    'SSL/TLS-modus, "Altijd HTTPS gebruiken" en de minimale TLS-versie',
  ],
  nietZien: ['Bezoekersgegevens en logboeken', 'Instellingen van het account, betalingen of andere gebruikers', 'Wijzigen kunnen we niets: het token mag alleen lezen'],
  rechten: CLOUDFLARE_RECHTEN,
  stappen: [
    'Log in op dash.cloudflare.com en ga via het poppetje rechtsboven naar "Mijn profiel" → API-tokens.',
    'Klik op "Token maken" en kies onderaan "Aangepast token maken". Noem het Qbicle.',
    'Voeg drie rechten toe, alle drie "Lezen": Zone → Zone, Zone → DNS en Zone → Zone-instellingen. Kies bij Zoneresources "Alle zones".',
    'Klik op "Doorgaan naar overzicht" en daarna "Token maken". Kopieer het token: Cloudflare laat het maar één keer zien.',
    'Plak het token hier en klik op "Controleren".',
  ],
  intrekkenBijDienst: 'Cloudflare → Mijn profiel → API-tokens → Qbicle → Verwijderen. Het token werkt dan direct niet meer.',
  verdieping: {
    kopieer: [],
    schermen: [
      { icoon: 'inloggen', app: 'dash.cloudflare.com', pad: ['Mijn profiel', 'API-tokens'], elementen: [{ tekst: 'API-tokens', soort: 'knop', klik: true }] },
      { icoon: 'toevoegen', app: 'Cloudflare', pad: ['API-tokens', 'Token maken'], elementen: [{ tekst: 'Aangepast token maken', soort: 'knop', klik: true }, { tekst: 'Naam: Qbicle', soort: 'veld' }] },
      {
        icoon: 'sleutel',
        app: 'Cloudflare',
        pad: ['Token maken', 'Machtigingen'],
        elementen: [{ tekst: 'Zone · Zone · Lezen', soort: 'veld', klik: true }, { tekst: 'Zone · DNS · Lezen', soort: 'veld', klik: true }, { tekst: 'Zone · Zone-instellingen · Lezen', soort: 'veld', klik: true }],
      },
      { icoon: 'kopieer', app: 'Cloudflare', pad: ['Token maken', 'Overzicht'], elementen: [{ tekst: 'Token maken', soort: 'knop', klik: true }, { tekst: 'Kopiëren', soort: 'knop', klik: true }] },
      { icoon: 'plakken', app: 'Qbicle', elementen: [{ tekst: 'Token plakken', soort: 'veld', klik: true }, { tekst: 'Controleren', soort: 'knop', klik: true }] },
    ],
    begrippen: [
      { term: 'API-token', uitleg: 'Een soort sleutel die precies één ding mag. Deze mag alleen lezen. Je kunt hem altijd verwijderen; dan werkt hij direct niet meer.' },
      { term: 'Zone', uitleg: 'Cloudflares woord voor een domein, zoals jullie-bedrijf.nl.' },
      { term: 'Via Cloudflare (proxied)', uitleg: 'Bij een oranje wolkje gaat het verkeer eerst langs Cloudflare. Bij een grijs wolkje gaat het rechtstreeks naar de server, en is het adres van die server voor iedereen zichtbaar.' },
      { term: 'Hoe Qbicle het token bewaart', uitleg: 'Versleuteld, met een sleutel die niet in de database staat. Medewerkers van Qbicle kunnen het niet inzien, en het komt nooit in een logboek. In Qbicle zie je alleen de laatste vier tekens.' },
    ],
    perStap: [
      { jeZiet: 'Je profielpagina met links een menu. Klik op API-tokens.', letOp: 'Gebruik niet de "Global API Key": die mag alles. Qbicle wil alleen een token.' },
      { jeZiet: 'Een lijst met kant-en-klare sjablonen, en onderaan "Aangepast token maken".', letOp: 'Kies geen sjabloon als "Zone DNS bewerken": dat mag wijzigen.' },
      { jeZiet: 'Bij Machtigingen drie keuzelijsten per regel. Klik op "+ Meer toevoegen" voor een nieuwe regel.', letOp: 'Kies bij alle drie "Lezen", nooit "Bewerken". IP-filter en einddatum mag je leeg laten.' },
      { jeZiet: 'Een overzicht met de drie rechten, en daarna het token zelf: een reeks van 40 tekens.', letOp: 'Kopieer hem meteen. Kwijt? Maak dan een nieuw token en verwijder het oude.' },
      { jeZiet: 'In Qbicle de uitkomst: hoeveel domeinen en records we zien.' },
    ],
    fouten: [
      { probleem: 'Qbicle zegt dat Cloudflare het token niet accepteert.', oplossing: 'Het token is niet helemaal gekopieerd, verlopen of verwijderd. Maak een nieuw token.' },
      { probleem: 'Bij een domein staat "niet gecontroleerd".', oplossing: 'Het token mist een van de drie leesrechten, of het domein valt niet onder Zoneresources. Bewerk het token in Cloudflare.' },
      { probleem: 'Qbicle meldt "meer rechten dan nodig".', oplossing: 'Het token mag ook wijzigen. Maak een nieuw token met alleen de drie leesrechten en verwijder het oude.' },
    ],
    intrekken: ['In Qbicle: klik op "Koppeling intrekken". Qbicle wist het token direct.', 'In Cloudflare: Mijn profiel → API-tokens → Qbicle → Verwijderen.'],
    mail: {
      onderwerp: 'Verzoek: Qbicle alleen-lezen toegang geven tot onze Cloudflare (3 minuten)',
      tekst: [
        'Hoi,',
        '',
        'We gebruiken Qbicle om te zien welke systemen van ons aan internet hangen en hoe veilig ze zijn. Voor Cloudflare heeft Qbicle een API-token nodig met drie leesrechten: Zone, DNS en Zone-instellingen.',
        '',
        'Het token mag niets wijzigen en Qbicle bewaart het versleuteld. Het stappenplan staat in deze link (7 dagen geldig):',
        '[link]',
        '',
        'Bedankt!',
      ].join('\n'),
    },
    gecontroleerd:
      'Gecontroleerd op 30 november 2026 tegen de documentatie van Cloudflare (API-tokens en machtigingen). Nog niet doorlopen in een echt Cloudflare-account; de Nederlandse menunamen kunnen afwijken van de Engelse (Create Token, Create Custom Token, Zone Settings).',
  },
  beta: {
    versie: 'cloudflare-beta-2026-11-30',
    punten: [
      'Qbicle leest alleen jullie domeinen, DNS-records en SSL-instellingen in Cloudflare.',
      'Het token mag alleen lezen. Qbicle bewaart het versleuteld, toont alleen de laatste vier tekens en wist het bij intrekken direct.',
      'Jullie kunnen de toegang altijd intrekken, in Qbicle en door het token in Cloudflare te verwijderen. Opgehaalde instellingen wissen we binnen 30 dagen.',
      BETA_SLOT,
    ],
  },
  voorbeeldBevindingen: [{ urgentie: 'warn', titel: 'SSL staat op "Flexibel"', actie: 'Kies "Volledig (strikt)".' }],
};

// ---------------------------------------------------------------------------------------
// Hetzner Cloud en DigitalOcean (uitbreiding 30-11-2026): zelfde patroon als Cloudflare.
// Een token met alleen leesrechten, één keer gebruikt bij "Controleren" en (nog) niet bewaard.
// ---------------------------------------------------------------------------------------

export const HETZNER_KOPPELING: Koppeling = {
  id: 'hetzner',
  naam: 'Hetzner Cloud',
  categorie: 'cloud',
  kort: 'Servers, IP-adressen en load balancers bij Hetzner, en welke poorten de firewall openzet.',
  beschikbaarheid: 'testmodus',
  pakket: 'mkb',
  wie: 'Iemand die in het Hetzner-project mag beheren',
  duur: 'ongeveer 3 minuten',
  methode: 'Token met alleen leesrechten',
  zien: [
    'Servers met hun IP-adressen (die gaan mee in de scan van buiten)',
    'Vaste en zwevende IP-adressen, ook als ze nergens meer aan hangen',
    'Load balancers en op welke poorten ze luisteren',
    'Firewallregels die beheer- of databasepoorten openzetten naar heel internet, en servers zonder firewall',
  ],
  nietZien: ['Wat er op de servers staat: bestanden, databases of logboeken', 'SSH-sleutels, back-ups en snapshots', 'Wijzigen kunnen we niets: het token mag alleen lezen'],
  rechten: HETZNER_RECHTEN,
  stappen: [
    'Log in op console.hetzner.com en open het project met jullie servers.',
    'Ga links naar Security (Beveiliging) en open het tabblad API Tokens.',
    'Klik op "Generate API Token", noem het Qbicle en kies bij Permissions "Read" (Lezen). Niet "Read & Write".',
    'Klik op "Generate API Token" en kopieer het token: Hetzner laat het maar één keer zien.',
    'Plak het token hier en klik op "Controleren". Meer projecten? Herhaal het per project.',
  ],
  intrekkenBijDienst: 'Hetzner Console → project → Security → API Tokens → Qbicle → Delete. Het token werkt dan direct niet meer.',
  verdieping: {
    kopieer: [],
    schermen: [
      { icoon: 'inloggen', app: 'console.hetzner.com', pad: ['Projecten'], elementen: [{ tekst: 'jullie project', soort: 'knop', klik: true }] },
      { icoon: 'menu', app: 'Hetzner Console', pad: ['Security', 'API Tokens'], elementen: [{ tekst: 'API Tokens', soort: 'knop', klik: true }] },
      { icoon: 'sleutel', app: 'Hetzner Console', pad: ['API Tokens', 'Generate API Token'], elementen: [{ tekst: 'Naam: Qbicle', soort: 'veld' }, { tekst: '◉ Read   ○ Read & Write', soort: 'veld', klik: true }] },
      { icoon: 'kopieer', app: 'Hetzner Console', pad: ['API Tokens'], elementen: [{ tekst: 'Generate API Token', soort: 'knop', klik: true }, { tekst: 'Kopiëren', soort: 'knop', klik: true }] },
      { icoon: 'plakken', app: 'Qbicle', elementen: [{ tekst: 'Token plakken', soort: 'veld', klik: true }, { tekst: 'Controleren', soort: 'knop', klik: true }] },
    ],
    begrippen: [
      { term: 'Project', uitleg: 'Een map in Hetzner Cloud waarin servers staan. Een token geldt voor één project.' },
      { term: 'Read (Lezen)', uitleg: 'Het token mag kijken, niet aankomen. Hetzner laat ons niet zien welke keuze je maakte, dus kies hem goed.' },
      { term: 'Hoe Qbicle het token gebruikt', uitleg: 'Eén keer bij "Controleren", daarna gooien we het weg. Bewaren gebeurt pas versleuteld, met een sleutel buiten de database. Het komt nooit in een logboek.' },
    ],
    perStap: [
      { jeZiet: 'Een lijst projecten.', letOp: 'Dedicated servers (Robot) en Hetzner DNS vallen hier niet onder. Die leg je vast bij "Andere partijen".' },
      { jeZiet: 'Links een menu met onder meer Servers, Firewalls en Security.' },
      { jeZiet: 'Een venster met een naamveld en twee keuzes bij Permissions.', letOp: 'Kies "Read". Met "Read & Write" kan het token alles wijzigen en verwijderen.' },
      { jeZiet: 'Het token zelf: een reeks van 64 tekens.', letOp: 'Kopieer hem meteen. Kwijt? Maak een nieuw token en verwijder het oude.' },
      { jeZiet: 'In Qbicle de uitkomst: hoeveel servers en adressen we zien.' },
    ],
    fouten: [
      { probleem: 'Qbicle zegt dat Hetzner het token niet accepteert.', oplossing: 'Het token is niet helemaal gekopieerd of al verwijderd. Maak een nieuw token.' },
      { probleem: 'Ik zie niet al mijn servers.', oplossing: 'Een token geldt voor één project. Maak per project een token en koppel ze een voor een.' },
      { probleem: 'Ik heb per ongeluk "Read & Write" gekozen.', oplossing: 'Verwijder dat token in Hetzner en maak een nieuw met "Read".' },
    ],
    intrekken: ['In Qbicle: klik op "Koppeling intrekken".', 'In Hetzner: project → Security → API Tokens → Qbicle → Delete.'],
    mail: {
      onderwerp: 'Verzoek: Qbicle alleen-lezen toegang geven tot ons Hetzner-project (3 minuten)',
      tekst: [
        'Hoi,',
        '',
        'We gebruiken Qbicle om te zien welke systemen van ons aan internet hangen en hoe veilig ze zijn. Voor Hetzner Cloud heeft Qbicle een API-token nodig met het recht "Read" (Lezen).',
        '',
        'Het token mag niets wijzigen en Qbicle leest geen inhoud van servers. Het stappenplan staat in deze link (7 dagen geldig):',
        '[link]',
        '',
        'Bedankt!',
      ].join('\n'),
    },
    gecontroleerd:
      'Gecontroleerd op 30 november 2026 tegen wat bekend is van de Hetzner Cloud API (tokens per project, Read of Read & Write). Nog niet doorlopen in een echt Hetzner-account; menunamen in de console kunnen afwijken.',
  },
  beta: {
    versie: 'hetzner-beta-2026-11-30',
    punten: [
      'Qbicle leest alleen servers, IP-adressen, load balancers en firewallregels in dit Hetzner-project.',
      'Het token mag alleen lezen. Qbicle gebruikt het één keer en bewaart het niet. Hetzner laat niet zien of een token ook mag schrijven: kies daarom zelf "Read".',
      'Jullie kunnen de toegang altijd intrekken, in Qbicle en door het token in Hetzner te verwijderen. Opgehaalde instellingen wissen we binnen 30 dagen.',
      BETA_SLOT,
    ],
  },
  voorbeeldBevindingen: [{ urgentie: 'crit', titel: 'PostgreSQL (poort 5432) open voor heel internet', actie: 'Beperk de bron in de Hetzner-firewall tot kantoor of VPN.' }],
};

export const DIGITALOCEAN_KOPPELING: Koppeling = {
  id: 'digitalocean',
  naam: 'DigitalOcean',
  categorie: 'cloud',
  kort: 'Droplets, IP-adressen, load balancers en DNS bij DigitalOcean, en welke poorten de firewall openzet.',
  beschikbaarheid: 'testmodus',
  pakket: 'mkb',
  wie: 'Iemand die in het DigitalOcean-team tokens mag maken',
  duur: 'ongeveer 3 minuten',
  methode: 'Token met alleen leesrechten',
  zien: [
    'Droplets (servers) met hun IP-adressen (die gaan mee in de scan van buiten)',
    'Vaste IP-adressen en load balancers',
    'Firewallregels die beheer- of databasepoorten openzetten naar heel internet, en droplets zonder firewall',
    'Domeinen en DNS-records bij DigitalOcean',
  ],
  nietZien: [
    'Databases: het recht database:read vragen we bewust niet, want dat geeft ook het wachtwoord',
    'Apps, Spaces (opslag), volumes en back-ups',
    'Wijzigen kunnen we niets: het token mag alleen lezen',
  ],
  rechten: DIGITALOCEAN_RECHTEN,
  stappen: [
    'Log in op cloud.digitalocean.com en kies links onderaan API.',
    'Klik bij Personal access tokens op "Generate New Token". Noem het Qbicle.',
    'Kies bij Scopes "Custom Scopes" en vink alleen "read" aan bij droplet, reserved_ip, load_balancer, firewall en domain.',
    'Klik op "Generate Token" en kopieer het token (het begint met dop_v1_). DigitalOcean laat het maar één keer zien.',
    'Plak het token hier en klik op "Controleren".',
  ],
  intrekkenBijDienst: 'DigitalOcean → API → Tokens → Qbicle → Delete. Het token werkt dan direct niet meer.',
  verdieping: {
    kopieer: [{ label: 'Leesrechten', waarde: DIGITALOCEAN_SCOPES.join(', '), uitleg: 'Vink bij deze vijf alleen "read" aan.' }],
    schermen: [
      { icoon: 'inloggen', app: 'cloud.digitalocean.com', pad: ['API'], elementen: [{ tekst: 'API', soort: 'knop', klik: true }] },
      { icoon: 'toevoegen', app: 'DigitalOcean', pad: ['API', 'Tokens'], elementen: [{ tekst: 'Generate New Token', soort: 'knop', klik: true }, { tekst: 'Naam: Qbicle', soort: 'veld' }] },
      {
        icoon: 'sleutel',
        app: 'DigitalOcean',
        pad: ['Generate New Token', 'Custom Scopes'],
        elementen: [{ tekst: 'droplet · read', soort: 'veld', klik: true }, { tekst: 'firewall · read', soort: 'veld', klik: true }, { tekst: 'domain · read  (+ reserved_ip, load_balancer)', soort: 'veld', klik: true }],
      },
      { icoon: 'kopieer', app: 'DigitalOcean', pad: ['API', 'Tokens'], elementen: [{ tekst: 'Generate Token', soort: 'knop', klik: true }, { tekst: 'dop_v1_…  Kopiëren', soort: 'blok', klik: true }] },
      { icoon: 'plakken', app: 'Qbicle', elementen: [{ tekst: 'Token plakken', soort: 'veld', klik: true }, { tekst: 'Controleren', soort: 'knop', klik: true }] },
    ],
    begrippen: [
      { term: 'Custom Scopes', uitleg: 'Je kiest zelf per onderdeel wat het token mag. Wij vragen alleen "read" bij vijf onderdelen.' },
      { term: 'Droplet', uitleg: 'DigitalOceans woord voor een server.' },
      { term: 'Hoe Qbicle het token gebruikt', uitleg: 'Eén keer bij "Controleren", daarna gooien we het weg. Bewaren gebeurt pas versleuteld, met een sleutel buiten de database. Het komt nooit in een logboek.' },
    ],
    perStap: [
      { jeZiet: 'Het dashboard van DigitalOcean. API staat links in het menu, vaak onderaan.', letOp: 'Werk je met meerdere teams? Kies rechtsboven eerst het goede team.' },
      { jeZiet: 'Een formulier met naam, vervaldatum en Scopes.', letOp: 'Een vervaldatum mag. Kies je 90 dagen, dan vraagt Qbicle op tijd om een nieuw token.' },
      { jeZiet: 'Een lange lijst onderdelen met vinkjes voor create, read, update en delete.', letOp: 'Alleen "read". DigitalOcean vinkt soms zelf een paar leesrechten erbij aan die nodig zijn; dat is goed. Vink database niet aan.' },
      { jeZiet: 'Het token zelf, beginnend met dop_v1_.', letOp: 'Kopieer hem meteen. Kwijt? Maak een nieuw token en verwijder het oude.' },
      { jeZiet: 'In Qbicle de uitkomst: hoeveel droplets, adressen en domeinen we zien.' },
    ],
    fouten: [
      { probleem: 'Qbicle zegt dat DigitalOcean het token niet accepteert.', oplossing: 'Het token is niet helemaal gekopieerd, verlopen of verwijderd. Maak een nieuw token.' },
      { probleem: 'Bij een onderdeel staat "niet gecontroleerd: het token mist het recht …".', oplossing: 'Maak een nieuw token en vink bij dat onderdeel ook "read" aan.' },
      { probleem: 'Ik heb "Full Access" gekozen.', oplossing: 'Verwijder dat token en maak een nieuw met Custom Scopes, alleen read.' },
    ],
    intrekken: ['In Qbicle: klik op "Koppeling intrekken".', 'In DigitalOcean: API → Tokens → Qbicle → Delete.'],
    mail: {
      onderwerp: 'Verzoek: Qbicle alleen-lezen toegang geven tot ons DigitalOcean-team (3 minuten)',
      tekst: [
        'Hoi,',
        '',
        'We gebruiken Qbicle om te zien welke systemen van ons aan internet hangen en hoe veilig ze zijn. Voor DigitalOcean heeft Qbicle een token nodig met Custom Scopes, alleen "read" bij droplet, reserved_ip, load_balancer, firewall en domain.',
        '',
        'Het token mag niets wijzigen, en databases en opslag vallen erbuiten. Het stappenplan staat in deze link (7 dagen geldig):',
        '[link]',
        '',
        'Bedankt!',
      ].join('\n'),
    },
    gecontroleerd:
      'Gecontroleerd op 30 november 2026 tegen wat bekend is van de DigitalOcean API (custom scopes voor tokens). Nog niet doorlopen in een echt DigitalOcean-account; menunamen kunnen afwijken.',
  },
  beta: {
    versie: 'digitalocean-beta-2026-11-30',
    punten: [
      'Qbicle leest alleen droplets, IP-adressen, load balancers, firewallregels en DNS bij DigitalOcean.',
      'Het token mag alleen lezen; databases, apps en opslag vallen erbuiten. Qbicle gebruikt het één keer en bewaart het niet.',
      'Jullie kunnen de toegang altijd intrekken, in Qbicle en door het token in DigitalOcean te verwijderen. Opgehaalde instellingen wissen we binnen 30 dagen.',
      BETA_SLOT,
    ],
  },
  voorbeeldBevindingen: [{ urgentie: 'crit', titel: 'Extern bureaublad (poort 3389) open voor heel internet', actie: 'Beperk de bron in de DigitalOcean-firewall tot kantoor of VPN.' }],
};
