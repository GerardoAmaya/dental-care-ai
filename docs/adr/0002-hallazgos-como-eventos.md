# 0002. Hallazgos guardados como eventos, con una proyección de lectura

- Estado: aceptada
- Fecha: 2026-11-29

## Contexto

El plan pide tres cosas que dependen de la historia de la boca: la línea de
tiempo entre visitas, la auditoría de quién cambió qué y el deshacer. Además,
un expediente clínico no debe perder información: si una caries se registró
por error, lo correcto es dejar constancia de la corrección, no borrarla.

## Opciones

1. **Una fila por pieza y superficie, con UPDATE.** Simple y rápido de leer,
   pero la historia se pierde; habría que reconstruirla desde el AuditLog, que
   no está hecho para eso.
2. **Tabla de estado más tabla de historial (copia en cada cambio).** Se
   conserva la historia, pero hay dos fuentes de verdad que pueden divergir.
3. **Eventos inmutables (`FindingEvent`) y una proyección de lectura.** Los
   eventos son la única verdad; la proyección es un caché que se puede
   reconstruir.

## Decisión

Opción 3. Cada alta, cambio o baja de un hallazgo es un `FindingEvent` con
autor, visita y momento. El estado de la boca en cualquier visita se calcula
plegando los eventos hasta esa visita. El estado actual se guarda además en una
tabla de proyección, actualizada en la misma transacción que el evento.

## Consecuencias

- La línea de tiempo y el historial por pieza salen gratis de los eventos.
- Deshacer es agregar el evento inverso, no borrar.
- La tabla de eventos solo admite INSERT: se revoca UPDATE y DELETE al rol de la
  API y un test lo comprueba.
- La función que pliega eventos vive en `packages/shared` y se prueba con
  Vitest; la proyección se valida contra ella en un test de API.
- Costo: escribir un evento toca dos tablas. Aceptable con el volumen de una
  clínica.
