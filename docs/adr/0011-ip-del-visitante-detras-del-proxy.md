# 0011. IP del visitante detrás del proxy de la web

- Estado: aceptada
- Fecha: 2026-11-29

## Contexto

El navegador habla con la API a través de la web (`/api/v1`, ADR 0005). Desde la
API, todas esas peticiones llegan con la IP de salida de la web. El límite de
peticiones por IP juntaba entonces a todos los visitantes en un solo cupo: un
usuario podía bloquear el login de otro, y la demo de un clic se agotaba para
todos con diez peticiones. El pentest del 29 de noviembre lo marcó como P-04.

Next 16 no agrega la IP del visitante al reenviar (su proxy no usa `xfwd`) y
deja pasar el `X-Forwarded-For` que mande el cliente, que es falsificable.

## Opciones

1. **`trust proxy` en la API y confiar en `X-Forwarded-For`.** Simple, pero la
   API es pública: cualquiera la llama directo con una IP inventada en esa
   cabecera y evade el límite, o pone la IP de una víctima para bloquearla.
2. **API privada con IAM de Cloud Run y la web como única entrada.** La más
   fuerte, pero la web tendría que firmar cada petición con un token de
   identidad y el límite seguiría necesitando la IP real.
3. **Cabecera propia firmada con una llave compartida.** La web toma la IP que
   agregó el balanceador de Cloud Run (el último valor de `X-Forwarded-For`),
   la manda en `x-client-ip` junto con `x-proxy-key`, y descarta cualquier copia
   que mande el cliente. La API solo cree esa cabecera si la llave coincide
   (comparación de tiempo constante); si no, usa `req.ip` con un salto de
   confianza.

## Decisión

Opción 3. La llave vive en Secret Manager y solo la leen las cuentas de servicio
de la web y la API.

## Consecuencias

- Cada visitante tiene su propio cupo, y la cabecera sin llave no sirve para
  evadir el límite (`apps/api/test/proxy-ip.e2e-spec.ts`).
- Supone que el balanceador de Cloud Run agrega la IP real al final de
  `X-Forwarded-For`. Se verifica en el primer despliegue con dos visitantes.
- Si se filtra la llave, un atacante podría elegir su IP aparente: se rota
  regenerando el secreto con Terraform.
- La opción 2 queda como mejora si la API deja de necesitar ser pública.
