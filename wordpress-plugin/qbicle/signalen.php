<?php
/**
 * Extra controles voor Qbicle: alleen instellingen, aantallen en datums. Nooit inhoud.
 *
 * - Back-ups: welke back-upplug-in, wanneer de laatste back-up was, of die ook buiten de server staat,
 *   en of er back-up- of logbestanden openbaar te downloaden zijn (de plug-in vraagt dat aan zijn eigen website).
 * - Gevaarlijke instellingen: open registratie, standaardrol, foutmeldingen op het scherm, bestandseditor,
 *   aantal beheerders, bestaat een gebruiker "admin" (ja/nee).
 * - Tweestapsverificatie: hoeveel beheerders het aan hebben staan (alleen een aantal, geen namen).
 * - AVG-verzoeken: hoeveel inzage- of verwijderverzoeken openstaan en hoe oud.
 * - Privacyverklaring: ingesteld, gepubliceerd, wanneer bijgewerkt.
 *
 * Bestandsnamen, gebruikersnamen, e-mailadressen en inhoud van bestanden gaan nooit naar Qbicle.
 */

if (!defined('ABSPATH')) {
	exit;
}

/** Plug-in actief? Werkt met de map-naam (slug). */
function qbicle_slug_actief(string $slug): bool {
	if (!function_exists('get_option')) {
		return false;
	}
	foreach ((array) get_option('active_plugins', array()) as $bestand) {
		if (strpos((string) $bestand, $slug . '/') === 0) {
			return true;
		}
	}
	return false;
}

function qbicle_iso($ts): ?string {
	$ts = (int) $ts;
	return $ts > 0 ? gmdate('c', $ts) : null;
}

/* ------------------------------------------------------------------ */
/* Instellingen                                                        */
/* ------------------------------------------------------------------ */

function qbicle_sig_instellingen(): array {
	$tellen      = count_users();
	$beheerders  = (int) ($tellen['avail_roles']['administrator'] ?? 0);
	$debug       = defined('WP_DEBUG') && WP_DEBUG;
	$debugScherm = $debug && (!defined('WP_DEBUG_DISPLAY') || WP_DEBUG_DISPLAY);
	return array(
		'registratieOpen' => (bool) get_option('users_can_register'),
		'standaardRol'    => substr(sanitize_key((string) get_option('default_role', 'subscriber')), 0, 40),
		'debugZichtbaar'  => $debugScherm,
		'bestandseditor'  => !((defined('DISALLOW_FILE_EDIT') && DISALLOW_FILE_EDIT) || (defined('DISALLOW_FILE_MODS') && DISALLOW_FILE_MODS)),
		'beheerders'      => $beheerders,
		'gebruikerAdmin'  => (bool) username_exists('admin'),
	);
}

/* ------------------------------------------------------------------ */
/* Tweestapsverificatie                                                */
/* ------------------------------------------------------------------ */

/** Welke bekende 2FA-plug-in actief is, en hoeveel beheerders 2FA aan hebben. Null = niet te bepalen. */
function qbicle_sig_tweestap(): array {
	global $wpdb;
	$herkend = array();
	$metas   = array();
	$kaart   = array(
		'two-factor'                         => array('_two_factor_enabled_providers'),
		'wp-2fa'                             => array('wp_2fa_enabled_methods'),
		'better-wp-security'                 => array('_two_factor_enabled_providers'),
		'ithemes-security-pro'               => array('_two_factor_enabled_providers'),
		'google-authenticator'               => array('googleauthenticator_enabled'),
		'two-factor-authentication'          => array('tfa_enable_tfa'),
		'wordfence'                          => array(),
		'wordfence-login-security'           => array(),
		'miniorange-2-factor-authentication' => array(),
	);
	foreach ($kaart as $slug => $m) {
		if (qbicle_slug_actief($slug)) {
			$herkend[] = $slug;
			$metas     = array_merge($metas, $m);
		}
	}
	$beheerders = get_users(array('role' => 'administrator', 'fields' => 'ID', 'number' => 500));
	$uit        = array('plugins' => $herkend, 'beheerders' => count($beheerders));
	if (!$herkend) {
		$uit['beheerdersMet'] = 0;
		return $uit;
	}
	$met        = array();
	$bepaalbaar = false;
	foreach (array_unique($metas) as $meta) {
		$bepaalbaar = true;
		foreach ($beheerders as $id) {
			$v = get_user_meta((int) $id, $meta, true);
			if (!empty($v) && $v !== 'disabled' && $v !== 'no') {
				$met[(int) $id] = true;
			}
		}
	}
	if (in_array('wordfence', $herkend, true) || in_array('wordfence-login-security', $herkend, true)) {
		$tabel = $wpdb->prefix . 'wfls_2fa_secrets';
		if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $tabel)) === $tabel) {
			$bepaalbaar = true;
			foreach ((array) $wpdb->get_col("SELECT DISTINCT user_id FROM `$tabel`") as $id) { // phpcs:ignore
				if (in_array((int) $id, array_map('intval', $beheerders), true)) {
					$met[(int) $id] = true;
				}
			}
		}
	}
	if ($bepaalbaar) {
		$uit['beheerdersMet'] = count($met);
	}
	return $uit;
}

