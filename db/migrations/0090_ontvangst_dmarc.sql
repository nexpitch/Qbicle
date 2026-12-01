-- Ontvangstadres en Mail namens jou (DMARC), 1-12-2026.
--
-- Ontvangstadres: één adres per organisatie en dienst, <dienst>-<token>@rapport.qbicle.nl.
-- Gedeeld door Mail namens jou ('dmarc') en Back-up-bewijs ('backup'). Achter de vlag
-- QBICLE_ONTVANGST (standaard uit). We bewaren nooit de inhoud van een bericht: alleen dát
-- het binnenkwam (voor idempotentie en "laatst ontvangen"), 90 dagen.

CREATE TABLE ontvangst_adres (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id      uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  dienst               text NOT NULL CHECK (dienst IN ('dmarc', 'backup')),
  -- Geheim deel van het adres: 20 tekens [a-z0-9]. Nieuw token = oud adres werkt niet meer.
  token                text NOT NULL UNIQUE CHECK (token ~ '^[a-z0-9]{20}$'),
  actief               boolean NOT NULL DEFAULT true,
  aangemaakt_at        timestamptz NOT NULL DEFAULT now(),
  laatst_ontvangen_at  timestamptz,
  aantal_ontvangen     integer NOT NULL DEFAULT 0,
  UNIQUE (organization_id, dienst)
);

CREATE TABLE ontvangst_bericht (
  adres_id      uuid NOT NULL REFERENCES ontvangst_adres(id) ON DELETE CASCADE,
  -- Message-ID of hash: zelfde bericht twee keer (Brevo probeert opnieuw) = één keer verwerkt.
  bericht_id    text NOT NULL CHECK (char_length(bericht_id) BETWEEN 1 AND 300),
  ontvangen_at  timestamptz NOT NULL DEFAULT now(),
  status        text NOT NULL CHECK (status IN ('bezig', 'verwerkt', 'genegeerd', 'fout')),
  reden         text CHECK (char_length(reden) <= 300),
  PRIMARY KEY (adres_id, bericht_id)
);
CREATE INDEX ontvangst_bericht_tijd_idx ON ontvangst_bericht (ontvangen_at);

-- DMARC: alleen geaggregeerde rapporten (tellingen per verzendende server). Geen forensische
-- rapporten: die bevatten mailinhoud en persoonsgegevens en worden direct weggegooid.
CREATE TABLE dmarc_rapport (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  domain_id        uuid NOT NULL REFERENCES domain(id) ON DELETE CASCADE,
  -- Wie rapporteerde (google.com, Outlook.com, ...) en het eigen id van die rapporteur.
  rapporteur       text NOT NULL CHECK (char_length(rapporteur) BETWEEN 1 AND 200),
  rapport_id       text NOT NULL CHECK (char_length(rapport_id) BETWEEN 1 AND 200),
  begin_at         timestamptz NOT NULL,
  eind_at          timestamptz NOT NULL,
  -- Beleid zoals de rapporteur het zag (p, sp, pct).
  beleid_p         text CHECK (beleid_p IN ('none', 'quarantine', 'reject')),
  beleid_sp        text CHECK (beleid_sp IN ('none', 'quarantine', 'reject')),
  beleid_pct       smallint CHECK (beleid_pct BETWEEN 0 AND 100),
  ontvangen_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, rapporteur, rapport_id)
);
CREATE INDEX dmarc_rapport_domein_idx ON dmarc_rapport (domain_id, eind_at DESC);

-- Eén regel per verzendende server per rapport. IP-adressen van mailservers, geen ontvangers.
CREATE TABLE dmarc_rij (
  rapport_id       uuid NOT NULL REFERENCES dmarc_rapport(id) ON DELETE CASCADE,
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  domain_id        uuid NOT NULL REFERENCES domain(id) ON DELETE CASCADE,
  bron_ip          inet NOT NULL,
  ptr              text CHECK (char_length(ptr) <= 253),
  afzender         text NOT NULL CHECK (char_length(afzender) BETWEEN 1 AND 300),
  aantal           integer NOT NULL CHECK (aantal >= 0),
  geslaagd         boolean NOT NULL,
  dkim             text NOT NULL CHECK (dkim IN ('pass', 'fail')),
  spf              text NOT NULL CHECK (spf IN ('pass', 'fail')),
  behandeling      text NOT NULL CHECK (behandeling IN ('none', 'quarantine', 'reject')),
  van_domein       text NOT NULL CHECK (char_length(van_domein) <= 253),
  dkim_domeinen    text[] NOT NULL DEFAULT '{}',
  envelop_domein   text CHECK (char_length(envelop_domein) <= 253),
  eind_at          timestamptz NOT NULL
);
CREATE INDEX dmarc_rij_domein_idx ON dmarc_rij (domain_id, eind_at DESC);

-- Afzenders per domein: wat we herkenden en wat de klant zei ("van ons" / "niet van ons").
CREATE TABLE dmarc_afzender (
  domain_id        uuid NOT NULL REFERENCES domain(id) ON DELETE CASCADE,
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  sleutel          text NOT NULL CHECK (char_length(sleutel) BETWEEN 1 AND 300),
  naam             text NOT NULL CHECK (char_length(naam) BETWEEN 1 AND 300),
  soort            text NOT NULL CHECK (char_length(soort) <= 40),
  bekend           boolean NOT NULL,
  eerst_gezien     timestamptz NOT NULL DEFAULT now(),
  laatst_gezien    timestamptz NOT NULL DEFAULT now(),
  oordeel          text CHECK (oordeel IN ('van_ons', 'niet_van_ons')),
  oordeel_at       timestamptz,
  oordeel_door     uuid REFERENCES app_user(id) ON DELETE SET NULL,
  -- Melding "nieuwe onbekende afzender" verstuurd (één keer per afzender).
  gemeld_at        timestamptz,
  PRIMARY KEY (domain_id, sleutel)
);
CREATE INDEX dmarc_afzender_org_idx ON dmarc_afzender (organization_id, eerst_gezien DESC);
