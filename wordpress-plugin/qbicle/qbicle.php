<?php
/**
 * Plugin Name:       Qbicle
 * Plugin URI:        https://qbicle.nl
 * Description:       Geeft Qbicle één keer per dag door welke versies van WordPress, PHP, plug-ins en thema's je gebruikt, zodat je ziet wat bijgewerkt moet worden. Alleen-lezen: leest nooit inhoud, gebruikers of wachtwoorden en verandert niets.
 * Version:           0.5.0
 * Requires at least: 5.8
 * Requires PHP:      7.4
 * Author:            Qbicle (Nexpitch BV)
 * License:           GPL-2.0-or-later
 * Text Domain:       qbicle
 *
 * Wat deze plug-in doet:
 *  - Je koppelt hem één keer met een koppelcode uit Qbicle (Extra > Qbicle).
 *  - Daarna stuurt hij één keer per dag een overzicht naar Qbicle: versies van WordPress, PHP, de database,
 *    de webserver, plug-ins en thema's, en welke updates WordPress al klaar heeft staan.
 *  - Plus een paar controles (signalen.php): back-ups, gevaarlijke instellingen, tweestapsverificatie van beheerders
 *    (alleen aantallen), openstaande AVG-verzoeken (aantal en leeftijd) en de privacyverklaring (datum).
 *  - Hij telt hoeveel persoonsgegevens de site bewaart (formulieren, bestellingen, maillogs, accounts, reacties):
 *    alleen aantallen per jaar en de oudste datum, nooit de inhoud.
 *  - Hij leest geen berichten, pagina's, gebruikers, e-mailadressen, wachtwoorden of bestanden van bezoekers,
 *    en hij verandert niets aan je website. Er is geen code die iets op afstand kan uitvoeren.
 */

if (!defined('ABSPATH')) {
	exit;
}

define('QBICLE_PLUGIN_VERSIE', '0.5.0');
if (!defined('QBICLE_API')) {
	// Te overschrijven in wp-config.php, bijvoorbeeld voor een testomgeving.
	define('QBICLE_API', 'https://app.qbicle.nl/api/v1');
}

/**
 * Het adres waarmee de plug-in zich bij Qbicle meldt. Normaal het adres van de site zelf. Voor een test- of
 * stagingsite (bijv. lokaal in Docker) kun je in wp-config.php het adres van de echte website zetten:
 *   define('QBICLE_SITE', 'https://www.voorbeeld.nl');
 * De koppelcode blijft het bewijs; Qbicle accepteert hem alleen voor de website waarvoor hij gemaakt is.
 */
function qbicle_site(): string {
	return defined('QBICLE_SITE') && is_string(QBICLE_SITE) && QBICLE_SITE !== '' ? QBICLE_SITE : home_url('/');
}

const QBICLE_OPTIE_SLEUTEL = 'qbicle_sleutel';
const QBICLE_OPTIE_STATUS  = 'qbicle_status';
const QBICLE_CRON          = 'qbicle_dagelijks';

require_once __DIR__ . '/signalen.php';
require_once __DIR__ . '/vindbaarheid.php';

/* ------------------------------------------------------------------ */
/* Inventaris: alleen versies en een paar instellingen                 */
/* ------------------------------------------------------------------ */

/** Splitst "nginx/1.18.0 (Ubuntu)" in naam en versie. Zonder versie (server_tokens off) blijft alleen de naam. */
function qbicle_webserver(): array {
	$s = isset($_SERVER['SERVER_SOFTWARE']) ? (string) $_SERVER['SERVER_SOFTWARE'] : '';
	if ($s === '') {
		return array();
	}
	if (preg_match('/^([A-Za-z][A-Za-z0-9._-]*)(?:\/([0-9][0-9A-Za-z.+_~-]*))?/', $s, $m)) {
		$uit = array('webserver' => strtolower($m[1]));
		if (!empty($m[2])) {
			$uit['webserverVersie'] = $m[2];
		}
		return $uit;
	}
	return array();
}

/** Besturingssysteem: soort en kernel (bijna altijd), plus naam en versie uit /etc/os-release (als dat mag). */
function qbicle_besturingssysteem(): array {
	$uit = array_merge(qbicle_os_familie(), qbicle_os_releasebestand());
	return $uit;
}

