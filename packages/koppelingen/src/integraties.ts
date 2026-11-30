/**
 * Integraties: Qbicle stuurt iets naar een systeem van de klant (meldingen, tickets,
 * bewijs voor compliance). Dit is het omgekeerde van een koppeling in catalogus.ts,
 * waarmee Qbicle alleen-lezen instellingen ophaalt.
 *
 * Eén lijst voor de pagina "Meldingen en tickets", de docs en de stappen voor een leek.
 * Regels voor elke integratie:
 * - liefst OAuth (de klant klikt "Toestaan" bij de dienst zelf) boven een sleutel die de klant plakt;
 * - als het toch een sleutel of webhookadres is: minimale rechten, versleuteld bewaard,
 *   nooit in logs of in de interface (alleen de laatste tekens);
 * - altijd een testknop, een duidelijke status, intrekken met één klik en logboekregels;
 * - we sturen alleen titel, ernst, korte regels en een link. Geen technische details,
 *   geen gegevens van medewerkers.
 */

export type IntegratieGroep = 'melden' | 'tickets' | 'automatisering' | 'toegang' | 'compliance' | 'siem';

/** nu = in deze versie bruikbaar; na_1_0 = eerste ronde daarna; corporate = voor grotere klanten. */
export type IntegratieFase = 'nu' | 'na_1_0' | 'corporate';

export type Verbindwijze = 'webhookadres' | 'emailadres' | 'oauth' | 'api_sleutel' | 'sso';

export interface Integratie {
  id: string;
  naam: string;
  groep: IntegratieGroep;
  fase: IntegratieFase;
  /** Eén zin: wat levert het de klant op. */
  wat: string;
  verbindwijze: Verbindwijze;
  /** Wat de klant in Qbicle invult. */
  velden: string[];
  /** Welke rechten de klant geeft, zo klein mogelijk. */
  rechten: string;
  /** Wat de klant zelf moet aanmaken, in stappen voor een leek. */
  stappen: string[];
  /** Hoe je het bij de dienst zelf weer uitzet (naast "Ontkoppelen" in Qbicle). */
  intrekken: string;
  /** Moet Qbicle eerst zelf iets regelen (app-registratie, partnerprogramma)? */
  nodigBijQbicle?: string;
}

export const INTEGRATIE_GROEPEN: { id: IntegratieGroep; naam: string; uitleg: string }[] = [
  { id: 'melden', naam: 'Meldingen', uitleg: 'Qbicle laat het weten zodra er iets nieuws is dat direct aandacht vraagt.' },
  { id: 'tickets', naam: 'Tickets', uitleg: 'Elke nieuwe urgente bevinding wordt een ticket in het systeem van jou of je IT-partner.' },
  { id: 'automatisering', naam: 'Automatisering', uitleg: 'Voor wie zelf iets wil bouwen: alles wat Qbicle meldt, ook als gegevens.' },
  { id: 'toegang', naam: 'Inloggen', uitleg: 'Medewerkers loggen in met het account van je organisatie.' },
  { id: 'compliance', naam: 'Compliance', uitleg: 'Bewijs uit Qbicle automatisch in je compliance-tool.' },
  { id: 'siem', naam: 'Beveiligingscentrum (SIEM)', uitleg: 'Bevindingen naar het systeem van je securityteam of SOC.' },
];

