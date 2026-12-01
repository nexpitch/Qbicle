/**
 * Welke poorten we bekijken en wat een open poort betekent, in gewone taal.
 * Twee profielen: 'basis' (de poorten waar het bij MKB meestal misgaat) en
 * 'uitgebreid' (basis plus veelgebruikte beheer- en appoorten). Geen volledige
 * 65.535-poortenscan: die belast oude apparaten en levert voor MKB weinig op.
 */
export type Urgentie = 'crit' | 'warn' | 'info';

export interface PoortInfo {
  poort: number;
  dienst: string;
  urgentie: Urgentie;
  /** Wat het betekent als deze poort van buitenaf open staat. */
  betekenis: string;
  /** Wat de klant kan doen. */
  actie: string;
}

const P = (poort: number, dienst: string, urgentie: Urgentie, betekenis: string, actie: string): PoortInfo => ({ poort, dienst, urgentie, betekenis, actie });

const DICHT_OF_VPN = 'Zet deze poort dicht in de router of firewall. Moet het van buiten bereikbaar zijn, gebruik dan een VPN.';

export const POORTEN: PoortInfo[] = [
  P(21, 'FTP', 'warn', 'Bestandsoverdracht zonder versleuteling: wachtwoorden gaan leesbaar over het internet.', 'Gebruik SFTP of zet FTP uit.'),
  P(22, 'SSH', 'info', 'Beheertoegang op afstand. Veilig met sleutels, riskant met alleen een wachtwoord.', 'Sta alleen inloggen met sleutels toe, of beperk SSH tot vaste adressen.'),
  P(23, 'Telnet', 'crit', 'Oud beheerprotocol zonder versleuteling, vaak op routers, camera\'s en printers.', DICHT_OF_VPN),
  P(25, 'SMTP (mail)', 'info', 'Een mailserver. Normaal als je eigen mail ontvangt op dit adres.', 'Is dit geen mailserver van jullie, laat dan uitzoeken waarom poort 25 open staat.'),
  P(80, 'Web (http)', 'info', 'Een webserver zonder versleuteling.', 'Stuur bezoekers door naar https.'),
  P(110, 'POP3', 'warn', 'Mail ophalen zonder versleuteling.', 'Gebruik POP3S (995) of IMAPS (993) en zet 110 uit.'),
  P(135, 'Windows RPC', 'crit', 'Windows-beheerdienst die nooit open op internet hoort.', DICHT_OF_VPN),
  P(139, 'NetBIOS', 'crit', 'Windows-bestandsdeling (oud). Nooit open op internet.', DICHT_OF_VPN),
  P(143, 'IMAP', 'warn', 'Mail lezen zonder versleuteling.', 'Gebruik IMAPS (993) en zet 143 uit.'),
  P(161, 'SNMP', 'warn', 'Beheerprotocol van netwerkapparatuur.', 'Zet SNMP van buitenaf dicht.'),
  P(443, 'Web (https)', 'info', 'Een webserver met versleuteling. Normaal voor een website of webapp.', 'Geen actie, tenzij je hier geen website verwacht.'),
  P(445, 'Windows-bestandsdeling (SMB)', 'crit', 'De poort waarlangs ransomware als WannaCry zich verspreidde. Nooit open op internet.', DICHT_OF_VPN),
  P(554, 'Camera (RTSP)', 'warn', 'Videostream van een camera of recorder is van buiten bereikbaar.', 'Bekijk camera\'s via de app van de leverancier of een VPN en zet de poort dicht.'),
  P(1433, 'Microsoft SQL Server', 'crit', 'Een database die direct op internet bereikbaar is.', DICHT_OF_VPN),
  P(1723, 'PPTP-VPN', 'warn', 'Verouderde VPN met bekende zwakke versleuteling.', 'Stap over op WireGuard, IPsec of een moderne SSL-VPN.'),
  P(3306, 'MySQL/MariaDB', 'crit', 'Een database die direct op internet bereikbaar is.', DICHT_OF_VPN),
  P(3389, 'Extern bureaublad (RDP)', 'crit', 'Inloggen op een Windows-computer van buitenaf. De meest gebruikte ingang voor ransomware bij MKB.', DICHT_OF_VPN),
  P(5432, 'PostgreSQL', 'crit', 'Een database die direct op internet bereikbaar is.', DICHT_OF_VPN),
  P(5900, 'VNC (scherm op afstand)', 'crit', 'Schermbediening op afstand, vaak met zwakke of geen wachtwoorden.', DICHT_OF_VPN),
  P(6379, 'Redis', 'crit', 'Een database/cache die vaak zonder wachtwoord draait.', DICHT_OF_VPN),
  P(8080, 'Web (alternatief)', 'warn', 'Vaak een beheerpagina of testomgeving.', 'Controleer wat hier draait en of het van buiten bereikbaar moet zijn.'),
  P(8443, 'Web-beheer (https)', 'warn', 'Vaak het beheerscherm van een firewall, NAS of router.', 'Maak beheerschermen alleen bereikbaar via VPN of vaste adressen.'),
  P(9200, 'Elasticsearch', 'crit', 'Een zoekdatabase die vaak zonder wachtwoord draait.', DICHT_OF_VPN),
  P(27017, 'MongoDB', 'crit', 'Een database die direct op internet bereikbaar is.', DICHT_OF_VPN),
];

