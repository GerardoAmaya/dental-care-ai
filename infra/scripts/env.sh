#!/usr/bin/env bash
# Entorno común de los scripts de infra. Se carga con `source`.
#
# Usa SIEMPRE la configuración "personal" de gcloud: la configuración por
# defecto de esta máquina es la cuenta de trabajo y no debe tocarse. Terraform
# recibe un token de esa configuración por GOOGLE_OAUTH_ACCESS_TOKEN, en vez de
# `gcloud auth application-default login`, que es global y reemplazaría las
# credenciales de trabajo.
set -euo pipefail

export CLOUDSDK_ACTIVE_CONFIG_NAME=personal
PROJECT_ID="dental-care-ai"
REGION="us-east1"
STATE_BUCKET="${PROJECT_ID}-tfstate"

if ! gcloud config configurations describe personal >/dev/null 2>&1; then
  echo "Falta la configuración 'personal' de gcloud. Créala con:" >&2
  echo "  gcloud config configurations create personal --no-activate" >&2
  echo "  CLOUDSDK_ACTIVE_CONFIG_NAME=personal gcloud auth login" >&2
  echo "  CLOUDSDK_ACTIVE_CONFIG_NAME=personal gcloud config set project ${PROJECT_ID}" >&2
  exit 1
fi

ACCOUNT="$(gcloud config get-value account 2>/dev/null)"
case "$ACCOUNT" in
  *@goes.gob.sv | "")
    echo "La configuración 'personal' no tiene una cuenta personal activa (${ACCOUNT:-ninguna})." >&2
    exit 1
    ;;
esac

export GOOGLE_OAUTH_ACCESS_TOKEN="$(gcloud auth print-access-token)"