/* ------------------------------------------------------------------ */
/* AVG-verzoeken en privacyverklaring                                  */
/* ------------------------------------------------------------------ */

function qbicle_sig_avg(): array {
	global $wpdb;
	$grens = gmdate('Y-m-d H:i:s', time() - 30 * DAY_IN_SECONDS);
	$open  = (int) $wpdb->get_var("SELECT COUNT(*) FROM {$wpdb->posts} WHERE post_type = 'user_request' AND post_status IN ('request-pending','request-confirmed')");
	$oud   = (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM {$wpdb->posts} WHERE post_type = 'user_request' AND post_status IN ('request-pending','request-confirmed') AND post_date_gmt < %s", $grens));
	$oudst = $wpdb->get_var("SELECT MIN(post_date_gmt) FROM {$wpdb->posts} WHERE post_type = 'user_request' AND post_status IN ('request-pending','request-confirmed')");
	$uit   = array('open' => $open, 'ouderDan30Dagen' => $oud);
	if ($oudst) {
		$uit['oudste'] = qbicle_iso(strtotime($oudst . ' UTC'));
	}
	return $uit;
}

function qbicle_sig_privacy(): array {
	$id = (int) get_option('wp_page_for_privacy_policy');
	if (!$id || !get_post($id)) {
		return array('ingesteld' => false);
	}
	return array(
		'ingesteld'    => true,
		'gepubliceerd' => get_post_status($id) === 'publish',
		'bijgewerkt'   => qbicle_iso(get_post_modified_time('U', true, $id)),
	);
}

/* ------------------------------------------------------------------ */
/* Back-ups                                                            */
/* ------------------------------------------------------------------ */

/**
 * Laatste back-up per bekende plug-in. We lezen alleen de instellingen en datums van die plug-in zelf.
 *
 * 'laatste' = laatste back-up volgens de plug-in. 'gelukt' = true/false als de plug-in dat vastlegt, anders null.
 * 'extern'  = true:  de plug-in is ingesteld om ook buiten de server op te slaan (of de kopie daar aankwam, zien we niet);
 *             false: deze plug-in bewaart alleen op deze server (een kopie bij de hostingpartij of een handmatige download
 *                    kunnen we niet zien en dus niet uitsluiten);
 *             null:  onbekend.
 */
function qbicle_sig_backup_bronnen(): array {
	global $wpdb;
	$uit = array();

	if (qbicle_slug_actief('updraftplus')) {
		$laatst  = (array) get_option('updraft_last_backup', array());
		$dienst  = get_option('updraft_service');
		$diensten = array_filter((array) $dienst, function ($d) {
			return $d && $d !== 'none';
		});
		$uit[] = array(
			'plugin'  => 'updraftplus',
			'laatste' => qbicle_iso($laatst['backup_time'] ?? 0),
			'gelukt'  => isset($laatst['success']) ? (bool) $laatst['success'] : null,
			'extern'  => (bool) $diensten,
		);
	}
	if (qbicle_slug_actief('backwpup')) {
		$jobs   = (array) get_option('backwpup_jobs', array());
		$laatst = 0;
		$extern = false;
		foreach ($jobs as $job) {
			$laatst = max($laatst, (int) ($job['lastrun'] ?? 0));
			foreach ((array) ($job['destinations'] ?? array()) as $d) {
				if (strtoupper((string) $d) !== 'FOLDER') {
					$extern = true;
				}
			}
		}
		// 'lastrun' is de laatste start van een taak; of die gelukt is, legt BackWPup hier niet vast.
		$uit[] = array('plugin' => 'backwpup', 'laatste' => qbicle_iso($laatst), 'gelukt' => null, 'extern' => $jobs ? $extern : null);
	}
	foreach (array('duplicator' => 'duplicator_packages', 'duplicator-pro' => 'duplicator_pro_packages') as $slug => $t) {
		if (qbicle_slug_actief($slug)) {
			$tabel  = $wpdb->prefix . $t;
			$laatst = null;
			if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $tabel)) === $tabel) {
				// Alleen afgeronde pakketten (status 100 = klaar); afgebroken pakketten zijn geen back-up.
				$d      = $wpdb->get_var("SELECT MAX(created) FROM `$tabel` WHERE status >= 100"); // phpcs:ignore
				$laatst = $d ? qbicle_iso(strtotime($d)) : null;
			}
			// Duplicator (gratis) kan alleen op de server opslaan; Duplicator Pro kan ook naar cloudopslag (lezen we niet).
			$uit[] = array('plugin' => $slug, 'laatste' => $laatst, 'extern' => $slug === 'duplicator' ? false : null);
		}
	}
	if (qbicle_slug_actief('all-in-one-wp-migration')) {
		$laatst = 0;
		foreach ((array) glob(WP_CONTENT_DIR . '/ai1wm-backups/*.wpress') as $f) {
			$laatst = max($laatst, (int) @filemtime($f));
		}
		// Zonder uitbreiding bewaart All-in-One WP Migration alleen op de server. Met een clouduitbreiding kan het ook
		// elders; of die ook voor de laatste back-up gebruikt is, zien we niet, dus dan 'onbekend'.
		$cloud = false;
		foreach (array('gdrive', 'dropbox', 's3', 'onedrive', 'ftp', 'box', 'b2', 'azure-storage', 'pcloud', 'webdav', 's3-client', 'digitalocean', 'gcloud-storage', 'mega') as $ext) {
			if (qbicle_slug_actief('all-in-one-wp-migration-' . $ext . '-extension')) {
				$cloud = true;
			}
		}
		$uit[] = array('plugin' => 'all-in-one-wp-migration', 'laatste' => qbicle_iso($laatst), 'extern' => $cloud ? null : false);
	}
	// Plug-ins die back-ups buiten de website kúnnen maken. Of die functie aan staat en wanneer de laatste back-up
	// was, zien we hier niet (bij Jetpack is back-up bijvoorbeeld een los, betaald onderdeel).
	foreach (array('jetpack', 'jetpack-backup', 'vaultpress', 'blogvault-real-time-backup', 'wpvivid-backuprestore', 'backup-backup', 'wp-time-capsule', 'backupbuddy', 'mainwp-child', 'worker') as $slug) {
		if (qbicle_slug_actief($slug)) {
			$uit[] = array('plugin' => $slug, 'laatste' => null, 'extern' => null);
		}
	}
	return $uit;
}

