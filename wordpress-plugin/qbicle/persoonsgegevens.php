<?php
/**
 * Qbicle: telt persoonsgegevens die de site bewaart (formulieren, eigen tabellen, maillogs, nieuwsbrief, bestellingen,
 * accounts, reacties). Alleen aantallen per jaar en per maand, de oudste datum en namen van formulieren en tabellen;
 * nooit de inhoud van een rij.
 *
 * Webbouwers met een eigen tabel kunnen die zelf aanmelden:
 *
 *   add_filter('qbicle_persoonsgegevens_tabellen', function ($tabellen) {
 *       $tabellen[] = array('tabel' => 'wp_offertes', 'datumkolom' => 'aangemaakt_op', 'naam' => 'Offerteaanvragen');
 *       return $tabellen;
 *   });
 */

if (!defined('ABSPATH')) {
	exit;
}

/** Hooguit zoveel formulieren of tabellen per bron. */
const QBICLE_MAX_FORMULIEREN = 50;

function qbicle_tabel_bestaat(string $tabel): bool {
	global $wpdb;
	return $wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($tabel))) === $tabel;
}

function qbicle_naam_ok(string $naam): bool {
	return (bool) preg_match('/^[A-Za-z0-9_]{1,64}$/', $naam);
}

/**
 * Telt rijen in één bron: per jaar (alles), per maand (wat voor opschonen in aanmerking komt) en, met $groep, per
 * formulier. Alleen COUNT, MIN, YEAR en DATE_FORMAT: de inhoud van de rijen wordt nooit opgehaald.
 * $tabel, $kolom, $extra en $groep komen uit de vaste lijst hieronder of zijn gecontroleerde namen, nooit vrije invoer.
 */
function qbicle_tel(string $tabel, string $kolom, string $extra = '', bool $unix = false, string $groep = '', string $opschoonbaar = ''): ?array {
	global $wpdb;
	if (!qbicle_tabel_bestaat($tabel)) {
		return null;
	}
	$d    = $unix ? "FROM_UNIXTIME(`$kolom`)" : "`$kolom`";
	$waar = "WHERE `$kolom` IS NOT NULL" . ($unix ? " AND `$kolom` > 0" : " AND `$kolom` > '1990-01-01'") . ($extra ? " AND ($extra)" : '');
	$van  = "FROM `$tabel` AS t $waar";

	$per_jaar = array();
	foreach ((array) $wpdb->get_results("SELECT YEAR($d) AS jaar, COUNT(*) AS n $van GROUP BY jaar", ARRAY_A) as $r) {
		if ((int) $r['n'] > 0) {
			$per_jaar[(string) (int) $r['jaar']] = (int) $r['n'];
		}
	}
	if (!$per_jaar) {
		return null;
	}
	$per_maand = array();
	$waar_op   = $opschoonbaar ? " AND ($opschoonbaar)" : '';
	foreach ((array) $wpdb->get_results("SELECT DATE_FORMAT($d, '%Y-%m') AS m, COUNT(*) AS n $van $waar_op GROUP BY m", ARRAY_A) as $r) {
		$per_maand[(string) $r['m']] = (int) $r['n'];
	}
	$uit    = array('perJaar' => $per_jaar, 'perMaand' => (object) $per_maand);
	$oudste = $wpdb->get_var("SELECT DATE(MIN($d)) $van");
	if ($oudste) {
		$uit['oudste'] = (string) $oudste;
	}
	if ($groep) {
		$form = array();
		foreach ((array) $wpdb->get_results("SELECT ($groep) AS g, DATE_FORMAT($d, '%Y-%m') AS m, COUNT(*) AS n, DATE(MIN($d)) AS o $van GROUP BY g, m", ARRAY_A) as $r) {
			$id = (string) $r['g'];
			if ($id === '' || !preg_match('/^[A-Za-z0-9_-]{1,64}$/', $id)) {
				$id = 'onbekend';
			}
			if (!isset($form[$id])) {
				if (count($form) >= QBICLE_MAX_FORMULIEREN) {
					continue;
				}
				$form[$id] = array('id' => $id, 'perMaand' => array(), 'oudste' => (string) $r['o']);
			}
			$form[$id]['perMaand'][(string) $r['m']] = (int) $r['n'];
			if ((string) $r['o'] < $form[$id]['oudste']) {
				$form[$id]['oudste'] = (string) $r['o'];
			}
		}
		$uit['formulieren'] = array_values($form);
	}
	return $uit;
}

