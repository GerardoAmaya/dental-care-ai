# Una cuenta de servicio por papel, con el mínimo de permisos.

# La API en ejecución: lee solo los secretos que usa.
resource "google_service_account" "api" {
  account_id   = "api-runtime"
  display_name = "API de Dental Care AI (Cloud Run)"
}

resource "google_secret_manager_secret_iam_member" "api_reads" {
  for_each  = toset(["jwt-secret", "database-url", "proxy-shared-secret", "clinic-cert-p12", "clinic-cert-password"])
  secret_id = google_secret_manager_secret.api[each.key].id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api.email}"
}

# La API escribe trazas en Cloud Trace (TRACING_EXPORTER=gcp).
resource "google_project_iam_member" "api_traces" {
  project = var.project_id
  role    = "roles/cloudtrace.agent"
  member  = "serviceAccount:${google_service_account.api.email}"
}

# La web en ejecución: solo la llave compartida con la API.
resource "google_service_account" "web" {
  account_id   = "web-runtime"
  display_name = "Web de Dental Care AI (Cloud Run)"
}

resource "google_secret_manager_secret_iam_member" "web_reads" {
  secret_id = google_secret_manager_secret.api["proxy-shared-secret"].id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.web.email}"
}

# El despliegue desde GitHub Actions: sube imágenes, crea revisiones, corre las
# migraciones (lee la URL del dueño y la contraseña de dental_app).
resource "google_service_account" "deployer" {
  account_id   = "github-deployer"
  display_name = "Despliegue desde GitHub Actions"
}

resource "google_artifact_registry_repository_iam_member" "deployer_push" {
  repository = google_artifact_registry_repository.images.name
  location   = var.region
  role       = "roles/artifactregistry.writer"
  member     = "serviceAccount:${google_service_account.deployer.email}"
}

resource "google_project_iam_member" "deployer_run" {
  project = var.project_id
  role    = "roles/run.developer"
  member  = "serviceAccount:${google_service_account.deployer.email}"
}

# Para desplegar una revisión que corre como api-runtime o web-runtime.
resource "google_service_account_iam_member" "deployer_acts_as" {
  for_each           = { api = google_service_account.api.name, web = google_service_account.web.name }
  service_account_id = each.value
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.deployer.email}"
}

resource "google_secret_manager_secret_iam_member" "deployer_reads" {
  for_each  = toset(["database-owner-url", "database-app-password"])
  secret_id = google_secret_manager_secret.api[each.key].id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.deployer.email}"
}

# Workload Identity Federation: GitHub Actions obtiene credenciales cortas de
# GCP sin llaves guardadas, y solo desde este repositorio y la rama main.
resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = "github"
  display_name              = "GitHub Actions"
  depends_on                = [google_project_service.enabled]
}

resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "github-oidc"
  display_name                       = "GitHub OIDC"
  attribute_mapping = {
    "google.subject"       = "assertion.sub"
    "attribute.repository" = "assertion.repository"
    "attribute.ref"        = "assertion.ref"
  }
  attribute_condition = "assertion.repository == \"${var.github_repository}\" && assertion.ref == \"refs/heads/main\""
  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_service_account_iam_member" "github_impersonates_deployer" {
  service_account_id = google_service_account.deployer.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.repository/${var.github_repository}"
}
