-- Proyección del odontograma mantenida por la base (docs/adr/0012). Cada
-- evento actualiza finding_state en la misma transacción en que se inserta,
-- escriba quien escriba (la API o la semilla): eventos y estado no pueden
-- quedar desincronizados. Corre con los permisos de quien inserta, así que
-- RLS aplica igual que a una escritura directa.
CREATE FUNCTION finding_event_project() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
  BEGIN
    IF NEW.op = 'record' THEN
      INSERT INTO finding_state (clinic_id, patient_id, tooth, surface, condition, status, last_event_id, updated_at)
      VALUES (NEW.clinic_id, NEW.patient_id, NEW.tooth, NEW.surface, NEW.condition, NEW.status, NEW.id, NEW.at)
      ON CONFLICT (patient_id, tooth, surface, condition)
      DO UPDATE SET status = EXCLUDED.status, last_event_id = EXCLUDED.last_event_id, updated_at = EXCLUDED.updated_at;
    ELSE
      DELETE FROM finding_state
      WHERE patient_id = NEW.patient_id AND tooth = NEW.tooth AND surface = NEW.surface AND condition = NEW.condition;
    END IF;
    RETURN NEW;
  END
  $$;

CREATE TRIGGER finding_event_projection
  AFTER INSERT ON finding_event
  FOR EACH ROW EXECUTE FUNCTION finding_event_project();
