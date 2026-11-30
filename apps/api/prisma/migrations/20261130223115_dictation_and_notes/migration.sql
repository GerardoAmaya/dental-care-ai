-- AlterTable
ALTER TABLE "finding_event" ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'manual';

-- CreateTable
CREATE TABLE "clinical_note" (
    "id" UUID NOT NULL,
    "clinic_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "from_draft" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clinical_note_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "clinical_note_patient_id_created_at_idx" ON "clinical_note"("patient_id", "created_at");

-- AddForeignKey
ALTER TABLE "clinical_note" ADD CONSTRAINT "clinical_note_visit_fkey" FOREIGN KEY ("visit_id", "clinic_id", "patient_id") REFERENCES "visit"("id", "clinic_id", "patient_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "clinical_note" ADD CONSTRAINT "clinical_note_author_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- ============================================================================
-- Dictado y nota clínica (fase 3).
-- ============================================================================

-- Origen de cada evento. Agregar la columna no dispara el trigger de solo
-- alta: no hay UPDATE de filas.
ALTER TABLE finding_event
  ADD CONSTRAINT finding_event_source CHECK (source IN ('manual', 'dictation'));

ALTER TABLE clinical_note
  ADD CONSTRAINT clinical_note_body CHECK (char_length(body) BETWEEN 1 AND 4000);

-- La nota es de solo alta, igual que los hallazgos: cada guardado es una
-- versión nueva y ninguna se cambia ni se borra, ni siquiera el dueño.
CREATE FUNCTION clinical_note_is_append_only() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
  BEGIN
    RAISE EXCEPTION 'clinical_note es de solo alta: % no está permitido', TG_OP;
  END;
  $$;

CREATE TRIGGER clinical_note_append_only
  BEFORE UPDATE OR DELETE ON clinical_note
  FOR EACH ROW EXECUTE FUNCTION clinical_note_is_append_only();

ALTER TABLE clinical_note ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_note FORCE ROW LEVEL SECURITY;
CREATE POLICY clinical_note_isolation ON clinical_note
  USING (clinic_id = app_current_clinic()) WITH CHECK (clinic_id = app_current_clinic());

GRANT SELECT, INSERT ON clinical_note TO dental_app;
