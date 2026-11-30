# Infraestructura

Terraform para GCP (proyecto `dental-care-ai`, región `us-east1`): Cloud Run
para la API y la web, Artifact Registry, Secret Manager, cuentas de servicio con
permisos mínimos y Workload Identity Federation para que GitHub Actions
despliegue sin llaves guardadas. La base es Neon (docs/adr/0004); Terraform
solo recibe su host y la contraseña del dueño, leídos de la API de Neon.

## Cuenta: siempre la personal

Los scripts usan la configuración `personal` de gcloud y nunca la de trabajo.
Una sola vez:

```bash
gcloud config configurations create personal --no-activate
CLOUDSDK_ACTIVE_CONFIG_NAME=personal gcloud auth login            # cuenta personal
CLOUDSDK_ACTIVE_CONFIG_NAME=personal gcloud config set project dental-care-ai
```

El proyecto necesita la facturación activada (Google la exige aunque todo
quede dentro del nivel gratuito).

## Uso

```bash
infra/scripts/bootstrap.sh     # una vez: bucket privado del estado
infra/scripts/tf.sh plan
infra/scripts/tf.sh apply
infra/scripts/tf.sh output
```

Las imágenes las despliega el CI; Terraform ignora el cambio de imagen.