export const INTEGRATIES: Integratie[] = [
  // Meldingen: in 1.0 -----------------------------------------------------------------
  {
    id: 'teams',
    naam: 'Microsoft Teams',
    groep: 'melden',
    fase: 'nu',
    wat: 'Een bericht in een Teams-kanaal bij iets nieuws dat direct aandacht vraagt.',
    verbindwijze: 'webhookadres',
    velden: ['Webhook-adres van het kanaal'],
    rechten: 'Alleen berichten plaatsen in dat ene kanaal. Qbicle kan niets lezen.',
    stappen: [
      'Open Teams en ga naar het kanaal waar de meldingen moeten komen, bijvoorbeeld "IT".',
      'Klik naast de kanaalnaam op de drie puntjes (…) en kies "Workflows".',
      'Zoek de workflow "Berichten in een kanaal plaatsen wanneer een webhookaanvraag wordt ontvangen" (Engels: "Post to a channel when a webhook request is received") en klik erop.',
      'Geef de workflow een naam, bijvoorbeeld "Qbicle", en klik op Volgende en daarna op "Workflow toevoegen".',
      'Teams laat een adres zien dat begint met https://. Klik op het kopieericoon.',
      'Plak het adres hier en klik op "Koppelen en testen". In het kanaal verschijnt meteen een testbericht.',
    ],
    intrekken: 'In Teams: drie puntjes bij het kanaal, Workflows, de workflow "Qbicle" verwijderen.',
  },
  {
    id: 'slack',
    naam: 'Slack',
    groep: 'melden',
    fase: 'nu',
    wat: 'Een bericht in een Slack-kanaal bij iets nieuws dat direct aandacht vraagt.',
    verbindwijze: 'webhookadres',
    velden: ['Webhook-adres van het kanaal'],
    rechten: 'Alleen berichten plaatsen in dat ene kanaal (incoming-webhook). Qbicle kan niets lezen.',
    stappen: [
      'Ga in je browser naar api.slack.com/apps en log in met je Slack-account.',
      'Klik op "Create New App", kies "From scratch", noem de app "Qbicle" en kies je werkruimte.',
      'Klik links op "Incoming Webhooks" en zet de schakelaar op On.',
      'Klik onderaan op "Add New Webhook", kies het kanaal en klik op "Allow".',
      'Kopieer het adres dat begint met https://hooks.slack.com/services/.',
      'Plak het hier en klik op "Koppelen en testen". In Slack verschijnt meteen een testbericht.',
    ],
    intrekken: 'Op api.slack.com/apps: app "Qbicle", Incoming Webhooks, de webhook verwijderen (of de hele app).',
  },
  {
    id: 'email-partner',
    naam: 'E-mail naar je IT-partner',
    groep: 'melden',
    fase: 'nu',
    wat: 'Je IT-partner of een gedeeld adres (bijv. it@) krijgt dezelfde melding als jij.',
    verbindwijze: 'emailadres',
    velden: ['E-mailadres'],
    rechten: 'Geen. De ontvanger bevestigt eerst zelf met één klik dat die de meldingen wil krijgen.',
    stappen: [
      'Vul het e-mailadres in van je IT-partner of van een gedeelde mailbox, bijvoorbeeld support@jouwitpartner.nl.',
      'De ontvanger krijgt een mail met een knop "Ja, stuur mij de meldingen". Pas na die klik sturen we iets.',
      'Komt de mail niet aan? Laat de ontvanger in de map Ongewenst kijken.',
    ],
    intrekken: 'Hier op "Ontkoppelen" klikken. De ontvanger kan zich ook zelf afmelden via de link onder elke mail.',
  },
  {
    id: 'webhook',
    naam: 'Webhook (Zapier, Make, Power Automate of eigen systeem)',
    groep: 'automatisering',
    fase: 'nu',
    wat: 'Elke melding als gegevens naar een adres naar keuze, ondertekend zodat je weet dat het van Qbicle komt.',
    verbindwijze: 'webhookadres',
    velden: ['Webhook-adres (https)'],
    rechten: 'Geen toegang tot jouw systemen: Qbicle stuurt alleen. Jij bepaalt wat er daarna gebeurt.',
    stappen: [
      'Zapier: maak een Zap met als trigger "Webhooks by Zapier" en kies "Catch Hook". Kopieer het adres.',
      'Make: maak een scenario dat begint met "Webhooks" en kies "Custom webhook". Kopieer het adres.',
      'Power Automate: maak een flow die begint met "Wanneer een HTTP-aanvraag wordt ontvangen". Sla op en kopieer het adres.',
      'Plak het adres hier en klik op "Koppelen en testen". Je krijgt meteen een testbericht.',
      'Je ziet eenmalig een ondertekensleutel. Bewaar die als je wilt controleren dat berichten echt van Qbicle komen (kop Qbicle-Handtekening).',
    ],
    intrekken: 'Hier op "Ontkoppelen" klikken, en de Zap, het scenario of de flow uitzetten.',
  },

  // Tickets: na 1.0 -------------------------------------------------------------------
  {
    id: 'jira',
    naam: 'Jira',
    groep: 'tickets',
    fase: 'na_1_0',
    wat: 'Elke nieuwe urgente bevinding wordt een issue; als Qbicle ziet dat het is opgelost, sluit het issue.',
    verbindwijze: 'oauth',
    velden: ['Klik op "Verbinden met Atlassian"', 'Kies het project'],
    rechten: 'OAuth 2.0 (3LO) met write:jira-work en read:jira-work, beperkt tot de site die je kiest.',
    stappen: [
      'Klik op "Verbinden met Atlassian" en log in.',
      'Kies je Jira-site en klik op "Accepteren".',
      'Kies in Qbicle het project en het issuetype (bijv. Taak).',
      'Klik op "Test": we maken één testissue dat je mag verwijderen.',
    ],
    intrekken: 'Atlassian-account, Beveiliging, "Verbonden apps", Qbicle verwijderen.',
    nodigBijQbicle: 'OAuth-app in de Atlassian Developer Console op naam van de BV.',
  },
  {
    id: 'linear',
    naam: 'Linear',
    groep: 'tickets',
    fase: 'na_1_0',
    wat: 'Elke nieuwe urgente bevinding wordt een issue in het team dat je kiest.',
    verbindwijze: 'oauth',
    velden: ['Klik op "Verbinden met Linear"', 'Kies het team'],
    rechten: 'OAuth met scope issues:create (geen leesrechten op andere issues).',
    stappen: ['Klik op "Verbinden met Linear" en kies je werkruimte.', 'Klik op "Authorize".', 'Kies in Qbicle het team.', 'Klik op "Test".'],
    intrekken: 'Linear, Settings, Applications (of Security), Qbicle intrekken.',
    nodigBijQbicle: 'OAuth-app in Linear op naam van de BV.',
  },
  {
    id: 'github-issues',
    naam: 'GitHub Issues',
    groep: 'tickets',
    fase: 'na_1_0',
    wat: 'Een issue in de repository die je kiest, handig voor een webbouwer die in GitHub werkt.',
    verbindwijze: 'oauth',
    velden: ['Klik op "Installeer de Qbicle-app"', 'Kies één repository'],
    rechten: 'GitHub App met alleen Issues: read and write, op de repository die je kiest.',
    stappen: [
      'Klik op "Installeer de Qbicle-app".',
      'Kies "Only select repositories" en vink de juiste repository aan.',
      'Klik op "Install". Je komt vanzelf terug in Qbicle.',
      'Klik op "Test".',
    ],
    intrekken: 'GitHub, Settings, Applications (of bij de organisatie: Installed GitHub Apps), Qbicle, Uninstall.',
    nodigBijQbicle: 'GitHub App van Qbicle met alleen het recht Issues.',
  },
  {
    id: 'azure-devops',
    naam: 'Azure DevOps',
    groep: 'tickets',
    fase: 'na_1_0',
    wat: 'Een work item in het project dat je kiest.',
    verbindwijze: 'oauth',
    velden: ['Klik op "Verbinden met Microsoft"', 'Organisatie en project'],
    rechten: 'Microsoft Entra-app met alleen Work Items (Read & write). Persoonlijk toegangstoken (PAT) alleen als uitweg, met dezelfde scope en hooguit 90 dagen geldig.',
    stappen: ['Klik op "Verbinden met Microsoft" en log in.', 'Kies de organisatie en het project.', 'Klik op "Test".'],
    intrekken: 'In Microsoft Entra bij Bedrijfstoepassingen Qbicle verwijderen, of in Azure DevOps het token intrekken.',
    nodigBijQbicle: 'Entra-app op de BV (dezelfde als voor aanmelden met Microsoft, met een extra scope).',
  },
  {
    id: 'gitlab',
    naam: 'GitLab',
    groep: 'tickets',
    fase: 'na_1_0',
    wat: 'Een issue in het project dat je kiest.',
    verbindwijze: 'oauth',
    velden: ['Klik op "Verbinden met GitLab"', 'Kies het project'],
    rechten: 'OAuth met scope api op één project. Bij een eigen GitLab-server: project-toegangstoken met rol Reporter en scope api.',
    stappen: ['Klik op "Verbinden met GitLab".', 'Klik op "Authorize".', 'Kies het project en klik op "Test".'],
    intrekken: 'GitLab, Voorkeuren, Applicaties, Qbicle intrekken.',
    nodigBijQbicle: 'OAuth-applicatie op gitlab.com.',
  },
  {
    id: 'servicenow',
    naam: 'ServiceNow',
    groep: 'tickets',
    fase: 'corporate',
    wat: 'Een incident of taak in ServiceNow, met jullie eigen categorieën.',
    verbindwijze: 'oauth',
    velden: ['Adres van je ServiceNow-omgeving', 'Client-ID en geheim van de OAuth-app'],
    rechten: 'Een eigen servicegebruiker met alleen de rol om incidenten aan te maken (bijv. itil), via OAuth.',
    stappen: [
      'Je ServiceNow-beheerder maakt een OAuth-applicatie aan (System OAuth, Application Registry).',
      'De beheerder geeft de servicegebruiker alleen het recht om incidenten aan te maken.',
      'Vul het adres, de client-ID en het geheim in en klik op "Test".',
    ],
    intrekken: 'ServiceNow, Application Registry, de Qbicle-app uitzetten.',
  },

  // Automatisering: na 1.0 ------------------------------------------------------------
  {
    id: 'api',
    naam: 'Qbicle API',
    groep: 'automatisering',
    fase: 'na_1_0',
    wat: 'Je assets, bevindingen en scores opvragen vanuit je eigen systemen of RMM.',
    verbindwijze: 'api_sleutel',
    velden: ['Sleutel aanmaken in Qbicle'],
    rechten: 'Sleutel per organisatie, standaard alleen lezen, met vervaldatum. Je ziet hem één keer.',
    stappen: ['Klik op "Sleutel aanmaken", kies alleen lezen en een vervaldatum.', 'Kopieer de sleutel direct: we tonen hem maar één keer.', 'Gebruik hem in de kop Authorization: Bearer.'],
    intrekken: 'Hier bij de sleutel op "Intrekken" klikken. Werkt meteen.',
  },

  // Corporate --------------------------------------------------------------------------
  {
    id: 'okta',
    naam: 'Okta en andere single sign-on (SAML of OIDC)',
    groep: 'toegang',
    fase: 'corporate',
    wat: 'Medewerkers loggen in via Okta, Entra ID of Google; wie uit dienst gaat, verliest meteen toegang.',
    verbindwijze: 'sso',
    velden: ['Okta-domein', 'Client-ID', 'Optioneel: autorisatieserver'],
    rechten: 'Alleen inloggen (openid, profile, email). Qbicle leest geen groepen of andere gebruikers.',
    stappen: [
      'Je Okta-beheerder maakt een OIDC-webapplicatie aan en plakt het terugkeeradres dat Qbicle toont.',
      'Vul het Okta-domein en de client-ID in Qbicle in.',
      'Test met één account voordat je inloggen met wachtwoord uitzet.',
    ],
    intrekken: 'In Okta de applicatie deactiveren. Eigenaren kunnen altijd nog inloggen met een herstelcode.',
  },
  {
    id: 'sentinel',
    naam: 'Microsoft Sentinel en andere SIEM',
    groep: 'siem',
    fase: 'corporate',
    wat: 'Bevindingen en wijzigingen als gebeurtenissen in het SIEM van je securityteam of SOC.',
    verbindwijze: 'api_sleutel',
    velden: ['Adres van de data collection endpoint', 'Gegevens van een Entra-app met alleen schrijfrechten op die ene regel'],
    rechten: 'Alleen gegevens aanleveren (Monitoring Metrics Publisher op één data collection rule).',
    stappen: ['Je securityteam maakt een data collection rule aan en geeft Qbicle alleen het recht om te schrijven.', 'Vul de gegevens in en klik op "Test".'],
    intrekken: 'De roltoewijzing op de data collection rule verwijderen.',
  },
  {
    id: 'vanta',
    naam: 'Vanta',
    groep: 'compliance',
    fase: 'corporate',
    wat: 'Bewijs van kwetsbaarhedenbeheer (scans, opgeloste punten) automatisch in Vanta.',
    verbindwijze: 'oauth',
    velden: ['Klik op "Verbinden met Vanta"'],
    rechten: 'Alleen bewijs aanleveren via de officiële partnerkoppeling.',
    stappen: ['Klik op "Verbinden met Vanta".', 'Klik op "Toestaan".'],
    intrekken: 'In Vanta bij Integrations Qbicle ontkoppelen.',
    nodigBijQbicle: 'Partnerschap en app in het Vanta-partnerprogramma.',
  },
  {
    id: 'drata',
    naam: 'Drata',
    groep: 'compliance',
    fase: 'corporate',
    wat: 'Bewijs van kwetsbaarhedenbeheer automatisch in Drata.',
    verbindwijze: 'oauth',
    velden: ['Klik op "Verbinden met Drata"'],
    rechten: 'Alleen bewijs aanleveren via de officiële partnerkoppeling.',
    stappen: ['Klik op "Verbinden met Drata".', 'Klik op "Toestaan".'],
    intrekken: 'In Drata bij Connections Qbicle ontkoppelen.',
    nodigBijQbicle: 'Partnerschap en app bij Drata.',
  },
];

export function vindIntegratie(id: string): Integratie | undefined {
  return INTEGRATIES.find((i) => i.id === id);
}
