-- Logboek: vaste volgorde. Regels met hetzelfde tijdstip (tot op de microseconde)
-- kregen een willekeurige volgorde omdat id een uuid is. Met een oplopend
-- volgnummer is "nieuwste eerst" altijd stabiel: eerst tijdstip, dan volgnummer.
ALTER TABLE action_task_log ADD COLUMN seq bigint GENERATED ALWAYS AS IDENTITY;
CREATE INDEX action_task_log_org_at_idx ON action_task_log (organization_id, at DESC, seq DESC);
