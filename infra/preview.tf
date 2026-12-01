# Previews por PR (docs/adr/0017). Corren en un proyecto de GCP aparte: ahí la
# cuenta de previews administra Cloud Run sin condiciones, y no tiene ningún
# permiso sobre los servicios, secretos ni base de producción. (IAM no expone el
# nombre de un servicio de Cloud Run a las condiciones, así que "solo servicios
# pr-*" no se puede expresar dentro del mismo proyecto.)

resource "google_project" "previews" {
  project_id      = var.preview_project_id
  name            = "Dental Care AI previews"
  billing_account = var.billing_account
  deletion_policy = "DELETE"
}

resource "google_project_service" "previews" {
  for_each           = toset(["run.googleapis.com", "iam.googleapis.com"])
  project            = google_project.previews.project_id
  service            = each.value
  disable_on_destroy = false
}

# Federación propia: el permiso de suplantar se da por pool, y en el mismo pool
# que producción un PR podría suplantar al deployer de main. Solo PRs de este
# repositorio abiertos por el dueño: ni forks (no reciben token) ni Dependabot.
resource "google_iam_workload_identity_pool" "github_preview" {
  workload_identity_pool_id = "github-preview"
  display_name              = "GitHub Actions (previews)"
  depends_on                = [google_project_service.enabled]
}

resource "google_iam_workload_identity_pool_provider" "github_preview" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github_preview.workload_identity_pool_id
  workload_identity_pool_provider_id = "github-oidc"
  display_name                       = "GitHub OIDC (PRs)"
  attribute_mapping = {
    "google.subject"       = "assertion.sub"
    "attribute.repository" = "assertion.repository"
    "attribute.actor"      = "assertion.actor"
  }
  attribute_condition = join(" && ", [
    "assertion.repository == \"${var.github_repository}\"",
    "assertion.event_name == \"pull_request\"",
    "assertion.actor == \"${var.preview_actor}\"",
  ])
  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_service_account" "preview_deployer" {
  account_id   = "github-preview"
  display_name = "Previews de PR desde GitHub Actions"
}

resource "google_service_account_iam_member" "github_impersonates_preview" {
  service_account_id = google_service_account.preview_deployer.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github_preview.name}/attribute.repository/${var.github_repository}"
}

# En producción solo sube imágenes (etiquetas pr-N) al repositorio de siempre.
resource "google_artifact_registry_repository_iam_member" "preview_push" {
  repository = google_artifact_registry_repository.images.name
  location   = var.region
  role       = "roles/artifactregistry.writer"
  member     = "serviceAccount:${google_service_account.preview_deployer.email}"
}

# En el proyecto de previews administra Cloud Run por completo.
resource "google_project_iam_member" "preview_run_admin" {
  project = google_project.previews.project_id
  role    = "roles/run.admin"
  member  = "serviceAccount:${google_service_account.preview_deployer.email}"
}

# Las revisiones corren con una cuenta sin permisos.
resource "google_service_account" "preview_runtime" {
  project      = google_project.previews.project_id
  account_id   = "preview-runtime"
  display_name = "Previews de PR (Cloud Run), sin permisos"
  depends_on   = [google_project_service.previews]
}

resource "google_service_account_iam_member" "preview_acts_as_runtime" {
  service_account_id = google_service_account.preview_runtime.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.preview_deployer.email}"
}

# Cloud Run del proyecto de previews baja las imágenes del repositorio de
# producción (solo lectura).
resource "google_artifact_registry_repository_iam_member" "previews_pull" {
  repository = google_artifact_registry_repository.images.name
  location   = var.region
  role       = "roles/artifactregistry.reader"
  member     = "serviceAccount:service-${google_project.previews.number}@serverless-robot-prod.iam.gserviceaccount.com"
  depends_on = [google_project_service.previews]
}

output "preview_project_id" {
  value = google_project.previews.project_id
}

output "preview_project_number" {
  value = google_project.previews.number
}

output "preview_workload_identity_provider" {
  value = google_iam_workload_identity_pool_provider.github_preview.name
}

output "preview_service_account" {
  value = google_service_account.preview_deployer.email
}

output "preview_runtime_service_account" {
  value = google_service_account.preview_runtime.email
}
