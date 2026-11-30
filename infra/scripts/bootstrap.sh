#!/usr/bin/env bash
# Una sola vez: crea el bucket del estado de Terraform (privado, con
# versionado) en el proyecto. Todo lo demás lo crea Terraform.
source "$(dirname "$0")/env.sh"

if gcloud storage buckets describe "gs://${STATE_BUCKET}" >/dev/null 2>&1; then
  echo "El bucket gs://${STATE_BUCKET} ya existe."
else
  gcloud storage buckets create "gs://${STATE_BUCKET}" \
    --project="${PROJECT_ID}" --location="${REGION}" \
    --uniform-bucket-level-access --public-access-prevention
  gcloud storage buckets update "gs://${STATE_BUCKET}" --versioning
  echo "Bucket gs://${STATE_BUCKET} creado."
fi
