-- Shodan-koppeling: passieve waarnemingen over IP-adressen van de klant (docs/shodan.md, 1-12-2026).
-- Achter feature-vlag QBICLE_SHODAN (standaard uit).
--
-- We vragen alleen adressen op waarvan de klant beheer heeft aangetoond (sterk bevestigd
-- domein + bevestiging + één bewijs). Resultaten bewaren we zelf, omdat de Shodan-API maar
-- 90 dagen terugkijkt: zo houden we historie en zien we wat er veranderd is.

CREATE TABLE shodan_adres (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  adres                 inet NOT NULL,
  soort                 text NOT NULL CHECK (soort IN ('eigen', 'cloud', 'hosting', 'cdn', 'provider', 'onbekend')),
  partij                text,
  regel                 text NOT NULL CHECK (regel IN ('uitsluiten', 'bevestiging', 'bewijs')),
  -- Wat RIPE/RDAP en reverse DNS zeiden bij het toevoegen.
  bron                  jsonb NOT NULL DEFAULT '{}',
  -- "Deze adressen zijn van ons of beheren wij", door wie en wanneer.
  klant_bevestigd_door  uuid REFERENCES app_user(id) ON DELETE SET NULL,
  klant_bevestigd_at    timestamptz,
  -- Cloud/hosting/aansluiting: "vast adres dat alleen wij gebruiken".
  eigen_adres_bevestigd boolean NOT NULL DEFAULT false,
  bewijs_code           text NOT NULL,
  bewijs_methode        text CHECK (bewijs_methode IN ('dns', 'ptr', 'ripe-domein', 'webbestand')),
  bewijs_at             timestamptz,
  bewijs_detail         jsonb,
  frequentie            text NOT NULL DEFAULT 'wekelijks' CHECK (frequentie IN ('dagelijks', 'wekelijks')),
  volgende_op           timestamptz NOT NULL DEFAULT now(),
  laatst_opgehaald_at   timestamptz,
  laatste_fout          text,
  created_by            uuid REFERENCES app_user(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, adres)
);
CREATE INDEX shodan_adres_volgende_idx ON shodan_adres (volgende_op) WHERE regel <> 'uitsluiten';

-- Eén regel per verandering. Is er niets veranderd, dan schuift alleen laatst_bevestigd_at op.
CREATE TABLE shodan_waarneming (
  id                    bigserial PRIMARY KEY,
  adres_id              uuid NOT NULL REFERENCES shodan_adres(id) ON DELETE CASCADE,
  organization_id       uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  bron                  text NOT NULL CHECK (bron IN ('shodan', 'internetdb')),
  vingerafdruk          text NOT NULL,
  gegevens              jsonb NOT NULL,
  -- Verschil met de vorige waarneming (nieuw, verdwenen, gewijzigd) en één zin erover.
  verschil              jsonb,
  verschil_zin          text,
  opgehaald_at          timestamptz NOT NULL DEFAULT now(),
  laatst_bevestigd_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shodan_waarneming_adres_idx ON shodan_waarneming (adres_id, id DESC);
CREATE INDEX shodan_waarneming_org_idx ON shodan_waarneming (organization_id, opgehaald_at DESC);

-- Teller van verzoeken aan Shodan per dag (voor de cockpit en om de limiet te bewaken).
CREATE TABLE shodan_verzoek_dag (
  dag                   date NOT NULL,
  soort                 text NOT NULL CHECK (soort IN ('host', 'internetdb', 'api-info')),
  ok                    integer NOT NULL DEFAULT 0,
  fout                  integer NOT NULL DEFAULT 0,
  PRIMARY KEY (dag, soort)
);

-- Laatste stand van het Shodan-abonnement (GET /api-info). Eén rij.
CREATE TABLE shodan_api_stand (
  id                    smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  gegevens              jsonb NOT NULL,
  opgehaald_at          timestamptz NOT NULL DEFAULT now()
);

-- Waarschuwingen bij het naderen van de IP-limiet: hooguit één per niveau per dag.
CREATE TABLE shodan_limiet_melding (
  dag                   date NOT NULL,
  niveau                text NOT NULL CHECK (niveau IN ('geel', 'rood', 'vol')),
  in_gebruik            integer NOT NULL,
  limiet                integer NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dag, niveau)
);
