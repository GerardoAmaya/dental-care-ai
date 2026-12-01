# 0020. Arranque en frío de la API: despertarla antes de entrar y empaquetarla, sin instancias fijas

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

## Revisión (2026-12-01): la API se empaqueta

Motivo nuevo, medido después de desplegar las opciones 2 y 3: el arranque con
más CPU no mostró mejora (dos arranques de despliegue de 19,5 y 23,1 s), y el
registro de arranque dice que Node tardó 19,2 s en quedar listo de los 20 s de
la instancia. El tiempo se iba dentro de Node, no en encender el contenedor.
La misma imagen con un CPU en local quedaba lista en 1,7 s: la diferencia es
que en Cloud Run cada archivo que se lee al arrancar una instancia nueva cuesta
mucho más, y la API leía unos 2,300 de una imagen con 31,819 (la web, con
1,589 archivos, arranca en unos 2,5 s).

Se adopta la opción 4: `apps/api/scripts/bundle.mjs` junta la salida de tsc
con esbuild en `main.mjs` e `instrumentation.mjs` (tsc conserva la metadata de
decoradores que Nest necesita) y copia con `@vercel/nft` solo lo que queda
fuera del paquete: `express` y `pg` (OpenTelemetry los parchea al cargarse) y
los módulos nativos. Las pruebas del navegador corren contra la API
empaquetada, igual que producción.

| Imagen de la API     | Archivos | Tamaño | Lista con 1 CPU en local |
| -------------------- | -------- | ------ | ------------------------ |
| Antes (node_modules) | 31,819   | 499 MB | 2,4 s                    |
| Empaquetada          | 275      | 187 MB | 1,1 s (Node: 0,7 s)      |

El resultado en Cloud Run se agrega aquí al medirlo.

Las trazas de Express no salían ni antes del paquete: OpenTelemetry solo
parchea lo que se carga con `require`, y Nest importa `express` con `import` de
ESM, que no pasa por esos ganchos (`pg` sí se carga con `require`). El script
del paquete cambia ese import por un `require` con las mismas exportaciones.
Ahora salen las de middleware y rutas, y la traza de entrada lleva la ruta en
su nombre (`GET /v1/patients`).

## Consecuencias

- Se mide otra vez en los logs después de desplegar; los resultados van abajo.
- Si con las dos el login en frío sigue arriba de unos 3 s, el paso siguiente
  es la opción 4; la 1 solo si el proyecto deja de ser una demo.
- `/v1/wake` es una ruta pública más: está en el inventario OpenAPI y tiene su
  prueba. No devuelve datos.