/** Of een PHP-functie bestaat en niet door de hosting is uitgezet (disable_functions). */
function qbicle_functie_mag(string $naam): bool {
	if (!function_exists($naam)) {
		return false;
	}
	$uit = array_map('trim', explode(',', (string) ini_get('disable_functions')));
	return !in_array($naam, $uit, true);
}

/**
 * Soort besturingssysteem (PHP_OS_FAMILY, bijv. "Linux") en de kernelversie (php_uname('r')). Lukt ook op gedeelde
 * hosting, waar /etc/os-release vaak niet leesbaar is. De kernelversie is ter informatie: welke distributie en of die
 * nog updates krijgt, leiden we daar niet uit af.
 */
function qbicle_os_familie(): array {
	$uit = array();
	if (defined('PHP_OS_FAMILY') && PHP_OS_FAMILY !== 'Unknown') {
		$uit['osFamilie'] = strtolower(PHP_OS_FAMILY);
	}
	if (qbicle_functie_mag('php_uname')) {
		$r = (string) @php_uname('r');
		if (preg_match('/^[0-9][0-9A-Za-z.+_~-]{0,60}$/', $r)) {
			$uit['kernel'] = $r;
		}
	}
	return $uit;
}

/** /etc/os-release, alleen als de hosting dat toelaat. Leest verder geen bestanden. */
function qbicle_os_releasebestand(): array {
	if (ini_get('open_basedir')) {
		return array();
	}
	$pad = '/etc/os-release';
	if (!@is_readable($pad)) {
		return array();
	}
	$inhoud = @file_get_contents($pad, false, null, 0, 4096);
	if (!is_string($inhoud)) {
		return array();
	}
	$id     = preg_match('/^ID="?([A-Za-z0-9._-]+)"?$/m', $inhoud, $a) ? strtolower($a[1]) : '';
	$versie = preg_match('/^VERSION_ID="?([0-9A-Za-z._-]+)"?$/m', $inhoud, $b) ? $b[1] : '';
	if ($id === '') {
		return array();
	}
	$uit = array('os' => $id);
	if ($versie !== '') {
		$uit['osVersie'] = $versie;
	}
	return $uit;
}

function qbicle_openssl(): array {
	if (defined('OPENSSL_VERSION_TEXT') && preg_match('/OpenSSL\s+([0-9][0-9A-Za-z.]*)/', OPENSSL_VERSION_TEXT, $m)) {
		return array('openssl' => $m[1]);
	}
	return array();
}

/**
 * Beheerde WordPress-hosting, herkend aan wat die hosting zelf in WordPress zet. Bij deze partijen werkt de hoster
 * server en besturingssysteem bij. Onbekend = niets doorgeven (we gokken niet).
 */
function qbicle_beheerde_hosting(): array {
	$kenmerken = array(
		'wpengine'  => defined('WPE_APIKEY') || class_exists('WpeCommon'),
		'kinsta'    => defined('KINSTAMU_VERSION'),
		'pantheon'  => !empty($_ENV['PANTHEON_ENVIRONMENT']) || getenv('PANTHEON_ENVIRONMENT'),
		'pressable' => defined('IS_PRESSABLE') && IS_PRESSABLE,
		'wpcom'     => defined('IS_ATOMIC') && IS_ATOMIC,
	);
	foreach ($kenmerken as $slug => $ja) {
		if ($ja) {
			return array('hosting' => $slug);
		}
	}
	return array();
}

function qbicle_database(): ?array {
	global $wpdb;
	if (!isset($wpdb) || !method_exists($wpdb, 'db_server_info')) {
		return null;
	}
	$info = (string) $wpdb->db_server_info();
	if (preg_match('/([0-9]+\.[0-9]+\.[0-9]+)-MariaDB/i', $info, $m) || (stripos($info, 'mariadb') !== false && preg_match('/([0-9]+\.[0-9]+\.[0-9]+)/', $info, $m))) {
		return array('soort' => 'mariadb', 'versie' => $m[1]);
	}
	if (preg_match('/([0-9]+\.[0-9]+\.[0-9]+)/', $info, $m)) {
		return array('soort' => 'mysql', 'versie' => $m[1]);
	}
	return null;
}

function qbicle_auto_updates_kern(): bool {
	if (defined('AUTOMATIC_UPDATER_DISABLED') && AUTOMATIC_UPDATER_DISABLED) {
		return false;
	}
	if (defined('WP_AUTO_UPDATE_CORE') && WP_AUTO_UPDATE_CORE === false) {
		return false;
	}
	return (bool) apply_filters('allow_minor_auto_core_updates', true);
}

