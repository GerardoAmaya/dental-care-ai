terraform {
  required_version = ">= 1.9"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.12"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.9"
    }
  }

  # Estado en un bucket de GCS del propio proyecto (lo crea scripts/bootstrap.sh).
  # El nombre se pasa con -backend-config desde scripts/tf.sh.
  backend "gcs" {
    prefix = "terraform/state"
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
  # Algunas APIs (presupuestos de facturación) exigen un proyecto de cuota
  # cuando se usan credenciales de usuario: se cobra la cuota a producción.
  user_project_override = true
  billing_project       = var.project_id
}
