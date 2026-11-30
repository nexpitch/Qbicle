<?php
/**
 * Qbicle: telt persoonsgegevens die de site bewaart (formulieren, maillogs, bestellingen, accounts, reacties).
 * Alleen aantallen per jaar, de oudste datum en aantallen ouder dan vaste termijnen; nooit de inhoud.
 */

if (!defined('ABSPATH')) {
	exit;
}

/* ------------------------------------------------------------------ */
/* Persoonsgegevens: alleen tellen, nooit inhoud lezen                 */
/* ------------------------------------------------------------------ */

/** Termijnen (maanden) waarvoor we tellen hoeveel er ouder is. */
const QBICLE_TERMIJNEN = array(6, 12, 24, 84);

function qbicle_tabel_bestaat(string $tabel): bool {
	global $wpdb;
	return $wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($tabel))) === $tabel;
}

/**
 * Telt rijen per jaar in één bron. $van is een tabel (met datumkolom) of een berichttype (post_type).
 * Alleen COUNT, MIN en YEAR: de inhoud van de rijen wordt nooit opgehaald.
 */
function qbicle_tel(string $tabel, string $kolom, string $extra = '', bool $unix = false): ?array {
	global $wpdb;
	if (!qbicle_tabel_bestaat($tabel)) {
		return null;
	}
	// $tabel en $kolom komen uit de vaste lijst hieronder, nooit van buiten.
	$datum  = $unix ? "FROM_UNIXTIME(`$kolom`)" : "`$kolom`";
	$waar   = "WHERE `$kolom` IS NOT NULL" . ($unix ? " AND `$kolom` > 0" : " AND `$kolom` > '1990-01-01'") . ($extra ? " AND $extra" : '');
	$rijen  = $wpdb->get_results("SELECT YEAR($datum) AS jaar, COUNT(*) AS n FROM `$tabel` $waar GROUP BY jaar", ARRAY_A);
	if (!$rijen) {
		return null;
	}
	$per_jaar = array();
	foreach ($rijen as $r) {
		if ((int) $r['n'] > 0) {
			$per_jaar[(string) (int) $r['jaar']] = (int) $r['n'];
		}
	}
	if (!$per_jaar) {
		return null;
	}
	$oudste    = $wpdb->get_var("SELECT DATE(MIN($datum)) FROM `$tabel` $waar");
	$ouder_dan = array();
	foreach (QBICLE_TERMIJNEN as $m) {
		$grens = gmdate('Y-m-d H:i:s', strtotime("-$m months"));
		$ouder_dan[(string) $m] = (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM `$tabel` $waar AND $datum < %s", $grens));
	}
	$uit = array('perJaar' => $per_jaar, 'ouderDan' => $ouder_dan);
	if ($oudste) {
		$uit['oudste'] = (string) $oudste;
	}
	return $uit;
}

/** WooCommerce-bewaarinstelling ({number, unit}) in maanden; null als die uit staat. */
function qbicle_woo_termijn(string $optie): ?int {
	$v = get_option($optie);
	if (!is_array($v) || empty($v['number'])) {
		return null;
	}
	$n     = (int) $v['number'];
	$per   = array('days' => 1 / 30, 'weeks' => 7 / 30, 'months' => 1, 'years' => 12);
	$unit  = isset($v['unit']) ? (string) $v['unit'] : 'months';
	return max(1, (int) round($n * ($per[$unit] ?? 1)));
}

/** Gravity Forms: kortste bewaartermijn als álle actieve formulieren inzendingen verwijderen, anders null. */
function qbicle_gf_termijn(): ?int {
	global $wpdb;
	$tabel = $wpdb->prefix . 'gf_form_meta';
	if (!qbicle_tabel_bestaat($tabel)) {
		return null;
	}
	$dagen = array();
	foreach ((array) $wpdb->get_col("SELECT display_meta FROM `$tabel`") as $meta) {
		$m = json_decode((string) $meta, true);
		$r = $m['personalData']['retention'] ?? null;
		if (!is_array($r) || ($r['policy'] ?? '') !== 'delete' || empty($r['retain_entries_days'])) {
			return null;
		}
		$dagen[] = (int) $r['retain_entries_days'];
	}
	return $dagen ? max(1, (int) round(max($dagen) / 30)) : null;
}

function qbicle_persoonsgegevens(): array {
	global $wpdb;
	$p       = $wpdb->prefix;
	$bronnen = array();
	$voeg    = function (string $bron, ?array $telling, $opschonen = 'onbekend') use (&$bronnen) {
		if ($telling) {
			if ($opschonen !== 'onbekend') {
				$telling['opschonen'] = $opschonen;
			}
			$bronnen[] = array_merge(array('bron' => $bron), $telling);
		}
	};

	// Formulieren.
	$voeg('flamingo', qbicle_tel($p . 'posts', 'post_date_gmt', "post_type = 'flamingo_inbound'"));
	$voeg('wpforms', qbicle_tel($p . 'wpforms_entries', 'date'));
	$voeg('gravityforms', qbicle_tel($p . 'gf_entry', 'date_created'), qbicle_gf_termijn());
	$voeg('elementor', qbicle_tel($p . 'e_submissions', 'created_at_gmt'));
	$voeg('ninjaforms', qbicle_tel($p . 'posts', 'post_date_gmt', "post_type = 'nf_sub'"));
	$voeg('formidable', qbicle_tel($p . 'frm_items', 'created_at'));
	$voeg('fluentforms', qbicle_tel($p . 'fluentform_submissions', 'created_at'));

	// Maillogs: kopieën van verzonden mail, dus ook formulierinhoud.
	$voeg('wpmailsmtp', qbicle_tel($p . 'wpmailsmtp_emails_log', 'date_sent'));
	$voeg('postsmtp', qbicle_tel($p . 'post_smtp_logs', 'time', '', true) ?: qbicle_tel($p . 'posts', 'post_date_gmt', "post_type = 'postman_sent_mail'"));
	$voeg('wpmaillogging', qbicle_tel($p . 'wpml_mails', 'timestamp'));

	// WooCommerce: nieuwe bestellingentabel (HPOS) of de oude opslag als berichten.
	if (class_exists('WooCommerce')) {
		$orders = qbicle_tel($p . 'wc_orders', 'date_created_gmt', "type = 'shop_order'")
			?: qbicle_tel($p . 'posts', 'post_date_gmt', "post_type = 'shop_order'");
		$voeg('woocommerce', $orders, qbicle_woo_termijn('woocommerce_anonymize_completed_orders'));
	}

	// Accounts zonder beheerrechten, en reacties (ook spam en prullenbak).
	$beheerders = get_users(array('role__in' => array('administrator', 'editor', 'author', 'shop_manager'), 'fields' => 'ID'));
	$zonder     = $beheerders ? 'ID NOT IN (' . implode(',', array_map('intval', $beheerders)) . ')' : '';
	$voeg('gebruikers', qbicle_tel($p . 'users', 'user_registered', $zonder), class_exists('WooCommerce') ? qbicle_woo_termijn('woocommerce_delete_inactive_accounts') : 'onbekend');
	$voeg('reacties', qbicle_tel($p . 'comments', 'comment_date_gmt', "comment_type IN ('', 'comment')"));

	$uit = array('bronnen' => $bronnen);
	// Contact Form 7 zonder Flamingo verstuurt alleen e-mail en bewaart niets op de site.
	if (is_plugin_active('contact-form-7/wp-contact-form-7.php') && !is_plugin_active('flamingo/flamingo.php')) {
		$uit['zonderOpslag'] = array('Contact Form 7');
	}
	return $uit;
}

