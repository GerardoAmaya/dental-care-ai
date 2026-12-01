data "google_project" "current" {}

locals {
  # URLs de Cloud Run deterministas (https://<servicio>-<número de proyecto>.<región>.run.app).
  # Se calculan aquí para que la API conozca la web y la web la API sin un ciclo.
  web_url = "https://web-${data.google_project.current.number}.${var.region}.run.app"
  api_url = "https://api-${data.google_project.current.number}.${var.region}.run.app"

  services = [
    "run.googleapis.com",
    "artifactregistry.googleapis.com",
    "secretmanager.googleapis.com",
    "iam.googleapis.com",
    "iamcredentials.googleapis.com",
    "sts.googleapis.com",
    "cloudtrace.googleapis.com",
    # Voz a texto del dictado (60 minutos gratis al mes).
    "speech.googleapis.com",
    # Terraform usa producción como proyecto de cuota (versions.tf).
    "cloudresourcemanager.googleapis.com",
    "serviceusage.googleapis.com",
    # Diagnóstico de permisos IAM (se usó para los previews, ADR 0017).
    "policytroubleshooter.googleapis.com",
  ]
}

resource "google_project_service" "enabled" {
  for_each           = toset(local.services)
  service            = each.value
  disable_on_destroy = false
}

# Imágenes de la API y la web. Se guardan las 5 más recientes de cada una: el
# nivel gratuito de Artifact Registry es de 0,5 GB.
resource "google_artifact_registry_repository" "images" {
  repository_id = "dental"
  location      = var.region
  format        = "DOCKER"
  description   = "Imágenes de Dental Care AI"

  cleanup_policy_dry_run = false
  cleanup_policies {
    id     = "keep-recent"
    action = "KEEP"
    most_recent_versions {
      keep_count = 5
    }
  }
  cleanup_policies {
    id     = "delete-old"
    action = "DELETE"
    condition {
      older_than = "604800s"
    }
  }

  depends_on = [google_project_service.enabled]
}
