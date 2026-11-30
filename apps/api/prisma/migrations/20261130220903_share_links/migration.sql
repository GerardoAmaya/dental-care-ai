-- CreateTable
CREATE TABLE "share_link" (
    "id" UUID NOT NULL,
    "clinic_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "failed_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "last_opened_at" TIMESTAMPTZ(3),

    CONSTRAINT "share_link_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "share_link_token_hash_key" ON "share_link"("token_hash");

-- CreateIndex
CREATE INDEX "share_link_patient_id_idx" ON "share_link"("patient_id");

-- AddForeignKey
ALTER TABLE "share_link" ADD CONSTRAINT "share_link_patient_fkey" FOREIGN KEY ("patient_id", "clinic_id") REFERENCES "patient"("id", "clinic_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "share_link" ADD CONSTRAINT "share_link_created_by_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ============================================================================
-- Link del paciente: dominio, RLS y acceso sin sesión de clínica (fase 2).
-- ============================================================================

ALTER TABLE share_link
  ADD CONSTRAINT share_link_token_hash CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT share_link_expiry CHECK (expires_at > created_at),
  ADD CONSTRAINT share_link_attempts CHECK (failed_attempts >= 0);

-- Hash del token presentado por el paciente en esta transacción. Sin valor,
-- NULL: la segunda condición de la política no deja pasar nada.
CREATE FUNCTION app_current_share_token() RETURNS text
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.share_token_hash', true), '') $$;

-- Una fila es visible para su clínica, o para quien presenta su token. Así el
-- paciente, sin sesión de clínica, ve solo su propio link: sin funciones que
-- salten RLS. Desde ahí la API fija app.clinic_id para el resto de la lectura.
ALTER TABLE share_link ENABLE ROW LEVEL SECURITY;
ALTER TABLE share_link FORCE ROW LEVEL SECURITY;
CREATE POLICY share_link_access ON share_link
  USING (clinic_id = app_current_clinic() OR token_hash = app_current_share_token())
  WITH CHECK (clinic_id = app_current_clinic() OR token_hash = app_current_share_token());

-- Crear, leer y actualizar (revocar, contar intentos, marcar apertura). Sin
-- DELETE: un link revocado queda como registro.
GRANT SELECT, INSERT, UPDATE ON share_link TO dental_app;
