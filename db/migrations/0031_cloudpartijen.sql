-- Cloud-, hosting- en opslagpartijen die een organisatie gebruikt (bij "Cloud, servers en opslag").
-- Een partij uit de catalogus (config/cloud-partijen.json, partij_id) of een eigen naam
-- ("Anders, namelijk ..."). Zonder API-koppeling is de status in de app "niet gecontroleerd".
-- Nummer 0031: 0023 t/m 0030 zijn (mogelijk) in gebruik op andere branches.

CREATE TABLE cloud_partij (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  partij_id        text CHECK (partij_id ~ '^[a-z0-9-]{2,40}$'),
  eigen_naam       text CHECK (char_length(eigen_naam) BETWEEN 1 AND 120),
  soort            text NOT NULL CHECK (soort IN ('cloud', 'datacenter', 'hosting', 'opslag', 'nas', 'cdn')),
  waarvoor         text CHECK (char_length(waarvoor) <= 200),
  bron             text NOT NULL DEFAULT 'handmatig' CHECK (bron IN ('handmatig', 'herkend')),
  bewijs           text CHECK (char_length(bewijs) <= 500),
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid REFERENCES app_user(id) ON DELETE SET NULL,
  CHECK ((partij_id IS NULL) <> (eigen_naam IS NULL))
);
CREATE UNIQUE INDEX cloud_partij_catalogus_uniek ON cloud_partij (organization_id, partij_id) WHERE partij_id IS NOT NULL;
CREATE UNIQUE INDEX cloud_partij_eigen_uniek ON cloud_partij (organization_id, lower(eigen_naam)) WHERE eigen_naam IS NOT NULL;

-- Een herkende partij die de klant met "Hoort niet bij ons" heeft weggeklikt, stellen we niet opnieuw voor.
CREATE TABLE cloud_partij_afgewezen (
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  partij_id        text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, partij_id)
);
