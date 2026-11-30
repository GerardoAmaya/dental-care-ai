# 0004. PostgreSQL en Neon en vez de Cloud SQL

- Estado: aceptada
- Fecha: 2026-11-29

## Contexto

La demo tiene que seguir viva meses después de terminado el proyecto, y la
regla es usar solo niveles gratuitos. Además, el plan pide un preview por PR,
que necesita una base aislada por PR.

## Opciones

1. **Cloud SQL.** Integración nativa con Cloud Run, pero no tiene nivel
   gratuito: la instancia más pequeña cuesta alrededor de USD 10 al mes.
2. **Supabase.** Gratis, pero pausa el proyecto tras una semana sin tráfico
   (lección de smart-report-ia), lo que mataría la demo.
3. **Neon.** Gratis, PostgreSQL estándar con RLS, se suspende sin tráfico y
   despierta en la primera consulta, y ofrece ramas de base instantáneas.

## Decisión

Neon para preview y producción. Postgres 17 en Docker para desarrollo local y
para el CI.

## Consecuencias

- Cada PR crea una rama de Neon desde producción con datos semilla, y se borra
  al cerrar el PR.
- El primer acceso tras inactividad paga un arranque en frío de la base.
  `/health` lo reporta y se mide en la fase 0.
- La conexión de la API usa el endpoint con pooler (modo transacción), por eso
  RLS usa `SET LOCAL` (ADR 0003).
- Se pierde la red privada de GCP: la conexión va por internet con TLS
  obligatorio.