require_once __DIR__ . '/persoonsgegevens.php';

/** Het overzicht dat naar Qbicle gaat. Bevat alleen versies, namen van plug-ins/thema's en een paar instellingen. */
function qbicle_inventaris(bool $vers = false): array {
	if (!function_exists('get_plugins')) {
		require_once ABSPATH . 'wp-admin/includes/plugin.php';
	}
	$updates_plugins = get_site_transient('update_plugins');
	$updates_themas  = get_site_transient('update_themes');
	$auto_plugins    = (array) get_site_option('auto_update_plugins', array());
	$auto_themas     = (array) get_site_option('auto_update_themes', array());

	$plugins = array();
	foreach (get_plugins() as $bestand => $p) {
		$slug = strpos($bestand, '/') !== false ? dirname($bestand) : basename($bestand, '.php');
		$item = array(
			'slug'       => strtolower($slug),
			'naam'       => wp_strip_all_tags((string) $p['Name']),
			'versie'     => (string) $p['Version'],
			'actief'     => is_plugin_active($bestand),
			'autoUpdate' => in_array($bestand, $auto_plugins, true),
		);
		if (isset($updates_plugins->response[$bestand]->new_version)) {
			$item['update'] = (string) $updates_plugins->response[$bestand]->new_version;
		}
		$plugins[] = $item;
	}

	$themas = array();
	$actief = get_stylesheet();
	$ouder  = get_template();
	foreach (wp_get_themes() as $slug => $t) {
		$item = array(
			'slug'       => strtolower((string) $slug),
			'naam'       => wp_strip_all_tags((string) $t->get('Name')),
			'versie'     => (string) $t->get('Version'),
			'actief'     => ($slug === $actief || $slug === $ouder),
			'autoUpdate' => in_array($slug, $auto_themas, true),
		);
		if (isset($updates_themas->response[$slug]['new_version'])) {
			$item['update'] = (string) $updates_themas->response[$slug]['new_version'];
		}
		$themas[] = $item;
	}

	$uit = array(
		'wordpress'       => get_bloginfo('version'),
		'php'             => PHP_VERSION,
		'server'          => array_merge(qbicle_webserver(), qbicle_besturingssysteem(), qbicle_openssl(), qbicle_beheerde_hosting()),
		'autoUpdatesKern' => qbicle_auto_updates_kern(),
		'plugins'         => $plugins,
		'themas'          => $themas,
		'signalen'        => qbicle_signalen($vers),
		'persoonsgegevens' => qbicle_persoonsgegevens(),
	);
	$db = qbicle_database();
	if ($db) {
		$uit['database'] = $db;
	}
	return $uit;
}

/* ------------------------------------------------------------------ */
/* Verbinding met Qbicle                                               */
/* ------------------------------------------------------------------ */

function qbicle_post(string $pad, array $body, ?string $sleutel = null) {
	$headers = array('Content-Type' => 'application/json');
	if ($sleutel) {
		$headers['Authorization'] = 'Bearer ' . $sleutel;
	}
	$antwoord = wp_remote_post(rtrim(QBICLE_API, '/') . $pad, array(
		'timeout'   => 20,
		'headers'   => $headers,
		'body'      => wp_json_encode($body),
		'sslverify' => true,
	));
	if (is_wp_error($antwoord)) {
		return array('ok' => false, 'code' => 0, 'bericht' => 'Qbicle is niet bereikbaar: ' . $antwoord->get_error_message());
	}
	$code = (int) wp_remote_retrieve_response_code($antwoord);
	$json = json_decode((string) wp_remote_retrieve_body($antwoord), true);
	if ($code >= 200 && $code < 300) {
		return array('ok' => true, 'code' => $code, 'data' => is_array($json) ? $json : array());
	}
	$bericht = is_array($json) && isset($json['bericht']) ? (string) $json['bericht'] : 'Qbicle gaf foutcode ' . $code . '.';
	return array('ok' => false, 'code' => $code, 'bericht' => $bericht);
}

function qbicle_zet_status(array $status): void {
	update_option(QBICLE_OPTIE_STATUS, array_merge((array) get_option(QBICLE_OPTIE_STATUS, array()), $status), false);
}