/** Zet namen (en pagina's) bij de formulieren. $namen: id => array(naam, pagina). */
function qbicle_namen(?array $telling, array $namen, string $standaard = 'Formulier'): ?array {
	if (!$telling || empty($telling['formulieren'])) {
		return $telling;
	}
	foreach ($telling['formulieren'] as &$f) {
		$n            = $namen[$f['id']] ?? null;
		$f['naam']    = $n && $n[0] !== '' ? wp_strip_all_tags((string) $n[0]) : ($f['id'] === 'onbekend' ? 'Zonder formulier' : "$standaard {$f['id']}");
		if ($n && !empty($n[1])) {
			$f['pagina'] = wp_strip_all_tags((string) $n[1]);
		}
		$f['perMaand'] = (object) $f['perMaand'];
	}
	return $telling;
}

/** Titels uit een tabel: SELECT id, titel. Formuliertitels zijn instellingen van de beheerder, geen persoonsgegevens. */
function qbicle_titels(string $sql): array {
	global $wpdb;
	$uit = array();
	foreach ((array) $wpdb->get_results($sql, ARRAY_N) as $r) {
		$uit[(string) $r[0]] = array((string) $r[1], '');
	}
	return $uit;
}

/** WooCommerce-bewaarinstelling ({number, unit}) in maanden; null als die uit staat. */
function qbicle_woo_termijn(string $optie): ?int {
	$v = get_option($optie);
	if (!is_array($v) || empty($v['number'])) {
		return null;
	}
	$n    = (int) $v['number'];
	$per  = array('days' => 1 / 30, 'weeks' => 7 / 30, 'months' => 1, 'years' => 12);
	$unit = isset($v['unit']) ? (string) $v['unit'] : 'months';
	return max(1, (int) round($n * ($per[$unit] ?? 1)));
}

/** Gravity Forms: langste bewaartermijn als álle formulieren inzendingen verwijderen, anders null. */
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

/** Tabellen van WordPress zelf en van plug-ins die we hierboven al apart tellen of die geen persoonsgegevens bevatten. */
function qbicle_bekende_tabel(string $kaal): bool {
	$kern = array('users', 'usermeta', 'posts', 'postmeta', 'comments', 'commentmeta', 'options', 'terms', 'termmeta', 'term_taxonomy', 'term_relationships', 'links', 'wpml_mails');
	if (in_array($kaal, $kern, true)) {
		return true;
	}
	foreach (array('wc_', 'woocommerce_', 'actionscheduler_', 'wpforms_', 'gf_', 'rg_', 'e_', 'frm_', 'fluentform_', 'mailpoet_', 'newsletter', 'wpmailsmtp_', 'post_smtp_', 'yoast_', 'nf3_', 'redirection_', 'litespeed_') as $voor) {
		if (strpos($kaal, $voor) === 0) {
			return true;
		}
	}
	return false;
}

/**
 * Eigen tabellen met kolommen die op persoonsgegevens lijken (e-mail, naam, telefoon, adres, IP) en een datumkolom.
 * We lezen alleen tabel- en kolomnamen uit de databasestructuur, en tellen rijen. Plus tabellen die de webbouwer
 * zelf aanmeldt met de filter qbicle_persoonsgegevens_tabellen.
 */
