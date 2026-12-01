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
2. **Identidad aparte en el mismo proyecto.** Pool de federación propio y una
   cuenta limitada a servicios `pr-*` con una condición IAM sobre el nombre.
   Se probó y no funciona: IAM no expone el nombre de un servicio de Cloud Run
   a las condiciones (el Policy Troubleshooter evaluó las cuatro variantes del
   nombre como falsas), y crear un servicio se autoriza sobre la región.
3. **Proyecto de GCP aparte para previews.** Pool de federación propio, una
   cuenta que administra Cloud Run solo en ese proyecto, cuenta de ejecución sin
   permisos y llave de Neon limitada al proyecto de Neon. Cada rama de Neon
   recibe contraseñas propias.
4. **Sin previews.** Las pruebas de navegador del CI ya cubren el flujo, pero
   no hay una URL para revisar a mano un cambio antes de fusionarlo.

## Decisión

Opción 3, en el proyecto `dental-care-ai-pr` (misma cuenta de facturación).
Las imágenes se suben al repositorio de producción con etiquetas `pr-N` y el
proyecto de previews solo puede leerlas. El preview usa una rama de Neon copiada de producción (solo datos
ficticios), con la contraseña del dueño cambiada en la rama y una contraseña
nueva para `dental_app`. Corre sin IA, sin pagos ni voz a texto, con
certificado y `JWT_SECRET` desechables. Solo PRs de este repositorio abiertos
por el dueño; ni forks ni Dependabot. Al cerrar el PR se borran los servicios y
la rama.

## Consecuencias

- Un PR no puede tocar producción: en el proyecto de producción la cuenta de
  previews solo puede subir imágenes; no ve los servicios `api` y `web`, no
  lee Secret Manager y no conoce ninguna contraseña de producción.
- Un proyecto no cuesta por existir y el nivel gratuito de Cloud Run es por
  cuenta de facturación: los previews comparten el cupo gratuito de producción.
- La URL de la base del preview va como variable de entorno del servicio (no
  en Secret Manager): es de una rama desechable con contraseñas propias.
- La llave de Neon de previews puede crear y borrar ramas del proyecto, no
  borrar el proyecto ni tocar otros. La rama de producción está protegida por
  ser la rama por defecto.
- Costo: Cloud Run escala a cero y las ramas de Neon entran en el nivel
  gratuito (hasta 10 ramas); un preview abandonado se borra al cerrar el PR.

<!-- Prueba del preview por PR (ADR 0017). -->