/** Stuurt het overzicht. Wordt dagelijks door WP-Cron aangeroepen en direct na het koppelen. */
function qbicle_verstuur(): void {
	$sleutel = get_option(QBICLE_OPTIE_SLEUTEL);
	if (!$sleutel) {
		return;
	}
	if (function_exists('wp_update_plugins')) {
		// Zorgt dat WordPress weet welke updates er klaarstaan; dit installeert niets.
		wp_update_plugins();
		wp_update_themes();
	}
	$r = qbicle_post('/wp/overzicht', qbicle_inventaris(true), (string) $sleutel);
	if ($r['ok']) {
		qbicle_zet_status(array('laatst' => time(), 'fout' => ''));
		return;
	}
	if ($r['code'] === 401) {
		// Ingetrokken in Qbicle: sleutel weggooien, opnieuw koppelen is nodig.
		delete_option(QBICLE_OPTIE_SLEUTEL);
	}
	qbicle_zet_status(array('fout' => $r['bericht'], 'foutOp' => time()));
}
add_action(QBICLE_CRON, 'qbicle_verstuur');

function qbicle_plan(): void {
	if (!wp_next_scheduled(QBICLE_CRON)) {
		wp_schedule_event(time() + 300 + wp_rand(0, 3600), 'daily', QBICLE_CRON);
	}
}

register_activation_hook(__FILE__, function () {
	if (get_option(QBICLE_OPTIE_SLEUTEL)) {
		qbicle_plan();
	}
});
register_deactivation_hook(__FILE__, function () {
	wp_clear_scheduled_hook(QBICLE_CRON);
});

/* ------------------------------------------------------------------ */
/* Beheerpagina: Extra > Qbicle                                        */
/* ------------------------------------------------------------------ */

add_action('admin_menu', function () {
	add_management_page('Qbicle', 'Qbicle', 'manage_options', 'qbicle', 'qbicle_pagina');
});

add_filter('plugin_action_links_' . plugin_basename(__FILE__), function ($links) {
	array_unshift($links, '<a href="' . esc_url(admin_url('tools.php?page=qbicle')) . '">Koppelen</a>');
	return $links;
});

add_action('admin_post_qbicle_koppel', function () {
	if (!current_user_can('manage_options')) {
		wp_die('Geen toegang.', 403);
	}
	check_admin_referer('qbicle_koppel');
	$code = isset($_POST['code']) ? strtoupper(sanitize_text_field(wp_unslash($_POST['code']))) : '';
	$r    = qbicle_post('/wp/koppelen', array('code' => $code, 'site' => qbicle_site(), 'pluginVersie' => QBICLE_PLUGIN_VERSIE));
	if ($r['ok'] && !empty($r['data']['sleutel'])) {
		update_option(QBICLE_OPTIE_SLEUTEL, (string) $r['data']['sleutel'], false);
		qbicle_zet_status(array('gekoppeldOp' => time(), 'website' => (string) ($r['data']['website'] ?? ''), 'fout' => ''));
		qbicle_plan();
		qbicle_verstuur();
		$melding = 'gekoppeld';
	} else {
		qbicle_zet_status(array('fout' => $r['bericht'] ?? 'Koppelen lukte niet.', 'foutOp' => time()));
		$melding = 'fout';
	}
	wp_safe_redirect(admin_url('tools.php?page=qbicle&qbicle=' . $melding));
	exit;
});

add_action('admin_post_qbicle_nu', function () {
	if (!current_user_can('manage_options')) {
		wp_die('Geen toegang.', 403);
	}
	check_admin_referer('qbicle_nu');
	qbicle_verstuur();
	wp_safe_redirect(admin_url('tools.php?page=qbicle&qbicle=verstuurd'));
	exit;
});

add_action('admin_post_qbicle_ontkoppel', function () {
	if (!current_user_can('manage_options')) {
		wp_die('Geen toegang.', 403);
	}
	check_admin_referer('qbicle_ontkoppel');
	delete_option(QBICLE_OPTIE_SLEUTEL);
	delete_option(QBICLE_OPTIE_STATUS);
	wp_clear_scheduled_hook(QBICLE_CRON);
	wp_safe_redirect(admin_url('tools.php?page=qbicle&qbicle=ontkoppeld'));
	exit;
});

