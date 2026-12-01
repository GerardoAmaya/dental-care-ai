#!/usr/bin/env bash
# Corre Terraform con la cuenta personal y con los datos de Neon leídos de su
# API (host con pooler y contraseña del dueño), sin imprimirlos ni escribirlos
# en disco. Uso: infra/scripts/tf.sh plan | apply | output ...
source "$(dirname "$0")/env.sh"
cd "$(dirname "$0")/.."

ROOT_ENV="../.env"
read_env() { grep -E "^$1=" "$ROOT_ENV" | head -1 | cut -d= -f2- | tr -d '"\r '; }
NEON_API_KEY="$(read_env NEON_API_KEY)"
NEON_PROJECT_ID="$(read_env NEON_PROJECT_ID)"
if [ -z "$NEON_API_KEY" ] || [ -z "$NEON_PROJECT_ID" ]; then
  echo "Faltan NEON_API_KEY o NEON_PROJECT_ID en .env" >&2
  exit 1
fi

neon() { curl -sf -H "Authorization: Bearer ${NEON_API_KEY}" -H 'Accept: application/json' "https://console.neon.tech/api/v2/projects/${NEON_PROJECT_ID}$1"; }
BRANCH_ID="$(neon /branches | python3 -c 'import json,sys; print(next(b["id"] for b in json.load(sys.stdin)["branches"] if b.get("default")))')"
ENDPOINT_HOST="$(neon "/branches/${BRANCH_ID}/endpoints" | python3 -c 'import json,sys; print(next(e["host"] for e in json.load(sys.stdin)["endpoints"] if e["type"]=="read_write"))')"
# El host con pooler agrega "-pooler" al primer segmento. La API usa el pooler;
# las migraciones, el directo.
export TF_VAR_neon_direct_host="${ENDPOINT_HOST}"
export TF_VAR_neon_pooler_host="${ENDPOINT_HOST/./-pooler.}"
export TF_VAR_neon_owner_password="$(neon "/branches/${BRANCH_ID}/roles/dental_owner/reveal_password" | python3 -c 'import json,sys; print(json.load(sys.stdin)["password"])')"

# Llave de Claude (opcional): de .env a una variable sensible, sin imprimirla.
export TF_VAR_anthropic_api_key="$(read_env ANTHROPIC_API_KEY)"
# Stripe de producción (opcionales). Nombres propios: STRIPE_SECRET_KEY y
# STRIPE_WEBHOOK_SECRET son los de desarrollo local y el webhook local puede
# ser de otro endpoint; subirlo rompería la confirmación de pagos.
export TF_VAR_stripe_secret_key="$(read_env STRIPE_PRODUCTION_SECRET_KEY)"
export TF_VAR_stripe_webhook_secret="$(read_env STRIPE_PRODUCTION_WEBHOOK_SECRET)"
# Certificado de la clínica (pnpm --filter @dental/api cert:clinic).
export TF_VAR_clinic_cert_p12="$(read_env CLINIC_CERT_P12)"
export TF_VAR_clinic_cert_password="$(read_env CLINIC_CERT_PASSWORD)"
if [ -z "$TF_VAR_clinic_cert_p12" ]; then
  echo "Falta CLINIC_CERT_P12 en .env: pnpm --filter @dental/api cert:clinic" >&2
  exit 1
fi

terraform init -input=false -reconfigure -backend-config="bucket=${STATE_BUCKET}" >/dev/null
terraform "$@"
