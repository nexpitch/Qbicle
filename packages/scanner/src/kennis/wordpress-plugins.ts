/**
 * Kennisbasis: bekende WordPress-plug-ins per categorie, en wat de Qbicle-plug-in er alleen-lezen uit
 * kan halen. Herkenning gaat op de map-naam (slug) uit de lijst plug-ins die de Qbicle-plug-in al doorgeeft.
 *
 * - `leest`: wat de Qbicle-plug-in van deze plug-in leest (instelling, aantal of datum; nooit inhoud).
 *   Leeg = we herkennen hem alleen (aanwezig, aan/uit).
 * - `risico`: waarom deze plug-in zelf een risico is als hij aan staat (alleen bij categorie 'risico').
 *
 * Bronnen: plug-inpagina's op WordPress.org en documentatie van de makers (november 2026). Lijst bijwerken
 * als een plug-in vaak opduikt bij klanten en hier nog ontbreekt.
 */
export type WpPluginCategorie =
  | 'beveiliging'
  | 'back-up'
  | 'tweestap'
  | 'cookies'
  | 'formulieren'
  | 'mail'
  | 'beheer'
  | 'risico';

export interface WpBekendePlugin {
  slug: string;
  naam: string;
  categorie: WpPluginCategorie;
  leest?: string;
  risico?: string;
}

