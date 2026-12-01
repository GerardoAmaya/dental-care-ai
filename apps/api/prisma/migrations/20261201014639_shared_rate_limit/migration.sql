-- CreateTable
CREATE TABLE "rate_limit_hit" (
    "key_hash" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "reset_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "rate_limit_hit_pkey" PRIMARY KEY ("key_hash")
);

-- CreateIndex
CREATE INDEX "rate_limit_hit_reset_at_idx" ON "rate_limit_hit"("reset_at");

-- ============================================================================
-- Límite de peticiones compartido (SECURITY.md, pendientes conocidos).
-- ============================================================================

ALTER TABLE rate_limit_hit
  ADD CONSTRAINT rate_limit_hit_key CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT rate_limit_hit_count CHECK (count >= 1);

-- RLS forzado y sin políticas: dental_app no ve ni toca la tabla aunque tuviera
-- permisos. Solo las funciones de app_limits, que corren como el dueño.
ALTER TABLE rate_limit_hit ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_limit_hit FORCE ROW LEVEL SECURITY;
REVOKE ALL ON rate_limit_hit FROM PUBLIC;

CREATE SCHEMA app_limits;
REVOKE ALL ON SCHEMA app_limits FROM PUBLIC;
GRANT USAGE ON SCHEMA app_limits TO dental_app;

-- Suma un golpe a la llave y devuelve el total de la ventana y cuándo se
-- reinicia. Atómico: dos instancias que cuentan a la vez no se pisan.
CREATE FUNCTION app_limits.hit(p_key_hash text, p_window_ms integer)
  RETURNS TABLE (hits integer, reset_at timestamptz)
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, public
  AS $$
    INSERT INTO public.rate_limit_hit AS r (key_hash, count, reset_at)
    VALUES (p_key_hash, 1, now() + make_interval(secs => p_window_ms / 1000.0))
    ON CONFLICT (key_hash) DO UPDATE SET
      count = CASE WHEN r.reset_at <= now() THEN 1 ELSE r.count + 1 END,
      reset_at = CASE WHEN r.reset_at <= now() THEN excluded.reset_at ELSE r.reset_at END
    RETURNING r.count, r.reset_at;
  $$;

-- Borra las ventanas vencidas. La API la llama de vez en cuando.
CREATE FUNCTION app_limits.prune()
  RETURNS integer
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, public
  AS $$
    WITH gone AS (DELETE FROM public.rate_limit_hit WHERE reset_at < now() - interval '1 minute' RETURNING 1)
    SELECT count(*)::integer FROM gone;
  $$;

REVOKE ALL ON FUNCTION app_limits.hit(text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_limits.prune() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_limits.hit(text, integer) TO dental_app;
GRANT EXECUTE ON FUNCTION app_limits.prune() TO dental_app;
