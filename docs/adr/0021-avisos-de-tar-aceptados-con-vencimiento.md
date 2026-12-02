# 0021. Aceptar los avisos de tar 7 hasta que tar 8 cumpla dos semanas

- Estado: aceptada
- Fecha: 2026-12-02

## Contexto

El 2 de diciembre `pnpm audit` empezó a fallar el CI con 14 avisos nuevos (13
altos, 1 moderado), todos sobre `tar` 7.5.21. `tar` llega por un solo camino:
`@vercel/nft` > `@mapbox/node-pre-gyp` > `tar`. `nft` arma el empaquetado de la
API (ADR 0020) al construir la imagen.

- `nft` usa `node-pre-gyp` solo para ubicar binarios nativos; no instala ni
  descomprime nada. `tar` no se ejecuta sobre archivos de terceros.
- Corre en el CI y en el Dockerfile al construir, sobre archivos del repo.
  `tar` no entra en la imagen que corre en Cloud Run.
- Todos los avisos se corrigen en `tar` 8. La 8.0.0 salió el 28 de noviembre y
  la 8.0.5 el 2 de diciembre: ninguna cumple la regla de dos semanas para una
  versión nueva.

## Opciones

1. **Quitar `@vercel/nft`** y copiar los paquetes externos completos, siguiendo
   sus `package.json`. Elimina `tar` del árbol, pero cambia un empaquetado
   recién medido (ADR 0020) y lo agranda; habría que medir otra vez el
   arranque en frío.
2. **Ignorar esos 14 avisos en `pnpm audit`, por número y con fecha de
   vencimiento.** Rápido y sin cambiar la imagen. Deja una excepción abierta
   que hay que acordarse de cerrar.
3. **Forzar `tar` 8.0.5.** Corrige, pero rompe la regla de dos semanas con una
   versión mayor de días de vida.

## Decisión

Opción 2: `auditConfig.ignoreGhsas` en `pnpm-workspace.yaml` con los 14 números
de aviso. Se ignoran por aviso y no por paquete, así que cualquier aviso nuevo,
de `tar` o de otro paquete, vuelve a fallar el CI.

## Consecuencias

- El CI vuelve a pasar sin tocar el empaquetado ni la imagen.
- Vence el 2026-12-16, cuando `tar` 8.0.5 cumple dos semanas: ese día se
  cambia el override `'@mapbox/node-pre-gyp>tar'` a `tar` 8, se borra la lista
  de `ignoreGhsas` y se comprueba que `nft` sigue empaquetando la API.
- Si `@vercel/nft` pasa a depender de `tar` 8 antes, se quita el override y la
  lista en ese momento.
- Si `tar` 8 rompe a `node-pre-gyp`, se toma la opción 1.
