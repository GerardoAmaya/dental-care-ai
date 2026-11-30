-- CreateEnum
CREATE TYPE "FindingOpKind" AS ENUM ('record', 'remove');

-- CreateTable
CREATE TABLE "visit" (
    "id" UUID NOT NULL,
    "clinic_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "dentist_id" UUID NOT NULL,
    "visited_on" DATE NOT NULL DEFAULT CURRENT_DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finding_event" (
    "id" BIGSERIAL NOT NULL,
    "clinic_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "op" "FindingOpKind" NOT NULL,
    "tooth" INTEGER NOT NULL,
    "surface" TEXT NOT NULL DEFAULT '',
    "condition" TEXT NOT NULL,
    "status" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finding_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finding_state" (
    "clinic_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "tooth" INTEGER NOT NULL,
    "surface" TEXT NOT NULL DEFAULT '',
    "condition" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "last_event_id" BIGINT NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finding_state_pkey" PRIMARY KEY ("patient_id","tooth","surface","condition")
);

-- CreateTable
CREATE TABLE "price" (
    "clinic_id" UUID NOT NULL,
    "treatment" TEXT NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_pkey" PRIMARY KEY ("clinic_id","treatment")
);

-- CreateIndex
CREATE INDEX "visit_patient_id_visited_on_idx" ON "visit"("patient_id", "visited_on");

