# 0016. El PDF firmado del consentimiento vive en PostgreSQL, no en Cloud Storage

- Estado: aceptada
- Fecha: 2026-11-30

## Contexto

El plan guardaba los consentimientos firmados en Cloud Storage. Cada PDF pesa
entre 50 y 150 kB (texto, tabla de tratamientos y el trazo de la firma) y es
un expediente: debe quedar aislado por clínica igual que el resto, nunca
cambiarse y no perderse si falla la mitad de una operación.

## Opciones

1. **Cloud Storage.** Barato para archivos grandes. Pero el aislamiento por
   clínica deja de ser RLS: hay que repetirlo con rutas por clínica, URLs
   firmadas y permisos del bucket. Guardar el registro y el archivo son dos
   operaciones sin transacción común: si la segunda falla, queda un
   consentimiento sin PDF o un PDF huérfano.
2. **Columna `bytea` en PostgreSQL.** El PDF entra en la misma transacción que
   el registro, con la misma política RLS y el mismo trigger de solo alta. El
   nivel gratuito de Neon (0,5 GB) alcanza para unos 4 000 consentimientos
   de 120 kB, de sobra para la demo.

## Decisión

Opción 2. El PDF se guarda en `consent.pdf` junto con su huella SHA-256; la
API lo sirve solo a la clínica dueña y al paciente con su sesión del link.

## Consecuencias

- Cero infraestructura nueva y una sola regla de aislamiento para todo.
- Las copias de la base crecen con los PDF. Si una clínica real pasara de unos
  miles de consentimientos, se movería el archivo a Cloud Storage con la
  huella como nombre (direccionado por contenido) y la base guardaría solo la
  huella; el resto del diseño no cambia.
