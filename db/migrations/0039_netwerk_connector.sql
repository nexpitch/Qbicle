-- Qbicle Connector (Docker-versie, bèta achter de vlag QBICLE_CONNECTOR=aan; planning 1.0 of 1.1 beslist Erik).
--
-- Eén Connector per netwerk. Een beheerder maakt in Qbicle een netwerk aan en krijgt een koppelcode
-- (24 uur geldig, werkt één keer); de Connector ruilt die voor een eigen sleutel. Van code en sleutel
-- staat alleen de SHA-256-hash hier. Intrekken = ingetrokken_op zetten; de Connector kan dan niets meer sturen.
--
-- Het laatste overzicht (apparaten zonder MAC-adressen, zie packages/devices/src/connector-overzicht.ts)
-- staat als jsonb bij de Connector; ruwe metingen bewaren we niet.
--
-- Scanopdracht: een beheerder geeft toestemming om in dit netwerk actief te zoeken (elk adres één keer
-- aantikken, UPnP-beschrijving per apparaat; nooit poortscans of kwetsbaarheden uitproberen). Wie en wanneer
-- staat hier en in het auditlog; de Connector krijgt een door Qbicle ondertekende opdracht.
CREATE TABLE IF NOT EXISTS netwerk_connector (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id      uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  naam                 text NOT NULL CHECK (char_length(naam) BETWEEN 1 AND 80),
  code_hash            bytea UNIQUE,
  code_verloopt_op     timestamptz,
  sleutel_hash         bytea UNIQUE,
  gekoppeld_op         timestamptz,
  laatst_gezien        timestamptz,
  connector_versie     text CHECK (char_length(connector_versie) <= 40),
  subnet               text CHECK (char_length(subnet) <= 18),
  gateway_vingerafdruk text CHECK (char_length(gateway_vingerafdruk) <= 64),
  overzicht            jsonb,
  overzicht_op         timestamptz,
  scanopdracht_tot     timestamptz,
  scanopdracht_door    uuid REFERENCES app_user(id) ON DELETE SET NULL,
  scanopdracht_op      timestamptz,
  ingetrokken_op       timestamptz,
  created_by           uuid REFERENCES app_user(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS netwerk_connector_org_idx ON netwerk_connector (organization_id);
