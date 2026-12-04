import type { Queryable } from './db.ts';
import { many } from './db.ts';

/** Wie doet iets: een ingelogde gebruiker of het systeem zelf (bijv. de worker). */
export interface Actor {
  userId: string | null;
  email?: string;
  ip?: string | null;
  userAgent?: string | null;
  /** 'medewerker' voor acties vanuit de interne cockpit (standaard: gebruiker). */
  kind?: 'gebruiker' | 'medewerker';
}

export const SYSTEM_ACTOR: Actor = { userId: null };

export type AuditAction =
  | 'wordpress.koppelcode_gemaakt'
  | 'wordpress.gekoppeld'
  | 'wordpress.ingetrokken'
  | 'wordpress.bewaartermijnen_gewijzigd'
  | 'connector.netwerk_toegevoegd'
  | 'connector.koppelcode_gemaakt'
  | 'connector.gekoppeld'
  | 'connector.verwijderd'
  | 'connector.scanopdracht_gegeven'
  | 'connector.scanopdracht_ingetrokken'
  | 'auth.inloglink_aangevraagd'
  | 'auth.ingelogd'
  | 'auth.account_gekoppeld'
  | 'auth.adres_niet_bevestigd'
  | 'voorwaarden.geaccepteerd'
  | 'auth.uitgelogd'
  | 'auth.account_aangemaakt'
  | 'org.aangemaakt'
  | 'org.gewijzigd'
  | 'org.verwijderd'
  | 'lid.rol_gewijzigd'
  | 'lid.verwijderd'
  | 'lid.geblokkeerd'
  | 'lid.gedeblokkeerd'
  | 'uitnodiging.verstuurd'
  | 'uitnodiging.geaccepteerd'
  | 'uitnodiging.ingetrokken'
  | 'partner.klant_aangemaakt'
  | 'partner.toegang_verleend'
  | 'partner.toegang_ingetrokken'
  | 'partner.bevestigd'
  | 'partner.gegevens_gewijzigd'
  | 'partner.iban_gewijzigd'
  | 'partner.voorwaarden_geaccepteerd'
  | 'partner.actie_bijgewerkt'
  | 'mfa.ingesteld'
  | 'mfa.gecontroleerd'
  | 'domein.toegevoegd'
  | 'domein.geverifieerd'
  | 'domein.verificatie_mislukt'
  | 'domein.verificatiemail_verstuurd'
  | 'domein.verificatie_vervallen'
  | 'domein.verwijderd'
  | 'domein.gewijzigd'
  | 'domein.verplaatst'
  | 'domein.suggestie_afgewezen'
  | 'domein.nagemaakt_beoordeeld'
  | 'domein.nagemaakt_herzien'
  | 'website.platform_opgegeven'
  | 'scan.aangevraagd'
  | 'scan.hercontrole'
  | 'dkim.selector'
  | 'registratie.aangevraagd'
  | 'registratie.afgerond'
  | 'gratis_check.uitgevoerd'
  | 'gratis_check.bewaard'
  | 'registratie.bestaande_organisatie'
  | 'abonnement.gestart'
  | 'proef.pakket_gekozen'
  | 'proef.betaalmethode_gevraagd'
  | 'proef.bevestiging_zonder_proef'
  | 'proef.herinnering_verstuurd'
  | 'abonnement.gewijzigd'
  | 'abonnement.opgezegd'
  | 'abonnement.geactiveerd'
  | 'betaling.aangemaakt'
  | 'betaling.status'
  | 'betaling.teruggeboekt'
  | 'factuur.uitgegeven'
  | 'factuurgegevens.gewijzigd'
  | 'btw.gecontroleerd'
  | 'contactpersoon.gewijzigd'
  | 'herinneringen.gewijzigd'
  | 'startgids.stap'
  | 'contactpersoon.verwijderd'
  | 'mandaat.afgegeven'
  | 'mandaat.ingetrokken'
  | 'mandaat.vervangen'
  | 'betaalwijze.factuur_aangevraagd'
  | 'betaalwijze.terug_naar_incasso'
  | 'audit_opdracht.aangemaakt'
  | 'asset.kritiek_gezet'
  | 'systeem.toegevoegd'
  | 'systeem.gewijzigd'
  | 'systeem.verwijderd'
  | 'actie.bijgewerkt'
  | 'cloudpartij.toegevoegd'
  | 'cloudpartij.verwijderd'
  | 'cloudpartij.afgewezen'
  // Qbicle Assistent (packages/assistent): vraag, uitleg, naar support, instellingen.
  | `assistent.${string}`
  | 'koppeling.beta_toestemming'
  | 'koppeling.beta_ingetrokken'
  | 'koppeling.apps_toegang_toestemming'
  | 'koppeling.apps_toegang_gelezen'
  | 'koppeling.apps_toegang_gestopt'
  | 'bewaking.beoordeeld'
  | 'datalek.afgehandeld'
  | 'datalek.instelling'
  | 'datalek.aangevraagd'
  | 'datalek.adres_toegevoegd'
  | 'datalek.adres_bevestigd'
  | 'datalek.adres_verwijderd'
  | 'dmarc.afzender_beoordeeld'
  | 'ontvangst.adres_vernieuwd'
  | 'stand.opgegeven'
  | 'stand.gedownload'
  | 'meldkanaal.toegevoegd'
  | 'meldkanaal.verwijderd'
  | 'meldkanaal.gewijzigd'
  | 'meldkanaal.getest'
  | 'meldkanaal.bevestigd'
  | 'meldkanaal.afgemeld'
  | 'websitemelding.gewijzigd'
  | 'websitemelding.getest'
  | 'websitemelding.contact_bevestigd'
  | 'websitemelding.contact_afgemeld'
  | 'integratie.interesse'
  | 'scanopdracht.getekend'
  | 'scanopdracht.ingetrokken'
  // Interne cockpit (apps/cockpit) en operationele onderdelen (packages/ops).
  // Poortscan met scanopdracht (achter feature-vlag).
  | `poortscan.${string}`
  | `shodan.${string}`
  | `aansluiting.${string}`
  | `cockpit.${string}`
  | `ops.${string}`
  | `deal.${string}`
  // Partnercommissie: factuur ingediend, goedgekeurd, afgewezen, betaald.
  | `commissie.${string}`
  // Offerte op maat (groepen en holdings): aangevraagd, bijgewerkt, verwijderd.
  | `offerte.${string}`;

