# 0017. Previews por PR con identidad aparte de producción

- Estado: aceptada
- Fecha: 2026-11-30

## Contexto

El plan pide un preview desplegado por PR, con una rama de Neon por PR. Un
preview corre código que todavía no se revisó, y para desplegarlo GitHub
necesita credenciales de GCP y de Neon. La federación de producción solo
acepta la rama `main`, y el permiso de suplantar al deployer se da por pool:
cualquier proveedor nuevo en ese pool podría usarlo.

## Opciones

1. **Ampliar la federación de producción a los PR.** Lo más corto, pero un PR
   podría desplegar sobre producción, leer sus secretos y migrar su base.
2. **Identidad aparte para previews.** Pool de federación propio, cuenta que
   solo administra servicios `pr-*` (condición IAM sobre el nombre), cuenta de
   ejecución sin permisos y llave de Neon limitada al proyecto. Cada rama de
   Neon recibe contraseñas propias.
3. **Sin previews.** Las pruebas de navegador del CI ya cubren el flujo, pero
   no hay una URL para revisar a mano un cambio antes de fusionarlo.

## Decisión

Opción 2. El preview usa una rama de Neon copiada de producción (solo datos
ficticios), con la contraseña del dueño cambiada en la rama y una contraseña
nueva para `dental_app`. Corre sin IA, sin pagos ni voz a texto, con
certificado y `JWT_SECRET` desechables. Solo PRs de este repositorio abiertos
por el dueño; ni forks ni Dependabot. Al cerrar el PR se borran los servicios y
la rama.

## Consecuencias

- Un PR no puede tocar producción: la cuenta de previews no ve los servicios
  `api` y `web` para cambiarlos, no lee Secret Manager y no conoce ninguna
  contraseña de producción.
- La URL de la base del preview va como variable de entorno del servicio (no
  en Secret Manager): es de una rama desechable con contraseñas propias.
- La llave de Neon de previews puede crear y borrar ramas del proyecto, no
  borrar el proyecto ni tocar otros. La rama de producción está protegida por
  ser la rama por defecto.
- Costo: Cloud Run escala a cero y las ramas de Neon entran en el nivel
  gratuito (hasta 10 ramas); un preview abandonado se borra al cerrar el PR.

<!-- Prueba del preview por PR (ADR 0017). -->
