-- Mail namens jou: van welke bekende ontvanger een rapport aantoonbaar kwam (4-12-2026).
--
-- Het ontvangstadres staat openbaar in het DMARC-record, dus iedereen kan rapporten sturen.
-- Alleen als de rapportmail een geldige DKIM-handtekening van een bekende ontvanger droeg
-- (Google, Microsoft; vast rapportadres en domein in packages/dmarc/src/rapporteurs.ts), zoals onze
-- ontvangende mailserver die controleerde, vullen we hier die ontvanger in. NULL = niet
-- gecontroleerd. Alleen gecontroleerde rapporten tellen voor "deze stap kan nu veilig".
ALTER TABLE dmarc_rapport
  ADD COLUMN gecontroleerd_door text CHECK (gecontroleerd_door ~ '^[a-z0-9-]{1,40}$');