/**
 * Back-up- en logbestanden op plekken waar de webserver ze kan uitleveren. Per plek: aantal en of het
 * eerste bestand openbaar te downloaden is. Daarvoor vraagt de plug-in alleen de kop op (HEAD) bij zijn
 * eigen website; hij downloadt niets. Geen bestandsnamen naar Qbicle.
 */
function qbicle_sig_backup_bestanden(): array {
	$plekken = array(
		'ai1wm'       => array(WP_CONTENT_DIR . '/ai1wm-backups', array('*.wpress')),
		'updraft'     => array(WP_CONTENT_DIR . '/updraft', array('*.zip', '*.gz')),
		'duplicator'  => array(WP_CONTENT_DIR . '/backups-dup-lite', array('*.zip', '*.daf')),
		'duplicator-pro' => array(WP_CONTENT_DIR . '/backups-dup-pro', array('*.zip', '*.daf')),
		'wpvivid'     => array(WP_CONTENT_DIR . '/wpvividbackups', array('*.zip')),
		'webroot'     => array(untrailingslashit(ABSPATH), array('*.sql', '*.sql.gz', '*_archive.zip', 'backup*.zip', 'installer.php', 'installer-backup.php')),
		'debug-log'   => array(WP_CONTENT_DIR, array('debug.log')),
	);
	foreach ((array) glob(WP_CONTENT_DIR . '/uploads/backwpup*', GLOB_ONLYDIR) as $map) {
		$plekken['backwpup'] = array($map, array('*.zip', '*.tar', '*.tar.gz', '*.sql'));
		break;
	}
	$uit = array();
	foreach ($plekken as $plek => $def) {
		list($map, $patronen) = $def;
		$bestanden = array();
		foreach ($patronen as $p) {
			foreach ((array) glob($map . '/' . $p) as $f) {
				if ($f && is_file($f)) {
					$bestanden[] = $f;
				}
			}
			if (count($bestanden) >= 200) {
				break;
			}
		}
		if (!$bestanden) {
			continue;
		}
		$uit[] = array('plek' => $plek, 'aantal' => min(count($bestanden), 200), 'openbaar' => qbicle_openbaar($bestanden[0]));
	}
	return $uit;
}

