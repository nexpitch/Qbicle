-- Het actielogboek (wie pakte wat op, vinkte af of zette terug) is bewijs voor klant en IT-partner
-- (Erik 1-12-2026: "vanuit compliance een goede toevoeging"). Daarom alleen toevoegen:
-- geen losse wijzigingen of verwijderingen. Wel toegestaan via een cascade (diepte > 1): een
-- verwijderde gebruiker of partner wordt NULL, een verwijderde organisatie neemt haar log mee
-- (AVG-bewaartermijn). Opruimen na de bewaartermijn kan bewust met SET qbicle.log_opruimen = 'aan'.
CREATE FUNCTION action_task_log_alleen_toevoegen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' AND current_setting('qbicle.log_opruimen', true) = 'aan' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'action_task_log is alleen-toevoegen';
END $$;
CREATE TRIGGER action_task_log_bescherm BEFORE UPDATE OR DELETE ON action_task_log
  FOR EACH ROW EXECUTE FUNCTION action_task_log_alleen_toevoegen();

-- Partnerlogboek: snel alles van één partner op tijd.
CREATE INDEX action_task_log_partner_idx ON action_task_log (via_partner_org, at DESC) WHERE via_partner_org IS NOT NULL;