function qbicle_pagina(): void {
	if (!current_user_can('manage_options')) {
		return;
	}
	$sleutel = get_option(QBICLE_OPTIE_SLEUTEL);
	$status  = (array) get_option(QBICLE_OPTIE_STATUS, array());
	$melding = isset($_GET['qbicle']) ? sanitize_key(wp_unslash($_GET['qbicle'])) : '';
	$datum   = function ($t) {
		return $t ? esc_html(wp_date('j F Y \o\m H:i', (int) $t)) : '';
	};
	?>
	<div class="wrap">
		<h1>Qbicle</h1>
		<p>Deze plug-in geeft Qbicle één keer per dag door welke versies van WordPress, PHP, plug-ins en thema's je gebruikt. Zo zie je in Qbicle welke updates nodig zijn.</p>
		<p><strong>Alleen-lezen.</strong> De plug-in leest nooit berichten, pagina's, gebruikers, e-mailadressen of wachtwoorden, en verandert niets aan je website.</p>

		<?php if ($melding === 'gekoppeld' && $sleutel) : ?>
			<div class="notice notice-success"><p>Gekoppeld. Het eerste overzicht is naar Qbicle gestuurd.</p></div>
		<?php elseif ($melding === 'ontkoppeld') : ?>
			<div class="notice notice-info"><p>Ontkoppeld. De plug-in stuurt niets meer. Je kunt hem nu ook verwijderen.</p></div>
		<?php elseif ($melding === 'verstuurd' && empty($status['fout'])) : ?>
			<div class="notice notice-success"><p>Overzicht verstuurd.</p></div>
		<?php endif; ?>
		<?php if (!empty($status['fout']) && $melding !== 'ontkoppeld') : ?>
			<div class="notice notice-error"><p><?php echo esc_html($status['fout']); ?></p></div>
		<?php endif; ?>

		<?php if ($sleutel) : ?>
			<table class="form-table" role="presentation">
				<tr><th>Status</th><td>Gekoppeld<?php echo !empty($status['website']) ? ' met ' . esc_html($status['website']) : ''; ?></td></tr>
				<tr><th>Gekoppeld op</th><td><?php echo $datum($status['gekoppeldOp'] ?? 0); ?></td></tr>
				<tr><th>Laatst verstuurd</th><td><?php echo !empty($status['laatst']) ? $datum($status['laatst']) : 'Nog niet'; ?></td></tr>
				<tr><th>Volgende keer</th><td><?php echo $datum(wp_next_scheduled(QBICLE_CRON)); ?></td></tr>
			</table>
			<form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>" style="display:inline-block;margin-right:8px">
				<input type="hidden" name="action" value="qbicle_nu">
				<?php wp_nonce_field('qbicle_nu'); ?>
				<?php submit_button('Nu versturen', 'secondary', 'submit', false); ?>
			</form>
			<form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>" style="display:inline-block">
				<input type="hidden" name="action" value="qbicle_ontkoppel">
				<?php wp_nonce_field('qbicle_ontkoppel'); ?>
				<?php submit_button('Ontkoppelen', 'delete', 'submit', false); ?>
			</form>
			<h2>Wat wordt er verstuurd?</h2>
			<p>Precies dit, en niets meer:</p>
			<pre style="max-height:320px;overflow:auto;background:#fff;border:1px solid #ccd0d4;padding:12px"><?php echo esc_html(wp_json_encode(qbicle_inventaris(), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)); ?></pre>
		<?php else : ?>
			<h2>Koppelen</h2>
			<ol>
				<li>Open in Qbicle je website en kies <em>WordPress koppelen</em>. Je krijgt een koppelcode, bijvoorbeeld <code>QB-7KQ2M-X9PDA</code>.</li>
				<li>Vul de code hieronder in. De code werkt één keer en alleen voor <strong><?php echo esc_html((string) wp_parse_url(qbicle_site(), PHP_URL_HOST)); ?></strong>.</li>
			</ol>
			<form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>">
				<input type="hidden" name="action" value="qbicle_koppel">
				<?php wp_nonce_field('qbicle_koppel'); ?>
				<p>
					<label for="qbicle-code" class="screen-reader-text">Koppelcode</label>
					<input id="qbicle-code" name="code" type="text" class="regular-text" placeholder="QB-XXXXX-XXXXX" autocomplete="off" required maxlength="20">
					<?php submit_button('Koppelen', 'primary', 'submit', false); ?>
				</p>
			</form>
		<?php endif; ?>
	</div>
	<?php
}
