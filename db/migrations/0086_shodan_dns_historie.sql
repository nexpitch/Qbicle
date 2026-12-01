-- Shodan: subdomeinen via Shodan DNS en historie per adres (Erik, 1-12-2026), allebei achter een
-- eigen vlag (QBICLE_SHODAN_DNS, QBICLE_SHODAN_HISTORIE). Plus een teller voor de querycredits
-- (Freelancer: 10.000 per maand) met dezelfde waarschuwing als de IP-limiet.

ALTER TABLE shodan_verzoek_dag DROP CONSTRAINT IF EXISTS shodan_verzoek_dag_soort_check;
ALTER TABLE shodan_verzoek_dag ADD CONSTRAINT shodan_verzoek_dag_soort_check
  CHECK (soort IN ('host', 'internetdb', 'api-info', 'dns', 'historie'));

-- Historie per gevolgd adres: eenmalig opgehaald, daarna houden we de historie zelf bij
-- (shodan_waarneming). Alleen een samenvatting per poort, nooit de ruwe banners.
ALTER TABLE shodan_adres ADD COLUMN IF NOT EXISTS historie jsonb;
ALTER TABLE shodan_adres ADD COLUMN IF NOT EXISTS historie_opgehaald_at timestamptz;

-- Subdomeinen uit Shodan DNS per bevestigd domein: hooguit één querycredit per domein per week.
CREATE TABLE IF NOT EXISTS shodan_dns_domein (
  domein         text PRIMARY KEY CHECK (domein = lower(domein) AND char_length(domein) <= 253),
  namen          text[] NOT NULL DEFAULT '{}',
  meer           boolean NOT NULL DEFAULT false,
  opgehaald_at   timestamptz NOT NULL DEFAULT now()
);

-- Waarschuwingen: nu voor IP-adressen én querycredits.
ALTER TABLE shodan_limiet_melding ADD COLUMN IF NOT EXISTS soort text NOT NULL DEFAULT 'ip' CHECK (soort IN ('ip', 'credits'));
ALTER TABLE shodan_limiet_melding DROP CONSTRAINT IF EXISTS shodan_limiet_melding_pkey;
ALTER TABLE shodan_limiet_melding ADD PRIMARY KEY (dag, soort, niveau);
