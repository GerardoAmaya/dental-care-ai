-- CreateEnum
CREATE TYPE "Role" AS ENUM ('owner', 'dentist', 'assistant');

-- CreateEnum
CREATE TYPE "Locale" AS ENUM ('es', 'en');

-- CreateTable
CREATE TABLE "clinic" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clinic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user" (
    "id" UUID NOT NULL,
    "clinic_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "locale" "Locale" NOT NULL DEFAULT 'es',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_token" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_token_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient" (
    "id" UUID NOT NULL,
    "clinic_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "birth_date" DATE NOT NULL,
    "phone" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" BIGSERIAL NOT NULL,
    "clinic_id" UUID NOT NULL,
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "clinic_slug_key" ON "clinic"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "user_email_key" ON "user"("email");

-- CreateIndex
CREATE INDEX "user_clinic_id_idx" ON "user"("clinic_id");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_token_token_hash_key" ON "refresh_token"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_token_family_id_idx" ON "refresh_token"("family_id");

-- CreateIndex
CREATE INDEX "patient_clinic_id_idx" ON "patient"("clinic_id");

-- CreateIndex
CREATE INDEX "audit_log_clinic_id_at_idx" ON "audit_log"("clinic_id", "at");

-- AddForeignKey
ALTER TABLE "user" ADD CONSTRAINT "user_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_token" ADD CONSTRAINT "refresh_token_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient" ADD CONSTRAINT "patient_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================
-- Aislamiento por clínica y autenticación (docs/adr/0003, docs/adr/0005).
-- Escrito a mano: Prisma no modela roles, políticas ni funciones.
-- ============================================================================

-- Reglas de dominio que la base hace cumplir.
ALTER TABLE "user" ADD CONSTRAINT user_email_lowercase CHECK (email = lower(email));

-- Rol de la API. Se crea sin login: la contraseña la pone la infraestructura
-- (scripts/db-app-role.mjs en local y CI, Terraform en Neon), nunca una
-- migración versionada.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'dental_app') THEN
    CREATE ROLE dental_app NOLOGIN;
  END IF;
END
$$;

-- Privilegios mínimos. Cada migración que crea una tabla debe dar los suyos.
-- user y refresh_token: ninguno (solo las funciones app_auth.*).
-- Sin DELETE en ninguna tabla: los expedientes no se borran.
GRANT USAGE ON SCHEMA public TO dental_app;
GRANT SELECT ON clinic TO dental_app;
GRANT SELECT, INSERT, UPDATE ON patient TO dental_app;
GRANT SELECT, INSERT ON audit_log TO dental_app;
GRANT USAGE ON SEQUENCE audit_log_id_seq TO dental_app;

-- Clínica de la transacción actual, fijada con
-- set_config('app.clinic_id', ..., true). Sin valor devuelve NULL y ninguna
-- política deja pasar filas: falla cerrado.
CREATE FUNCTION app_current_clinic() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.clinic_id', true), '')::uuid $$;

-- FORCE: las políticas aplican también al dueño de las tablas (salvo
-- superusuarios). La semilla fija app.clinic_id igual que la API.
ALTER TABLE clinic ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinic FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_isolation ON clinic
  USING (id = app_current_clinic())
  WITH CHECK (id = app_current_clinic());

ALTER TABLE patient ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient FORCE ROW LEVEL SECURITY;
CREATE POLICY patient_isolation ON patient
  USING (clinic_id = app_current_clinic())
  WITH CHECK (clinic_id = app_current_clinic());

ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_log_isolation ON audit_log
  USING (clinic_id = app_current_clinic())
  WITH CHECK (clinic_id = app_current_clinic());

-- user y refresh_token: RLS activo sin políticas (nadie más que el dueño los
-- lee) y sin FORCE, porque las funciones app_auth.* corren como el dueño.
ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;
ALTER TABLE refresh_token ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- Funciones de autenticación. SECURITY DEFINER con search_path fijo; la API
-- solo puede ejecutarlas, no leer las tablas que tocan.
-- ----------------------------------------------------------------------------
CREATE SCHEMA app_auth;
REVOKE ALL ON SCHEMA app_auth FROM PUBLIC;
GRANT USAGE ON SCHEMA app_auth TO dental_app;