export const WP_BEKENDE_PLUGINS: WpBekendePlugin[] = [
  // Beveiliging / firewall
  { slug: 'wordfence', naam: 'Wordfence Security', categorie: 'beveiliging', leest: 'tweestapsverificatie van beheerders (aantal)' },
  { slug: 'better-wp-security', naam: 'Solid Security', categorie: 'beveiliging', leest: 'tweestapsverificatie van beheerders (aantal)' },
  { slug: 'ithemes-security-pro', naam: 'Solid Security Pro', categorie: 'beveiliging', leest: 'tweestapsverificatie van beheerders (aantal)' },
  { slug: 'sucuri-scanner', naam: 'Sucuri Security', categorie: 'beveiliging' },
  { slug: 'all-in-one-wp-security-and-firewall', naam: 'All-In-One Security (AIOS)', categorie: 'beveiliging' },
  { slug: 'wp-cerber', naam: 'WP Cerber Security', categorie: 'beveiliging' },
  { slug: 'ninjafirewall', naam: 'NinjaFirewall', categorie: 'beveiliging' },
  { slug: 'malcare-security', naam: 'MalCare Security', categorie: 'beveiliging' },
  { slug: 'defender-security', naam: 'Defender Security', categorie: 'beveiliging' },
  { slug: 'jetpack-protect', naam: 'Jetpack Protect', categorie: 'beveiliging' },
  { slug: 'security-ninja', naam: 'Security Ninja', categorie: 'beveiliging' },
  { slug: 'really-simple-ssl', naam: 'Really Simple Security', categorie: 'beveiliging' },
  { slug: 'limit-login-attempts-reloaded', naam: 'Limit Login Attempts Reloaded', categorie: 'beveiliging' },
  { slug: 'wps-hide-login', naam: 'WPS Hide Login', categorie: 'beveiliging' },

  // Back-ups
  { slug: 'updraftplus', naam: 'UpdraftPlus', categorie: 'back-up', leest: 'datum laatste back-up, gelukt, of opslag buiten de server is ingesteld' },
  { slug: 'backwpup', naam: 'BackWPup', categorie: 'back-up', leest: 'laatste start van een back-uptaak, of opslag buiten de server is ingesteld' },
  { slug: 'duplicator', naam: 'Duplicator', categorie: 'back-up', leest: 'datum laatste afgeronde pakket (deze plug-in bewaart alleen op de server)' },
  { slug: 'duplicator-pro', naam: 'Duplicator Pro', categorie: 'back-up', leest: 'datum laatste afgeronde pakket' },
  { slug: 'all-in-one-wp-migration', naam: 'All-in-One WP Migration', categorie: 'back-up', leest: 'datum laatste back-upbestand op de server, of een clouduitbreiding actief is' },
  { slug: 'wpvivid-backuprestore', naam: 'WPvivid Backup', categorie: 'back-up' },
  { slug: 'backup-backup', naam: 'Backup Migration', categorie: 'back-up' },
  { slug: 'blogvault-real-time-backup', naam: 'BlogVault', categorie: 'back-up' },
  { slug: 'vaultpress', naam: 'VaultPress', categorie: 'back-up' },
  { slug: 'jetpack', naam: 'Jetpack', categorie: 'back-up' },
  { slug: 'jetpack-backup', naam: 'Jetpack VaultPress Backup', categorie: 'back-up' },
  { slug: 'wp-time-capsule', naam: 'WP Time Capsule', categorie: 'back-up' },
  { slug: 'backupbuddy', naam: 'Solid Backups (BackupBuddy)', categorie: 'back-up' },

  // Tweestapsverificatie
  { slug: 'two-factor', naam: 'Two Factor', categorie: 'tweestap', leest: 'beheerders met tweestapsverificatie (aantal)' },
  { slug: 'wp-2fa', naam: 'WP 2FA', categorie: 'tweestap', leest: 'beheerders met tweestapsverificatie (aantal)' },
  { slug: 'google-authenticator', naam: 'Google Authenticator', categorie: 'tweestap', leest: 'beheerders met tweestapsverificatie (aantal)' },
  { slug: 'two-factor-authentication', naam: 'Two Factor Authentication', categorie: 'tweestap', leest: 'beheerders met tweestapsverificatie (aantal)' },
  { slug: 'wordfence-login-security', naam: 'Wordfence Login Security', categorie: 'tweestap', leest: 'beheerders met tweestapsverificatie (aantal)' },
  { slug: 'miniorange-2-factor-authentication', naam: 'miniOrange 2FA', categorie: 'tweestap' },

  // Cookies en toestemming
  { slug: 'complianz-gdpr', naam: 'Complianz', categorie: 'cookies' },
  { slug: 'complianz-gdpr-premium', naam: 'Complianz Premium', categorie: 'cookies' },
  { slug: 'cookie-law-info', naam: 'CookieYes', categorie: 'cookies' },
  { slug: 'cookiebot', naam: 'Cookiebot', categorie: 'cookies' },
  { slug: 'borlabs-cookie', naam: 'Borlabs Cookie', categorie: 'cookies' },
  { slug: 'real-cookie-banner', naam: 'Real Cookie Banner', categorie: 'cookies' },
  { slug: 'gdpr-cookie-compliance', naam: 'GDPR Cookie Compliance', categorie: 'cookies' },
  { slug: 'cookie-notice', naam: 'Cookie Notice & Compliance', categorie: 'cookies' },
  { slug: 'iubenda-cookie-law-solution', naam: 'iubenda', categorie: 'cookies' },
  { slug: 'uk-cookie-consent', naam: 'Termly', categorie: 'cookies' },
  { slug: 'cookie-script-com', naam: 'Cookie-Script', categorie: 'cookies' },
  { slug: 'cookieadmin', naam: 'CookieAdmin', categorie: 'cookies' },

  // Formulieren (bewaartermijnen: zie de telling persoonsgegevens per jaar)
  { slug: 'contact-form-7', naam: 'Contact Form 7', categorie: 'formulieren' },
  { slug: 'flamingo', naam: 'Flamingo', categorie: 'formulieren' },
  { slug: 'wpforms-lite', naam: 'WPForms Lite', categorie: 'formulieren' },
  { slug: 'wpforms', naam: 'WPForms', categorie: 'formulieren' },
  { slug: 'gravityforms', naam: 'Gravity Forms', categorie: 'formulieren' },
  { slug: 'fluentform', naam: 'Fluent Forms', categorie: 'formulieren' },
  { slug: 'ninja-forms', naam: 'Ninja Forms', categorie: 'formulieren' },
  { slug: 'formidable', naam: 'Formidable Forms', categorie: 'formulieren' },
  { slug: 'forminator', naam: 'Forminator', categorie: 'formulieren' },

  // Mail (maillogs bewaren kopieën van verzonden mail)
  { slug: 'wp-mail-smtp', naam: 'WP Mail SMTP', categorie: 'mail' },
  { slug: 'post-smtp', naam: 'Post SMTP', categorie: 'mail' },
  { slug: 'fluent-smtp', naam: 'FluentSMTP', categorie: 'mail' },
  { slug: 'wp-mail-logging', naam: 'WP Mail Logging', categorie: 'mail' },

  // Beheer op afstand (updates door webbouwer)
  { slug: 'mainwp-child', naam: 'MainWP Child', categorie: 'beheer' },
  { slug: 'worker', naam: 'ManageWP Worker', categorie: 'beheer' },
  { slug: 'wp-umbrella', naam: 'WP Umbrella', categorie: 'beheer' },
  { slug: 'iwp-client', naam: 'InfiniteWP Client', categorie: 'beheer' },

  // Plug-ins die zelf een risico zijn als ze aan staan
  { slug: 'wp-file-manager', naam: 'WP File Manager', categorie: 'risico', risico: 'geeft via de browser toegang tot alle bestanden van de website; in 2020 massaal misbruikt' },
  { slug: 'file-manager-advanced', naam: 'Advanced File Manager', categorie: 'risico', risico: 'geeft via de browser toegang tot alle bestanden van de website' },
  { slug: 'filester', naam: 'Filester', categorie: 'risico', risico: 'geeft via de browser toegang tot alle bestanden van de website' },
  { slug: 'wp-phpmyadmin-extension', naam: 'WP phpMyAdmin', categorie: 'risico', risico: 'geeft via de browser toegang tot de hele database' },
  { slug: 'ari-adminer', naam: 'ARI Adminer', categorie: 'risico', risico: 'geeft via de browser toegang tot de hele database' },
  { slug: 'temporary-login-without-password', naam: 'Temporary Login Without Password', categorie: 'risico', risico: 'maakt inloglinks zonder wachtwoord; vergeten links blijven een open deur' },
  { slug: 'code-snippets', naam: 'Code Snippets', categorie: 'risico', risico: 'laat beheerders code uitvoeren op de server; een gestolen beheerdersaccount wordt zo meteen een overgenomen website' },
  { slug: 'insert-php-code-snippet', naam: 'Insert PHP Code Snippet', categorie: 'risico', risico: 'laat beheerders code uitvoeren op de server' },
  { slug: 'wp-reset', naam: 'WP Reset', categorie: 'risico', risico: 'kan met één klik de hele website leegmaken' },
  { slug: 'user-switching', naam: 'User Switching', categorie: 'risico', risico: 'laat beheerders inloggen als elke andere gebruiker' },
];

const PER_SLUG = new Map(WP_BEKENDE_PLUGINS.map((p) => [p.slug, p]));

export const bekendePlugin = (slug: string): WpBekendePlugin | undefined => PER_SLUG.get(slug.toLowerCase());
