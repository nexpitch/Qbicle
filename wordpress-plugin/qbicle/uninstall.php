<?php
// Verwijdert alles wat de Qbicle-plug-in heeft opgeslagen: de sleutel, de status en de dagelijkse taak.
if (!defined('WP_UNINSTALL_PLUGIN')) {
	exit;
}
delete_option('qbicle_sleutel');
delete_option('qbicle_status');
delete_option('qbicle_botbezoeken');
wp_clear_scheduled_hook('qbicle_dagelijks');
delete_transient('qbicle_signalen');
