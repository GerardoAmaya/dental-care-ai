# 0012. Eventos del odontograma y proyección mantenida por trigger

- Estado: aceptada
- Fecha: 2026-11-30

## Contexto

ADR 0002 decidió guardar los hallazgos como eventos inmutables con una
proyección de lectura. Faltaba decidir la forma del evento, cómo se mantiene
la proyección y cómo se evita duplicar eventos cuando la red repite una
petición.

## Opciones

1. **La API actualiza la proyección** después de insertar cada evento. Simple,
   pero cualquier otro escritor (la semilla, un script) puede olvidarlo y dejar
   la proyección desincronizada.
2. **Trigger de la base** que actualiza la proyección en la misma transacción
   del evento.
3. **Sin proyección:** plegar todos los eventos en cada lectura. Correcto pero
   cada lectura crece con la historia del paciente.

## Decisión

Opción 2.

- Un evento es una operación: `record` (registra un hallazgo o cambia su
  estado) o `remove`. La llave es pieza, superficie (vacía si es de pieza
  completa) y condición; una superficie puede tener varias condiciones.
- El trigger `finding_event_projection` hace upsert o borrado en
  `finding_state`. Corre con los permisos de quien inserta: RLS aplica igual.
- Deshacer es otro evento, el inverso, calculado con `inverseOf` sobre el
  estado anterior (`packages/shared/src/chart.ts`).
- Idempotencia: cada lote trae un `batchId` generado en el navegador, con
  `UNIQUE (batch_id, seq)`. Si el lote ya entró, la API responde el estado
  actual sin insertar.
- Inmutabilidad en dos barreras: el rol de la API no tiene UPDATE ni DELETE, y
  un trigger rechaza ambos incluso al dueño.
- Integridad entre clínicas: llaves foráneas compuestas con `clinic_id`, así una
  visita o un evento no pueden apuntar a otra clínica ni saltando RLS.

## Consecuencias

- La proyección es un caché: admite DELETE (quitar un hallazgo) y se puede
  reconstruir desde los eventos.
- La línea de tiempo de la fase 5 sale de plegar los eventos hasta una visita
  con la misma función pura que ya usan la API y la web.
- Lógica en SQL: se prueba con tests de API contra Postgres, no con unitarios.
