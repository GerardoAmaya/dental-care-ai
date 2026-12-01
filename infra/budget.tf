# Alerta de presupuesto: $5 al mes sumando producción y previews. Avisa por
# correo a los administradores de la cuenta de facturación al 50 %, 90 % y
# 100 % (no corta nada). Todo debería caer en el nivel gratuito; si algo se
# dispara (por ejemplo, abuso de la demo), se nota a tiempo.
resource "google_project_service" "billing_budgets" {
  service            = "billingbudgets.googleapis.com"
  disable_on_destroy = false
}

resource "google_billing_budget" "monthly" {
  billing_account = var.billing_account
  display_name    = "Dental Care AI: alerta mensual"

  budget_filter {
    projects = [
      "projects/${data.google_project.current.number}",
      "projects/${google_project.previews.number}",
    ]
  }

  amount {
    specified_amount {
      currency_code = "USD"
      units         = "5"
    }
  }

  threshold_rules {
    threshold_percent = 0.5
  }
  threshold_rules {
    threshold_percent = 0.9
  }
  threshold_rules {
    threshold_percent = 1.0
  }

  depends_on = [google_project_service.billing_budgets]
}
