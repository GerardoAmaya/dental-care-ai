-- CreateTable
CREATE TABLE "plan_stage" (
    "id" UUID NOT NULL,
    "clinic_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'proposed',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_stage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_item" (
    "id" UUID NOT NULL,
    "clinic_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "stage_id" UUID NOT NULL,
    "tooth" INTEGER NOT NULL,
    "surface" TEXT NOT NULL DEFAULT '',
    "condition" TEXT NOT NULL,
    "treatment" TEXT NOT NULL,
    "price_cents" INTEGER NOT NULL,

    CONSTRAINT "plan_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent" (
    "id" UUID NOT NULL,
    "clinic_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "stage_id" UUID NOT NULL,
    "signer_name" TEXT NOT NULL,
    "signed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip" TEXT,
    "pdf" BYTEA NOT NULL,
    "pdf_sha256" TEXT NOT NULL,

    CONSTRAINT "consent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment" (
    "id" UUID NOT NULL,
    "clinic_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "stage_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_ref" TEXT,
    "amount_cents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "plan_stage_patient_id_position_idx" ON "plan_stage"("patient_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "plan_stage_id_clinic_patient_key" ON "plan_stage"("id", "clinic_id", "patient_id");

-- CreateIndex
CREATE INDEX "plan_item_stage_id_idx" ON "plan_item"("stage_id");

-- CreateIndex
CREATE UNIQUE INDEX "consent_stage_id_key" ON "consent"("stage_id");

-- CreateIndex
CREATE UNIQUE INDEX "consent_stage_clinic_patient_key" ON "consent"("stage_id", "clinic_id", "patient_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_provider_ref_key" ON "payment"("provider_ref");

-- CreateIndex
CREATE UNIQUE INDEX "payment_idempotency_key_key" ON "payment"("idempotency_key");

-- CreateIndex
CREATE INDEX "payment_stage_id_idx" ON "payment"("stage_id");

-- AddForeignKey
ALTER TABLE "plan_stage" ADD CONSTRAINT "plan_stage_patient_fkey" FOREIGN KEY ("patient_id", "clinic_id") REFERENCES "patient"("id", "clinic_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "plan_stage" ADD CONSTRAINT "plan_stage_created_by_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "plan_item" ADD CONSTRAINT "plan_item_stage_fkey" FOREIGN KEY ("stage_id", "clinic_id", "patient_id") REFERENCES "plan_stage"("id", "clinic_id", "patient_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "consent" ADD CONSTRAINT "consent_stage_fkey" FOREIGN KEY ("stage_id", "clinic_id", "patient_id") REFERENCES "plan_stage"("id", "clinic_id", "patient_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_stage_fkey" FOREIGN KEY ("stage_id", "clinic_id", "patient_id") REFERENCES "plan_stage"("id", "clinic_id", "patient_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ============================================================================
-- Etapas, consentimiento y pago (fase 4): dominio, solo alta, RLS y permisos.
-- ============================================================================

ALTER TABLE plan_stage
  ADD CONSTRAINT plan_stage_name CHECK (char_length(name) BETWEEN 1 AND 60),
  ADD CONSTRAINT plan_stage_position CHECK (position BETWEEN 0 AND 20),
  ADD CONSTRAINT plan_stage_status CHECK (status IN ('proposed', 'accepted', 'paid', 'withdrawn'));

ALTER TABLE plan_item
  ADD CONSTRAINT plan_item_valid CHECK (valid_finding(tooth, surface, condition)),
  ADD CONSTRAINT plan_item_treatment CHECK (treatment IN ('resin', 'sealant', 'root_canal', 'crown', 'extraction', 'implant')),
  ADD CONSTRAINT plan_item_price CHECK (price_cents BETWEEN 0 AND 10000000);

ALTER TABLE consent
  ADD CONSTRAINT consent_signer CHECK (char_length(signer_name) BETWEEN 2 AND 120),
  ADD CONSTRAINT consent_sha256 CHECK (pdf_sha256 ~ '^[0-9a-f]{64}$');

ALTER TABLE payment
  ADD CONSTRAINT payment_provider CHECK (provider IN ('stripe', 'fake')),
  ADD CONSTRAINT payment_status CHECK (status IN ('pending', 'succeeded', 'failed', 'expired')),
  ADD CONSTRAINT payment_amount CHECK (amount_cents > 0);

-- Una etapa se cobra una sola vez, aunque lleguen dos webhooks o dos intentos.
CREATE UNIQUE INDEX payment_one_success_per_stage ON payment (stage_id) WHERE status = 'succeeded';

-- Las etapas cambian solo de estado, y en un sentido: lo firmado no vuelve a
-- propuesto y lo pagado no vuelve atrás. El resto de la fila no se toca.
CREATE FUNCTION plan_stage_transition() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
  BEGIN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'plan_stage no se borra';
    END IF;
    IF (NEW.id, NEW.clinic_id, NEW.patient_id, NEW.name, NEW.position, NEW.created_by_id, NEW.created_at)
       IS DISTINCT FROM (OLD.id, OLD.clinic_id, OLD.patient_id, OLD.name, OLD.position, OLD.created_by_id, OLD.created_at) THEN
      RAISE EXCEPTION 'plan_stage: solo cambia el estado';
    END IF;
    IF NOT (
      NEW.status = OLD.status
      OR (OLD.status = 'proposed' AND NEW.status IN ('accepted', 'withdrawn'))
      OR (OLD.status = 'accepted' AND NEW.status = 'paid')
    ) THEN
      RAISE EXCEPTION 'plan_stage: transición % -> % no permitida', OLD.status, NEW.status;
    END IF;
    RETURN NEW;
  END;
  $$;

CREATE TRIGGER plan_stage_transition
  BEFORE UPDATE OR DELETE ON plan_stage
  FOR EACH ROW EXECUTE FUNCTION plan_stage_transition();

-- Ítems y consentimientos: solo alta, ni siquiera el dueño los cambia.
CREATE FUNCTION phase4_append_only() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
  BEGIN
    RAISE EXCEPTION '% es de solo alta: % no está permitido', TG_TABLE_NAME, TG_OP;
  END;
  $$;

CREATE TRIGGER plan_item_append_only BEFORE UPDATE OR DELETE ON plan_item
  FOR EACH ROW EXECUTE FUNCTION phase4_append_only();
CREATE TRIGGER consent_append_only BEFORE UPDATE OR DELETE ON consent
  FOR EACH ROW EXECUTE FUNCTION phase4_append_only();

-- Referencia del proveedor de pago presentada por un webhook verificado. Sin
-- valor, NULL: la segunda condición de la política no deja pasar nada.
CREATE FUNCTION app_current_payment_ref() RETURNS text
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.payment_ref', true), '') $$;

ALTER TABLE plan_stage ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_stage FORCE ROW LEVEL SECURITY;
CREATE POLICY plan_stage_isolation ON plan_stage
  USING (clinic_id = app_current_clinic()) WITH CHECK (clinic_id = app_current_clinic());

ALTER TABLE plan_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_item FORCE ROW LEVEL SECURITY;
CREATE POLICY plan_item_isolation ON plan_item
  USING (clinic_id = app_current_clinic()) WITH CHECK (clinic_id = app_current_clinic());

ALTER TABLE consent ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent FORCE ROW LEVEL SECURITY;
CREATE POLICY consent_isolation ON consent
  USING (clinic_id = app_current_clinic()) WITH CHECK (clinic_id = app_current_clinic());

-- Un webhook de Stripe llega sin clínica: ve solo el pago cuya referencia
-- trae (ya verificada la firma). Desde ahí la API fija app.clinic_id.
ALTER TABLE payment ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_access ON payment
  USING (clinic_id = app_current_clinic() OR provider_ref = app_current_payment_ref())
  WITH CHECK (clinic_id = app_current_clinic() OR provider_ref = app_current_payment_ref());

GRANT SELECT, INSERT, UPDATE ON plan_stage TO dental_app;
GRANT SELECT, INSERT ON plan_item TO dental_app;
GRANT SELECT, INSERT ON consent TO dental_app;
GRANT SELECT, INSERT, UPDATE ON payment TO dental_app;
