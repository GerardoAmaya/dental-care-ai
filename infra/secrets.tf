# Secretos de la API. Los valores viven en Secret Manager; Terraform los genera
# o los recibe de variables sensibles, nunca de un archivo versionado. Nota: el
# estado de Terraform los contiene, por eso vive en un bucket privado.

resource "random_password" "jwt" {
  length  = 64
  special = false
}

# Contraseña del rol dental_app. La migración crea el rol sin login; el deploy
# la activa con scripts/db-app-role.mjs (igual que en local). El rol se crea por
# SQL y no por la API de Neon: los roles de la API de Neon son miembros de
# neon_superuser.
resource "random_password" "db_app" {
  length  = 40
  special = false
}

# Llave compartida entre la web y la API: solo con ella la API cree la IP del
# visitante que manda el proxy de la web (apps/api/src/common/client-ip.ts).
resource "random_password" "proxy" {
  length  = 48
  special = false
}

locals {
  secrets = {
    "proxy-shared-secret"   = random_password.proxy.result
    "jwt-secret"            = random_password.jwt.result
    "database-app-password" = random_password.db_app.result
    # Sello de los consentimientos (docs/adr/0008).
    "clinic-cert-p12"      = var.clinic_cert_p12
    "clinic-cert-password" = var.clinic_cert_password
    "database-url"         = "postgresql://dental_app:${random_password.db_app.result}@${var.neon_pooler_host}/${var.database_name}?sslmode=verify-full"
    # Directo, sin pooler: Prisma migrate usa bloqueos de sesión. connect_timeout
    # largo: Neon suspende la base sin tráfico y despertar tarda unos segundos.
    "database-owner-url" = "postgresql://dental_owner:${var.neon_owner_password}@${var.neon_direct_host}/${var.database_name}?sslmode=verify-full&connect_timeout=30"
  }
}

resource "google_secret_manager_secret" "api" {
  for_each  = local.secrets
  secret_id = each.key
  replication {
    auto {}
  }
  depends_on = [google_project_service.enabled]
}

resource "google_secret_manager_secret_version" "api" {
  for_each    = local.secrets
  secret      = google_secret_manager_secret.api[each.key].id
  secret_data = each.value
}

# Sentry es opcional: el secreto solo existe si se da el DSN.
resource "google_secret_manager_secret" "sentry" {
  count     = nonsensitive(var.sentry_dsn == "") ? 0 : 1
  secret_id = "sentry-dsn"
  replication {
    auto {}
  }
  depends_on = [google_project_service.enabled]
}

resource "google_secret_manager_secret_version" "sentry" {
  count       = var.sentry_dsn == "" ? 0 : 1
  secret      = google_secret_manager_secret.sentry[0].id
  secret_data = var.sentry_dsn
}

resource "google_secret_manager_secret_iam_member" "sentry_reads" {
  # count y no for_each: un valor sensible no puede ser llave de for_each.
  count     = nonsensitive(var.sentry_dsn == "") ? 0 : 2
  secret_id = google_secret_manager_secret.sentry[0].id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${[google_service_account.api.email, google_service_account.web.email][count.index]}"
}

# Claude (dictado, fase 3) es opcional: sin llave el dictado se apaga solo y la
# app sigue funcionando. Solo la API la lee.
resource "google_secret_manager_secret" "anthropic" {
  count     = nonsensitive(var.anthropic_api_key == "") ? 0 : 1
  secret_id = "anthropic-api-key"
  replication {
    auto {}
  }
  depends_on = [google_project_service.enabled]
}

resource "google_secret_manager_secret_version" "anthropic" {
  count       = nonsensitive(var.anthropic_api_key == "") ? 0 : 1
  secret      = google_secret_manager_secret.anthropic[0].id
  secret_data = var.anthropic_api_key
}

resource "google_secret_manager_secret_iam_member" "anthropic_reads" {
  count     = nonsensitive(var.anthropic_api_key == "") ? 0 : 1
  secret_id = google_secret_manager_secret.anthropic[0].id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

# Stripe en modo prueba (docs/adr/0010), opcional: sin llaves, la etapa
# firmada se paga en la clínica. Solo la API las lee.
locals {
  stripe_enabled = nonsensitive(var.stripe_secret_key != "" && var.stripe_webhook_secret != "")
  stripe_secrets = local.stripe_enabled ? toset(["stripe-secret-key", "stripe-webhook-secret"]) : toset([])
}

resource "google_secret_manager_secret" "stripe" {
  for_each  = local.stripe_secrets
  secret_id = each.key
  replication {
    auto {}
  }
  depends_on = [google_project_service.enabled]
}

resource "google_secret_manager_secret_version" "stripe" {
  for_each    = local.stripe_secrets
  secret      = google_secret_manager_secret.stripe[each.key].id
  secret_data = each.key == "stripe-secret-key" ? var.stripe_secret_key : var.stripe_webhook_secret
}

resource "google_secret_manager_secret_iam_member" "stripe_reads" {
  for_each  = local.stripe_secrets
  secret_id = google_secret_manager_secret.stripe[each.key].id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}