function qbicle_eigen_tabellen(): ?array {
	global $wpdb;
	$p     = $wpdb->prefix;
	$soort = array('e-mail' => '/e[-_]?mail/i', 'naam' => '/(^|_)(naam|name|voornaam|achternaam|firstname|lastname)($|_)/i', 'telefoon' => '/(telefoon|phone|mobiel|mobile|^tel$)/i', 'adres' => '/(adres|address|postcode|zipcode|straat|street)/i', 'IP-adres' => '/(^|_)ip(_?address|_adres)?$/i');
	$rijen = $wpdb->get_results($wpdb->prepare(
		'SELECT TABLE_NAME AS t, COLUMN_NAME AS c, DATA_TYPE AS d FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = %s AND TABLE_NAME LIKE %s',
		DB_NAME,
		$wpdb->esc_like($p) . '%'
	), ARRAY_A);
	$tabellen = array();
	foreach ((array) $rijen as $r) {
		$kaal = substr((string) $r['t'], strlen($p));
		if (!qbicle_naam_ok((string) $r['t']) || !qbicle_naam_ok((string) $r['c'])) {
			continue;
		}
		$tabellen[$r['t']]['kaal']       = $kaal;
		$tabellen[$r['t']]['kolommen'][] = array((string) $r['c'], strtolower((string) $r['d']));
	}
	$aangemeld = array();
	foreach ((array) apply_filters('qbicle_persoonsgegevens_tabellen', array()) as $a) {
		if (is_array($a) && isset($a['tabel'], $a['datumkolom']) && isset($tabellen[$a['tabel']])) {
			$aangemeld[$a['tabel']] = $a;
		}
	}
	$formulieren = array();
	foreach ($tabellen as $tabel => $info) {
		$a = $aangemeld[$tabel] ?? null;
		if (!$a && qbicle_bekende_tabel($info['kaal'])) {
			continue;
		}
		$gevonden = array();
		$datum    = '';
		foreach ($info['kolommen'] as list($kolom, $type)) {
			foreach ($soort as $label => $re) {
				if (preg_match($re, $kolom)) {
					$gevonden[$label] = true;
				}
			}
			if (!$datum && in_array($type, array('datetime', 'timestamp', 'date'), true)) {
				$datum = $kolom;
			}
		}
		if ($a) {
			$datum = in_array($a['datumkolom'], array_column($info['kolommen'], 0), true) ? $a['datumkolom'] : '';
		} elseif (!$gevonden) {
			continue;
		}
		if (!$datum || count($formulieren) >= QBICLE_MAX_FORMULIEREN) {
			continue;
		}
		$t = qbicle_tel($tabel, $datum);
		if (!$t) {
			continue;
		}
		$f = array('id' => $info['kaal'], 'naam' => $a && !empty($a['naam']) ? wp_strip_all_tags((string) $a['naam']) : $tabel, 'perMaand' => $t['perMaand']);
		$f['pagina'] = ($a ? 'aangemeld door je webbouwer' : 'gevonden in de database') . ($gevonden ? ' · kolommen: ' . implode(', ', array_keys($gevonden)) : '');
		if (!empty($t['oudste'])) {
			$f['oudste'] = $t['oudste'];
		}
		$formulieren[] = $f;
	}
	if (!$formulieren) {
		return null;
	}
	$per_jaar = array();
	foreach ($formulieren as $f) {
		foreach ((array) $f['perMaand'] as $m => $n) {
			$j            = substr((string) $m, 0, 4);
			$per_jaar[$j] = ($per_jaar[$j] ?? 0) + (int) $n;
		}
	}
	return array('perJaar' => $per_jaar, 'formulieren' => $formulieren);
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

	// Formulieren, per formulier uitgesplitst.
	$cf7 = "(SELECT tt.term_id FROM `{$p}term_relationships` tr JOIN `{$p}term_taxonomy` tt ON tt.term_taxonomy_id = tr.term_taxonomy_id WHERE tr.object_id = t.ID AND tt.taxonomy = 'flamingo_inbound_channel' AND tt.parent <> 0 LIMIT 1)";
	$fl  = qbicle_tel($p . 'posts', 'post_date_gmt', "post_type = 'flamingo_inbound'", false, $cf7);
	$voeg('flamingo', qbicle_namen($fl, $fl ? qbicle_titels("SELECT term_id, name FROM `{$p}terms`") : array()));

	$wf = qbicle_tel($p . 'wpforms_entries', 'date', '', false, 'form_id');
	$voeg('wpforms', qbicle_namen($wf, $wf ? qbicle_titels("SELECT ID, post_title FROM `{$p}posts` WHERE post_type = 'wpforms'") : array()));

	$gf = qbicle_tel($p . 'gf_entry', 'date_created', '', false, 'form_id');
	$voeg('gravityforms', qbicle_namen($gf, $gf && qbicle_tabel_bestaat($p . 'gf_form') ? qbicle_titels("SELECT id, title FROM `{$p}gf_form`") : array()), qbicle_gf_termijn());

	$el = qbicle_tel($p . 'e_submissions', 'created_at_gmt', '', false, 'element_id');
	$elnamen = array();
	if ($el) {
		foreach ((array) $wpdb->get_results("SELECT element_id, MAX(form_name) AS naam, MAX(post_id) AS post FROM `{$p}e_submissions` GROUP BY element_id", ARRAY_A) as $r) {
			$elnamen[(string) $r['element_id']] = array((string) $r['naam'], $r['post'] ? get_the_title((int) $r['post']) : '');
		}
	}
	$voeg('elementor', qbicle_namen($el, $elnamen));

	$nf = qbicle_tel($p . 'posts', 'post_date_gmt', "post_type = 'nf_sub'", false, "(SELECT meta_value FROM `{$p}postmeta` WHERE post_id = t.ID AND meta_key = '_form_id' LIMIT 1)");
	$voeg('ninjaforms', qbicle_namen($nf, $nf && qbicle_tabel_bestaat($p . 'nf3_forms') ? qbicle_titels("SELECT id, title FROM `{$p}nf3_forms`") : array()));

	$fm = qbicle_tel($p . 'frm_items', 'created_at', '', false, 'form_id');
	$voeg('formidable', qbicle_namen($fm, $fm && qbicle_tabel_bestaat($p . 'frm_forms') ? qbicle_titels("SELECT id, name FROM `{$p}frm_forms`") : array()));

	$ff = qbicle_tel($p . 'fluentform_submissions', 'created_at', '', false, 'form_id');
	$voeg('fluentforms', qbicle_namen($ff, $ff && qbicle_tabel_bestaat($p . 'fluentform_forms') ? qbicle_titels("SELECT id, title FROM `{$p}fluentform_forms`") : array()));

	// Eigen tabellen van de webbouwer of onbekende plug-ins.
	$voeg('eigen', qbicle_eigen_tabellen());

	// Maillogs: kopieën van verzonden mail, dus ook formulierinhoud.
	$voeg('wpmailsmtp', qbicle_tel($p . 'wpmailsmtp_emails_log', 'date_sent'));
	$voeg('postsmtp', qbicle_tel($p . 'post_smtp_logs', 'time', '', true) ?: qbicle_tel($p . 'posts', 'post_date_gmt', "post_type = 'postman_sent_mail'"));
	$voeg('wpmaillogging', qbicle_tel($p . 'wpml_mails', 'timestamp'));

	// Nieuwsbrief: alles tellen, maar alleen afgemelde, onbevestigde en onbestelbare adressen komen voor opschonen in aanmerking.
	$voeg('mailpoet', qbicle_tel($p . 'mailpoet_subscribers', 'created_at', "deleted_at IS NULL", false, '', "status IN ('unsubscribed', 'unconfirmed', 'bounced', 'inactive')"));
	$voeg('newsletter', qbicle_tel($p . 'newsletter', 'created', '', false, '', "status IN ('U', 'S', 'B')"));

	// WooCommerce: nieuwe bestellingentabel (HPOS) of de oude opslag als berichten. Anonimiseren, niet verwijderen.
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