/** Vraagt de kop van het bestand op bij de eigen website. true = te downloaden, false = afgeschermd, null = niet te bepalen. */
function qbicle_openbaar(string $pad): ?bool {
	$basis = wp_normalize_path(untrailingslashit(ABSPATH));
	$pad   = wp_normalize_path($pad);
	if (strpos($pad, $basis . '/') !== 0) {
		$inhoud = wp_normalize_path(WP_CONTENT_DIR);
		if (strpos($pad, $inhoud . '/') !== 0) {
			return null;
		}
		$url = content_url(substr($pad, strlen($inhoud)));
	} else {
		$url = site_url(substr($pad, strlen($basis)));
	}
	$r = wp_remote_head($url, array('timeout' => 8, 'redirection' => 0, 'sslverify' => false, 'user-agent' => 'Qbicle-plug-in (eigen controle)'));
	if (is_wp_error($r)) {
		return null;
	}
	$code = (int) wp_remote_retrieve_response_code($r);
	if ($code === 200 || $code === 206) {
		return true;
	}
	if (in_array($code, array(401, 403, 404, 410), true)) {
		return false;
	}
	return null;
}

/* ------------------------------------------------------------------ */
/* Samen                                                               */
/* ------------------------------------------------------------------ */

/** $vers = true bij het versturen; op de beheerpagina gebruiken we het resultaat van het afgelopen uur. */
function qbicle_signalen(bool $vers = false): array {
	$bewaard = get_transient('qbicle_signalen');
	if (!$vers && is_array($bewaard)) {
		return $bewaard;
	}
	$uit    = array('versie' => 1);
	$delen  = array(
		'instellingen' => 'qbicle_sig_instellingen',
		'tweestap'     => 'qbicle_sig_tweestap',
		'avg'          => 'qbicle_sig_avg',
		'privacy'      => 'qbicle_sig_privacy',
		'vindbaarheid' => 'qbicle_sig_vindbaarheid',
	);
	foreach ($delen as $k => $f) {
		try {
			$uit[$k] = $f();
		} catch (\Throwable $e) {
			// Lukt een deel niet, dan ontbreekt het; Qbicle toont het dan als niet gecontroleerd.
		}
	}
	try {
		$uit['backup'] = array('bronnen' => qbicle_sig_backup_bronnen(), 'bestanden' => qbicle_sig_backup_bestanden());
	} catch (\Throwable $e) {
		// idem
	}
	set_transient('qbicle_signalen', $uit, HOUR_IN_SECONDS);
	return $uit;
}
