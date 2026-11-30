# 0003. Aislamiento por clínica con RLS y Prisma

- Estado: aceptada
- Fecha: 2026-11-29

## Contexto

Es software multi-clínica con datos de salud. Un solo `where` olvidado en la
API expone expedientes de otra clínica (BOLA, el primer riesgo de OWASP API
Top 10). La validación en la API es necesaria pero no basta: depende de que
nadie se equivoque nunca.

Row Level Security en PostgreSQL agrega una segunda barrera, pero Prisma no la
maneja sola: usa un pool de conexiones, y una variable de sesión fijada en una
petición puede quedar en la conexión que use la siguiente. Además, en Postgres
el rol dueño de una tabla se salta RLS por defecto.

## Opciones

1. **Solo validación en la API.** Simple; un error es una fuga.
2. **RLS con `SET` de sesión.** Con pool de conexiones, el valor se filtra a
   otras peticiones. Descartada.
3. **RLS con `SET LOCAL` dentro de una transacción por petición.** El valor vive
   solo en esa transacción; funciona también con el pooler de Neon en modo
   transacción.
4. **Una base o un esquema por clínica.** Aislamiento fuerte, pero migraciones
   y costo multiplicados. Desproporcionado para este alcance.

## Decisión

Opción 3, además de la validación en la API:

- Un cliente con alcance de clínica (extensión de Prisma) envuelve cada
  operación en una transacción que primero ejecuta
  `SELECT set_config('app.clinic_id', $1, true)`.
- Las políticas comparan `clinic_id` con `current_setting('app.clinic_id')`.
- La API se conecta con un rol propio (`dental_app`) que no es dueño de las
  tablas; las migraciones corren con el dueño. Las tablas usan
  `FORCE ROW LEVEL SECURITY`.
- Sin `app.clinic_id` fijado, las políticas no devuelven filas: falla cerrado.

## Consecuencias

- Un test de CI entra como una clínica e intenta leer un paciente de otra, por
  la API y directo en la base con el rol de la app: espera cero filas.
- Las rutas que no tienen clínica usan funciones `SECURITY DEFINER` acotadas
  en el esquema `app_auth` (login, perfil, emitir, rotar y revocar refresh
  tokens). El rol de la API no tiene ningún privilegio sobre `user` ni
  `refresh_token`: el hash de la contraseña solo sale por `login_lookup`.
- Esas funciones corren como el dueño, y `FORCE` también aplica al dueño: no
  pueden leer tablas de clínica sin fijar `app.clinic_id`. Por eso
  `user_profile` no hace JOIN con `clinic`.
- En local el dueño (`dental_owner`) no es superusuario, igual que en Neon. Con
  el superusuario de Docker, RLS no aplica y los errores quedarían escondidos;
  así se detectó el JOIN de `user_profile` antes de llegar a Neon.
- Costo: una transacción por petición. Medirlo en la fase 1.
