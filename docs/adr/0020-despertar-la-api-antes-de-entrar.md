# 0020. Despertar la API antes de entrar y arrancar con más CPU, sin instancias fijas

- Estado: aceptada
- Fecha: 2026-12-01

## Contexto

Cloud Run apaga la API cuando no hay visitas (`min_instance_count = 0`, nivel
gratuito). El dueño notó que "Probar la demo" tardaba en entrar. Medido en los
logs de producción: en tres días la API arrancó en frío 39 veces, con mediana
de 14,3 s (de 10,5 a 20,4 s) entre "Starting new instance" y la API lista, y
el login de la demo en frío tardó 16,8 s. Con la API encendida, el mismo login
completo (hasta ver la lista de pacientes) tarda de 0,8 a 1,4 s. La portada no
llama a la API, así que la API seguía dormida hasta el clic.

## Opciones

1. **Una instancia siempre encendida (`min_instance_count = 1`).** A favor:
   cero arranques en frío. En contra: sale del nivel gratuito, unos dólares al
   mes por una demo con pocas visitas.
2. **Despertar la API al abrir la portada o el login.** A favor: gratis; el
   arranque ocurre mientras el visitante lee. En contra: si alguien entra
   directo y toca el botón en el primer segundo, todavía espera.
3. **Arranque con más CPU (`startup_cpu_boost`).** A favor: acorta el arranque
   mismo; solo se cobran esos segundos. En contra: no lo elimina.
4. **Adelgazar el arranque (menos dependencias, empaquetar la API).** A favor:
   ataca la causa. En contra: más trabajo y riesgo; se deja para después de
   medir 2 y 3.

## Decisión

Opciones 2 y 3 juntas. La web llama a `GET /v1/wake` (pública, sin respuesta,
con límite por IP) al abrir la portada y el login: enciende la API y despierta
Neon con un `SELECT 1`. Terraform activa `startup_cpu_boost` en la API y la
web.

## Consecuencias

- Se mide otra vez en los logs después de desplegar; los resultados van abajo.
- Si con las dos el login en frío sigue arriba de unos 3 s, el paso siguiente
  es la opción 4; la 1 solo si el proyecto deja de ser una demo.
- `/v1/wake` es una ruta pública más: está en el inventario OpenAPI y tiene su
  prueba. No devuelve datos.
