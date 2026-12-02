<?php
/**
 * Vindbaarheid voor zoekmachines (plug-in 0.4): alleen wat zeker is.
 *
 * - De WordPress-instelling "Zoekmachines ontmoedigen deze site te indexeren" (blog_public).
 * - Wanneer Googlebot, Bingbot en Applebot de site voor het laatst bezochten. Alleen echte bezoeken:
 *   we controleren het IP-adres met een omgekeerde DNS-lookup en weer terug, zoals Google, Microsoft
 *   en Apple zelf uitleggen. Een nagedane bot (alleen de naam in de User-Agent) telt niet.
 *   We bewaren alleen de naam van de bot en de datum; nooit IP-adressen of andere bezoekers.
 * - Of er een paginacache aan staat (WP_CACHE): dan komen bezoeken soms niet langs WordPress en zien we
 *   ze niet. Geen bezoek gezien is dus nooit "Google komt niet".
 */

if (!defined('ABSPATH')) {
	exit;
}

const QBICLE_OPTIE_BOTS = 'qbicle_botbezoeken';

/** Bot => toegestane eindes van de hostnaam (bron: documentatie van de aanbieder). */
function qbicle_bots(): array {
	return array(
		'Googlebot' => array('.googlebot.com', '.google.com', '.googleusercontent.com'),
		'Bingbot'   => array('.search.msn.com'),
		'Applebot'  => array('.applebot.apple.com'),
	);
}

/** Welke bekende bot zegt deze User-Agent te zijn? */
function qbicle_bot_uit_agent(string $agent): ?string {
	foreach (array_keys(qbicle_bots()) as $bot) {
		if (stripos($agent, $bot) !== false) {
			return $bot;
		}
	}
	return null;
}

/** Echt van deze bot? Omgekeerde DNS moet op een toegestane naam eindigen, en die naam weer naar hetzelfde IP wijzen. */
function qbicle_bot_echt(string $bot, string $ip, ?callable $omgekeerd = null, ?callable $vooruit = null): bool {
	$omgekeerd = $omgekeerd ?? 'gethostbyaddr';
	$vooruit   = $vooruit ?? 'qbicle_adressen_van';
	if (!filter_var($ip, FILTER_VALIDATE_IP)) {
		return false;
	}
	$naam = $omgekeerd($ip);
	if (!is_string($naam) || $naam === $ip) {
		return false;
	}
	$naam = strtolower(rtrim($naam, '.'));
	$past = false;
	foreach (qbicle_bots()[$bot] as $einde) {
		if (substr($naam, -strlen($einde)) === $einde) {
			$past = true;
		}
	}
	if (!$past) {
		return false;
	}
	$terug = (array) $vooruit($naam);
	$ipBin = inet_pton($ip);
	foreach ($terug as $t) {
		if (inet_pton((string) $t) === $ipBin) {
			return true;
		}
	}
	return false;
}

/** IPv4- en IPv6-adressen van een hostnaam. */
function qbicle_adressen_van(string $naam): array {
	$uit = (array) gethostbynamel($naam);
	$aaaa = function_exists('dns_get_record') ? dns_get_record($naam, DNS_AAAA) : array();
	foreach ((array) $aaaa as $r) {
		if (!empty($r['ipv6'])) {
			$uit[] = $r['ipv6'];
		}
	}
	return array_values(array_filter($uit, 'is_string'));
}

/**
 * Bij elk bezoek aan de voorkant: is het een bekende bot? Hooguit eens per uur per bot controleren
 * we het IP-adres (DNS kost even tijd); gewone bezoekers merken er niets van.
 */
function qbicle_noteer_bot(): void {
	if (is_admin() || wp_doing_cron() || (defined('REST_REQUEST') && REST_REQUEST)) {
		return;
	}
	$bot = qbicle_bot_uit_agent((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''));
	if ($bot === null) {
		return;
	}
	$bezoeken = (array) get_option(QBICLE_OPTIE_BOTS, array());
	$vorige   = isset($bezoeken[$bot]) ? strtotime((string) $bezoeken[$bot]) : 0;
	if ($vorige && time() - $vorige < HOUR_IN_SECONDS) {
		return;
	}
	// REMOTE_ADDR is het adres van de directe verbinding. Achter een proxy of CDN is dat de proxy;
	// dan lukt de controle niet en noteren we niets (eerlijk: niet gezien).
	if (!qbicle_bot_echt($bot, (string) ($_SERVER['REMOTE_ADDR'] ?? ''))) {
		return;
	}
	$bezoeken[$bot] = gmdate('c');
	update_option(QBICLE_OPTIE_BOTS, $bezoeken, false);
}
add_action('init', 'qbicle_noteer_bot');

function qbicle_sig_vindbaarheid(): array {
	$bezoeken = array();
	foreach ((array) get_option(QBICLE_OPTIE_BOTS, array()) as $bot => $wanneer) {
		if (isset(qbicle_bots()[$bot]) && strtotime((string) $wanneer)) {
			$bezoeken[$bot] = gmdate('c', strtotime((string) $wanneer));
		}
	}
	return array(
		'zoekmachinesToegestaan' => (string) get_option('blog_public', '1') !== '0',
		'botBezoeken'            => (object) $bezoeken,
		'paginacache'            => defined('WP_CACHE') && WP_CACHE,
	);
}