-- Login: datos para verificar la contraseña. El hash sale solo por aquí.
CREATE FUNCTION app_auth.login_lookup(p_email text)
  RETURNS TABLE (user_id uuid, clinic_id uuid, role text, password_hash text)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, public
  AS $$
    SELECT u.id, u.clinic_id, u.role::text, u.password_hash
    FROM "user" u
    WHERE u.email = lower(p_email)
  $$;

-- Perfil de la sesión, sin el hash. Sin JOIN a clinic: esa tabla tiene FORCE
-- RLS y esta función corre como el dueño, que en Neon no es superusuario. El
-- nombre de la clínica se lee con el cliente con alcance de clínica.
CREATE FUNCTION app_auth.user_profile(p_user_id uuid)
  RETURNS TABLE (user_id uuid, clinic_id uuid, role text, name text, email text, locale text)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, public
  AS $$
    SELECT u.id, u.clinic_id, u.role::text, u.name, u.email, u.locale::text
    FROM "user" u
    WHERE u.id = p_user_id
  $$;

-- Primer refresh token de una sesión nueva.
CREATE FUNCTION app_auth.issue_refresh(p_user_id uuid, p_family_id uuid, p_token_hash text, p_expires_at timestamptz)
  RETURNS void
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, public
  AS $$
    INSERT INTO refresh_token (id, user_id, family_id, token_hash, expires_at)
    VALUES (gen_random_uuid(), p_user_id, p_family_id, p_token_hash, p_expires_at)
  $$;

-- Rotación atómica. FOR UPDATE serializa dos usos simultáneos del mismo
-- token: el segundo ve used_at y cuenta como reuso.
--   ok       token válido: se marca usado y se emite el siguiente
--   reused   token ya usado: señal de robo, se revoca toda la familia
--   revoked  sesión cerrada
--   expired  vencido
--   invalid  no existe
CREATE FUNCTION app_auth.rotate_refresh(p_token_hash text, p_new_hash text, p_new_expires_at timestamptz)
  RETURNS TABLE (status text, user_id uuid)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, public
  AS $$
  DECLARE
    t refresh_token%ROWTYPE;
  BEGIN
    SELECT * INTO t FROM refresh_token r WHERE r.token_hash = p_token_hash FOR UPDATE;
    IF NOT FOUND THEN
      RETURN QUERY SELECT 'invalid'::text, NULL::uuid;
      RETURN;
    END IF;
    IF t.revoked_at IS NOT NULL THEN
      RETURN QUERY SELECT 'revoked'::text, t.user_id;
      RETURN;
    END IF;
    IF t.used_at IS NOT NULL THEN
      UPDATE refresh_token r SET revoked_at = now() WHERE r.family_id = t.family_id AND r.revoked_at IS NULL;
      RETURN QUERY SELECT 'reused'::text, t.user_id;
      RETURN;
    END IF;
    IF t.expires_at <= now() THEN
      RETURN QUERY SELECT 'expired'::text, t.user_id;
      RETURN;
    END IF;
    UPDATE refresh_token r SET used_at = now() WHERE r.id = t.id;
    INSERT INTO refresh_token (id, user_id, family_id, token_hash, expires_at)
    VALUES (gen_random_uuid(), t.user_id, t.family_id, p_new_hash, p_new_expires_at);
    RETURN QUERY SELECT 'ok'::text, t.user_id;
  END
  $$;

-- Cierre de sesión: revoca la familia del token presentado.
CREATE FUNCTION app_auth.revoke_family(p_token_hash text)
  RETURNS void
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, public
  AS $$
    UPDATE refresh_token SET revoked_at = now()
    WHERE revoked_at IS NULL
      AND family_id = (SELECT family_id FROM refresh_token WHERE token_hash = p_token_hash)
  $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_auth FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app_auth TO dental_app;
