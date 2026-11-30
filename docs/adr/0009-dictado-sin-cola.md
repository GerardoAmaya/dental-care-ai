# 0009. Dictado con respuesta en vivo, sin cola

- Estado: aceptada
- Fecha: 2026-11-29

## Contexto

El plan original enviaba los trabajos de IA por Cloud Tasks. Pero en el dictado
el dentista espera la vista de diferencias frente al paciente: es una
interacción, no un trabajo de fondo. waypoint llegó a la misma conclusión con
su generación de itinerarios.

## Opciones

1. **Cloud Tasks para todo trabajo de IA.** Reintentos gratis, pero agrega
   latencia y un canal extra (sondeo o SSE) para devolver el resultado.
2. **Petición con streaming (SSE).** La propuesta aparece a la vista mientras
   se genera, con una sola petición.

## Decisión

Petición con streaming para el dictado y la nota clínica. Cloud Tasks (nivel
gratuito de un millón de operaciones al mes) entra solo cuando exista un trabajo
de fondo real, decidido con el caso a la vista.

## Consecuencias

- La petición respeta el tiempo máximo de Cloud Run; el audio tiene un tope de
  duración.
- Si una llamada al modelo falla, el dentista ve el error y reintenta; nada se
  guarda a medias, porque nada se guarda sin su confirmación.
