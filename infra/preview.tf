# Previews por PR (docs/adr/0017). Identidad aparte de producción: un pool de
# federación propio (el permiso de suplantar se da por pool; en el mismo pool
# que producción, un PR podría suplantar al deployer de main), una cuenta que
# solo toca servicios pr-* y una cuenta de ejecución sin acceso a secretos.

resource "google_iam_workload_identity_pool" "github_preview" {
  workload_identity_pool_id = "github-preview"
  display_name              = "GitHub Actions (previews)"
  depends_on                = [google_project_service.enabled]
}

# Solo PRs de este repositorio abiertos por el dueño: ni forks (no reciben
# token) ni Dependabot.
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

# Imágenes en el mismo repositorio (etiquetas pr-N).
resource "google_artifact_registry_repository_iam_member" "preview_push" {
  repository = google_artifact_registry_repository.images.name
  location   = var.region
  role       = "roles/artifactregistry.writer"
  member     = "serviceAccount:${google_service_account.preview_deployer.email}"
}

# Cloud Run solo sobre servicios cuyo nombre empieza con pr-: producción
# (api y web) queda fuera de su alcance. Admin y no developer porque el preview
# es público (allUsers como invocador), lo que exige cambiar la política IAM
# del servicio; la condición lo limita a los suyos.
resource "google_project_iam_member" "preview_run" {
  project = var.project_id
  role    = "roles/run.admin"
  member  = "serviceAccount:${google_service_account.preview_deployer.email}"
  condition {
    title      = "solo-servicios-pr"
    expression = "resource.name.startsWith(\"projects/${var.project_id}/locations/${var.region}/services/pr-\")"
  }
}

# Leer servicios y operaciones (sin condición: describe y list no tienen
# nombre de servicio que comparar). No permite cambiar nada.
resource "google_project_iam_member" "preview_run_viewer" {
  project = var.project_id
  role    = "roles/run.viewer"
  member  = "serviceAccount:${google_service_account.preview_deployer.email}"
}

# Las revisiones de preview corren con una cuenta sin permisos: no lee
# secretos de producción ni nada del proyecto.
resource "google_service_account" "preview_runtime" {
  account_id   = "preview-runtime"
  display_name = "Previews de PR (Cloud Run), sin permisos"
}

resource "google_service_account_iam_member" "preview_acts_as_runtime" {
  service_account_id = google_service_account.preview_runtime.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.preview_deployer.email}"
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
