# Servicios de Cloud Run. Terraform crea el servicio y su configuración; las
# imágenes las despliega el CI (por eso se ignora el cambio de imagen). La
# primera vez arrancan con la imagen de ejemplo de Google.

locals {
  placeholder_image = "us-docker.pkg.dev/cloudrun/container/hello"
}

resource "google_cloud_run_v2_service" "api" {
  name                = "api"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = false

  template {
    service_account                  = google_service_account.api.email
    max_instance_request_concurrency = 80
    timeout                          = "60s"

    scaling {
      min_instance_count = 0
      max_instance_count = var.max_instances
    }

    containers {
      image = local.placeholder_image
      resources {
        limits   = { cpu = "1", memory = "512Mi" }
        cpu_idle = true
        # Más CPU solo mientras arranca la instancia (ADR 0020): el arranque en
        # frío de la API tardaba ~15 s con un CPU.
        startup_cpu_boost = true
      }
      env {
        name  = "NODE_ENV"
        value = "production"
      }
      # Cloud Run publica la web en dos direcciones: la determinista (número de
      # proyecto) y la del hash. Las dos son orígenes válidos para el login.
      env {
        name  = "WEB_ORIGIN"
        value = "${local.web_url},${google_cloud_run_v2_service.web.uri}"
      }
      # Un salto: el balanceador de Cloud Run agrega la IP real al final de
      # X-Forwarded-For (llamadas directas a la API).
      env {
        name  = "TRUST_PROXY"
        value = "1"
      }
      env {
        name  = "TRACING_EXPORTER"
        value = "gcp"
      }
      dynamic "env" {
        for_each = nonsensitive(var.sentry_dsn == "") ? [] : [1]
        content {
          name = "SENTRY_DSN"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.sentry[0].secret_id
              version = "latest"
            }
          }
        }
      }
      # Dictado (fase 3): Claude con la llave de Secret Manager, si existe, y
      # Speech-to-Text con la cuenta de servicio (sin llave).
      dynamic "env" {
        for_each = nonsensitive(var.anthropic_api_key == "") ? [] : [1]
        content {
          name = "ANTHROPIC_API_KEY"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.anthropic[0].secret_id
              version = "latest"
            }
          }
        }
      }
      env {
        name  = "SPEECH_PROVIDER"
        value = "google"
      }
      dynamic "env" {
        for_each = local.stripe_secrets
        content {
          name = upper(replace(env.value, "-", "_"))
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.stripe[env.value].secret_id
              version = "latest"
            }
          }
        }
      }
      # Sello de los consentimientos. Sin llaves de Stripe, el cobro en línea
      # queda apagado (PAYMENT_PROVIDER por defecto) y la etapa se paga en la
      # clínica.
      dynamic "env" {
        for_each = ["CLINIC_CERT_P12", "CLINIC_CERT_PASSWORD"]
        content {
          name = env.value
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.api[lower(replace(env.value, "_", "-"))].secret_id
              version = "latest"
            }
          }
        }
      }
      # La demo es parte del portafolio; en producción hay que pedirla.
      env {
        name  = "DEMO_ENABLED"
        value = "true"
      }
      env {
        name = "PROXY_SHARED_SECRET"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.api["proxy-shared-secret"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "DATABASE_URL"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.api["database-url"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "JWT_SECRET"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.api["jwt-secret"].secret_id
            version = "latest"
          }
        }
      }
      # /health hace ping a Neon, que tarda unos segundos en despertar si
      # estaba suspendida: con el segundo por defecto, la revisión no arrancaba.
      startup_probe {
        timeout_seconds   = 5
        period_seconds    = 5
        failure_threshold = 12
        http_get {
          path = "/health"
        }
      }
    }
  }

  lifecycle {
    ignore_changes = [template[0].containers[0].image, client, client_version]
  }

  depends_on = [google_secret_manager_secret_iam_member.api_reads, google_secret_manager_secret_iam_member.anthropic_reads, google_secret_manager_secret_iam_member.stripe_reads]
}

resource "google_cloud_run_v2_service" "web" {
  name                = "web"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = false

  template {
    service_account                  = google_service_account.web.email
    max_instance_request_concurrency = 80

    scaling {
      min_instance_count = 0
      max_instance_count = var.max_instances
    }

    containers {
      image = local.placeholder_image
      resources {
        limits   = { cpu = "1", memory = "512Mi" }
        cpu_idle = true
        # Más CPU solo mientras arranca la instancia (ADR 0020): el arranque en
        # frío de la API tardaba ~15 s con un CPU.
        startup_cpu_boost = true
      }
      env {
        name  = "API_URL"
        value = local.api_url
      }
      dynamic "env" {
        for_each = nonsensitive(var.sentry_dsn == "") ? [] : [1]
        content {
          name = "SENTRY_DSN"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.sentry[0].secret_id
              version = "latest"
            }
          }
        }
      }
      env {
        name = "PROXY_SHARED_SECRET"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.api["proxy-shared-secret"].secret_id
            version = "latest"
          }
        }
      }
    }
  }

  lifecycle {
    ignore_changes = [template[0].containers[0].image, client, client_version]
  }

  depends_on = [google_secret_manager_secret_iam_member.web_reads]
}

# La web es pública. La API también lo es por ahora (la web la llama por su
# URL pública); su exposición se revisa con los hallazgos del pentest.
resource "google_cloud_run_v2_service_iam_member" "public" {
  for_each = { api = google_cloud_run_v2_service.api.name, web = google_cloud_run_v2_service.web.name }
  name     = each.value
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"
}
