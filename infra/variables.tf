variable "project_id" {
  description = "Proyecto de GCP."
  type        = string
  default     = "dental-care-ai"
}

variable "region" {
  description = "Región de Cloud Run y Artifact Registry. us-east1 queda junto a Neon (aws-us-east-1) y entra en el nivel gratuito."
  type        = string
  default     = "us-east1"
}

variable "github_repository" {
  description = "Repositorio que puede desplegar con Workload Identity Federation (dueño/nombre)."
  type        = string
  default     = "GerardoAmaya/dental-care-ai"
}

# Neon (docs/adr/0004). Los llena scripts/tf.sh desde la API de Neon; nunca se
# escriben en un archivo versionado.
variable "neon_pooler_host" {
  description = "Host con pooler de la rama production de Neon."
  type        = string
}

variable "neon_direct_host" {
  description = "Host directo (sin pooler) de la rama production: las migraciones de Prisma no funcionan a través del pooler."
  type        = string
}

variable "neon_owner_password" {
  description = "Contraseña de dental_owner en Neon (migraciones)."
  type        = string
  sensitive   = true
}

variable "database_name" {
  type    = string
  default = "dental"
}

variable "max_instances" {
  description = "Tope de instancias por servicio: acota el costo si alguien abusa de la demo."
  type        = number
  default     = 2
}

variable "sentry_dsn" {
  description = "DSN de Sentry (opcional). Vacío: Sentry queda apagado en la API y la web."
  type        = string
  default     = ""
  sensitive   = true
}

variable "anthropic_api_key" {
  description = "Llave de la API de Claude para el dictado (opcional). Vacía: el dictado con IA queda apagado."
  type        = string
  default     = ""
  sensitive   = true
}

variable "clinic_cert_p12" {
  description = "Certificado de la clínica (PKCS#12 en base64) para sellar consentimientos. Se genera con pnpm --filter @dental/api cert:clinic."
  type        = string
  sensitive   = true
}

variable "clinic_cert_password" {
  description = "Contraseña del PKCS#12 de la clínica."
  type        = string
  sensitive   = true
}

variable "stripe_secret_key" {
  description = "Llave secreta de Stripe en modo prueba (sk_test_). Vacía: cobro en línea apagado."
  type        = string
  default     = ""
  sensitive   = true
}

variable "stripe_webhook_secret" {
  description = "Secreto del webhook de Stripe (whsec_), del endpoint creado con stripe:webhook."
  type        = string
  default     = ""
  sensitive   = true
}

variable "preview_actor" {
  description = "Usuario de GitHub cuyos PRs pueden desplegar un preview."
  type        = string
  default     = "GerardoAmaya"
}

variable "preview_project_id" {
  description = "Proyecto de GCP aparte para los previews por PR (docs/adr/0017)."
  type        = string
  default     = "dental-care-ai-pr"
}

variable "billing_account" {
  description = "Cuenta de facturación a la que se vincula el proyecto de previews (la misma de producción)."
  type        = string
  default     = "011FB2-73BB5F-112CAD"
}
