# 0013. Dinero en centavos enteros y precio copiado al proponer

- Estado: aceptada
- Fecha: 2026-11-30

## Contexto

Los presupuestos suman precios de tratamientos, y la fase 4 cobra por etapas.
Los decimales binarios (`0.1 + 0.2`) acumulan errores, y un precio que cambia
después de proponer un plan no debe cambiar lo que el paciente aceptó.

## Opciones

1. **`number` con decimales.** Simple; errores de redondeo en sumas.
2. **`Decimal` de la base y una librería de decimales.** Exacto, pero una
   dependencia más y conversiones en cada capa.
3. **Centavos enteros** en la base, la API y la web, y formato solo al mostrar.

## Decisión

Opción 3. Columnas `price_cents` enteras con `CHECK` (0 a USD 100 000), esquemas
Zod con `int`, y `formatMoney` en la web con la convención de El Salvador
("$1,540"). Una sola moneda: USD.

## Consecuencias

- El presupuesto se calcula con `buildQuote` (`packages/shared`), igual en la
  API y en la web. Un tratamiento sin precio no suma cero en silencio: se
  informa en `missingPrices`.
- En la fase 4, cada ítem del plan guarda una copia del precio al proponerse:
  cambiar la lista de precios no altera planes ya propuestos.