-- CreateIndex
CREATE INDEX "finding_event_patient_id_id_idx" ON "finding_event"("patient_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "finding_event_batch_id_seq_key" ON "finding_event"("batch_id", "seq");

-- AddForeignKey
ALTER TABLE "finding_event" ADD CONSTRAINT "finding_event_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "visit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================
-- Núcleo clínico: integridad entre clínicas, dominio, inmutabilidad, RLS y
-- permisos (docs/adr/0002, 0003, 0012 y 0013). Escrito a mano.
-- ============================================================================

-- Llaves compuestas con clinic_id: la base impide que una visita, un evento o
-- un estado de una clínica apunte a un paciente o una visita de otra.
ALTER TABLE patient ADD CONSTRAINT patient_id_clinic_key UNIQUE (id, clinic_id);
ALTER TABLE visit ADD CONSTRAINT visit_id_clinic_patient_key UNIQUE (id, clinic_id, patient_id);

ALTER TABLE visit
  ADD CONSTRAINT visit_patient_fkey FOREIGN KEY (patient_id, clinic_id) REFERENCES patient (id, clinic_id),
  ADD CONSTRAINT visit_dentist_fkey FOREIGN KEY (dentist_id) REFERENCES "user" (id);

ALTER TABLE finding_event DROP CONSTRAINT IF EXISTS finding_event_visit_id_fkey;
ALTER TABLE finding_event
  ADD CONSTRAINT finding_event_visit_fkey FOREIGN KEY (visit_id, clinic_id, patient_id) REFERENCES visit (id, clinic_id, patient_id),
  ADD CONSTRAINT finding_event_author_fkey FOREIGN KEY (author_id) REFERENCES "user" (id);

ALTER TABLE finding_state
  ADD CONSTRAINT finding_state_patient_fkey FOREIGN KEY (patient_id, clinic_id) REFERENCES patient (id, clinic_id);

ALTER TABLE price ADD CONSTRAINT price_clinic_fkey FOREIGN KEY (clinic_id) REFERENCES clinic (id);

-- Dominio: piezas FDI 11 a 48, superficies y condiciones del catálogo de
-- packages/shared, superficie solo en las condiciones de superficie.
CREATE FUNCTION valid_finding(p_tooth int, p_surface text, p_condition text) RETURNS boolean
  LANGUAGE sql IMMUTABLE
  AS $$
    SELECT p_tooth / 10 BETWEEN 1 AND 4 AND p_tooth % 10 BETWEEN 1 AND 8
      AND (
        (p_condition IN ('caries', 'resin', 'sealant') AND p_surface IN ('occlusal', 'mesial', 'distal', 'buccal', 'lingual'))
        OR (p_condition IN ('root_canal', 'crown', 'extraction', 'missing', 'implant') AND p_surface = '')
      )
  $$;

ALTER TABLE finding_event
  ADD CONSTRAINT finding_event_valid CHECK (valid_finding(tooth, surface, condition)),
  ADD CONSTRAINT finding_event_status CHECK (
    (op = 'record' AND status IN ('diagnosis', 'planned', 'done', 'existing'))
    OR (op = 'remove' AND status IS NULL)
  ),
  ADD CONSTRAINT finding_event_seq CHECK (seq >= 0);

ALTER TABLE finding_state
  ADD CONSTRAINT finding_state_valid CHECK (valid_finding(tooth, surface, condition)),
  ADD CONSTRAINT finding_state_status CHECK (status IN ('diagnosis', 'planned', 'done', 'existing'));

ALTER TABLE price
  ADD CONSTRAINT price_treatment CHECK (treatment IN ('resin', 'sealant', 'root_canal', 'crown', 'extraction', 'implant')),
  ADD CONSTRAINT price_cents CHECK (price_cents BETWEEN 0 AND 10000000);

-- Los eventos son el expediente: nadie los cambia ni los borra, ni siquiera el
-- dueño de la tabla (los permisos ya se lo impiden a la API; esto es la
-- segunda barrera). TRUNCATE, que solo usa la semilla local, no dispara esto.
CREATE FUNCTION finding_event_is_append_only() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
  BEGIN
    RAISE EXCEPTION 'finding_event es de solo alta: % no está permitido', TG_OP;
  END
  $$;

CREATE TRIGGER finding_event_append_only
  BEFORE UPDATE OR DELETE ON finding_event
  FOR EACH ROW EXECUTE FUNCTION finding_event_is_append_only();

-- RLS forzado, mismo patrón que las tablas de la fase 0.
ALTER TABLE visit ENABLE ROW LEVEL SECURITY;
ALTER TABLE visit FORCE ROW LEVEL SECURITY;
CREATE POLICY visit_isolation ON visit
  USING (clinic_id = app_current_clinic()) WITH CHECK (clinic_id = app_current_clinic());

ALTER TABLE finding_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE finding_event FORCE ROW LEVEL SECURITY;
CREATE POLICY finding_event_isolation ON finding_event
  USING (clinic_id = app_current_clinic()) WITH CHECK (clinic_id = app_current_clinic());

ALTER TABLE finding_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE finding_state FORCE ROW LEVEL SECURITY;
CREATE POLICY finding_state_isolation ON finding_state
  USING (clinic_id = app_current_clinic()) WITH CHECK (clinic_id = app_current_clinic());

ALTER TABLE price ENABLE ROW LEVEL SECURITY;
ALTER TABLE price FORCE ROW LEVEL SECURITY;
CREATE POLICY price_isolation ON price
  USING (clinic_id = app_current_clinic()) WITH CHECK (clinic_id = app_current_clinic());

-- Permisos mínimos. finding_state admite DELETE porque es un caché: quitar un
-- hallazgo borra su fila de la proyección, y la historia queda en los eventos.
GRANT SELECT, INSERT ON visit TO dental_app;
GRANT SELECT, INSERT ON finding_event TO dental_app;
GRANT USAGE ON SEQUENCE finding_event_id_seq TO dental_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON finding_state TO dental_app;
GRANT SELECT, INSERT, UPDATE ON price TO dental_app;

-- Nombres de las personas de la clínica actual (autor de cada evento, dentista
-- de cada visita). La API no puede leer la tabla user; esta función devuelve
-- solo id y nombre, y solo de la clínica fijada en la transacción.
CREATE FUNCTION app_auth.clinic_member_names()
  RETURNS TABLE (user_id uuid, name text)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, public
  AS $$
    SELECT u.id, u.name FROM "user" u WHERE u.clinic_id = app_current_clinic()
  $$;
REVOKE ALL ON FUNCTION app_auth.clinic_member_names() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_auth.clinic_member_names() TO dental_app;