const UITGEBREID_EXTRA: PoortInfo[] = [
  P(53, 'DNS', 'warn', 'Een DNS-server. Als open resolver kan hij misbruikt worden voor aanvallen.', 'Laat controleren of dit een bedoelde DNS-server is.'),
  P(500, 'IPsec-VPN (IKE)', 'info', 'Een VPN-ingang.', 'Houd de VPN-software up-to-date.'),
  P(993, 'IMAPS', 'info', 'Versleuteld mail lezen.', 'Geen actie als dit jullie mailserver is.'),
  P(995, 'POP3S', 'info', 'Versleuteld mail ophalen.', 'Geen actie als dit jullie mailserver is.'),
  P(1194, 'OpenVPN', 'info', 'Een VPN-ingang.', 'Houd de VPN-software up-to-date.'),
  P(2049, 'NFS', 'crit', 'Bestandsdeling van Linux/NAS. Nooit open op internet.', DICHT_OF_VPN),
  P(5000, 'NAS-beheer (Synology)', 'warn', 'Het beheerscherm van een NAS.', 'Maak het alleen bereikbaar via VPN of QuickConnect met MFA.'),
  P(5001, 'NAS-beheer (https)', 'warn', 'Het beheerscherm van een NAS.', 'Maak het alleen bereikbaar via VPN of QuickConnect met MFA.'),
  P(8000, 'Web (alternatief)', 'warn', 'Vaak een camera-, recorder- of testomgeving.', 'Controleer wat hier draait.'),
  P(8291, 'MikroTik Winbox', 'crit', 'Het beheer van een MikroTik-router is van buiten bereikbaar.', DICHT_OF_VPN),
  P(10443, 'Firewall-VPN (SSL)', 'info', 'Een SSL-VPN-ingang, vaak FortiGate.', 'Houd de firmware up-to-date: deze VPN\'s staan vaak in de KEV-lijst.'),
  P(37777, 'Camera-recorder (Dahua)', 'warn', 'Een camerarecorder is van buiten bereikbaar.', 'Zet de poort dicht en gebruik de app of een VPN.'),
];

export const PROFIELEN = { basis: POORTEN, uitgebreid: [...POORTEN, ...UITGEBREID_EXTRA].sort((a, b) => a.poort - b.poort) } as const;
export type Profiel = keyof typeof PROFIELEN;

export function poortInfo(poort: number): PoortInfo | undefined {
  return PROFIELEN.uitgebreid.find((p) => p.poort === poort);
}