export interface AuditEntry {
  organizationId: string | null;
  action: AuditAction;
  subject?: string | null;
  detail?: Record<string, unknown>;
}

export async function audit(q: Queryable, actor: Actor, entry: AuditEntry): Promise<void> {
  await q.query(
    `INSERT INTO audit_log (organization_id, actor, actor_user_id, action, subject, detail, ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      entry.organizationId,
      actor.kind === 'medewerker' && actor.userId
        ? `medewerker:${actor.userId}`
        : actor.userId
          ? `gebruiker:${actor.userId}`
          : 'systeem',
      actor.userId,
      entry.action,
      entry.subject ?? null,
      entry.detail ? JSON.stringify(entry.detail) : null,
      actor.ip ?? null,
    ],
  );
}

export interface AuditRow {
  id: string;
  at: Date;
  action: string;
  actor_user_id: string | null;
  actor_email: string | null;
  subject: string | null;
  detail: Record<string, unknown> | null;
}

export async function listAudit(
  q: Queryable,
  organizationId: string,
  opts: { before?: string; limit?: number } = {},
): Promise<AuditRow[]> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  return many<AuditRow>(
    q,
    `SELECT a.id::text, a.at, a.action, a.actor_user_id, u.email::text AS actor_email, a.subject, a.detail
       FROM audit_log a LEFT JOIN app_user u ON u.id = a.actor_user_id
      WHERE a.organization_id = $1 AND ($2::bigint IS NULL OR a.id < $2::bigint)
      ORDER BY a.id DESC LIMIT $3`,
    [organizationId, opts.before ?? null, limit],
  );
}
