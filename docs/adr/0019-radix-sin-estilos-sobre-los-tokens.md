# 0019. Radix sin estilos para controles complejos y Recharts para gráficas, con los tokens encima

- Estado: aceptada
- Fecha: 2026-11-30

## Contexto

El panel de la clínica se veía básico: tres cifras y una lista. El dueño pidió
"componentes de dashboard que ya existan y estén muy buenos". El diseño del
proyecto sale de `packages/ui/src/tokens.css` con CSS por módulos, y
`check-tokens.mjs` impide valores sueltos. Los controles nuevos del panel
(indicadores que eligen la gráfica, periodo de 6 o 12 meses) son grupos de
botones con selección única, flechas del teclado y foco itinerante: fáciles de
hacer mal a mano.

## Opciones

1. **shadcn/ui con sus gráficas (Recharts).** A favor: bloques de dashboard muy
   pulidos y conocidos. En contra: trae Tailwind; para no mezclar dos sistemas
   habría que migrar toda la interfaz, y el verificador de tokens dejaría de
   cubrir lo nuevo.
2. **Radix (primitivos sin estilo) con los tokens encima.** A favor: el
   comportamiento accesible (roles, `aria-checked`, flechas, foco) ya resuelto y
   probado; el aspecto sigue siendo "Porcelana" y lo revisa el verificador. En
   contra: el diseño de cada pieza lo hacemos nosotros.
3. **Todo propio.** A favor: cero dependencias. En contra: repetir a mano la
   accesibilidad de cada control complejo, con más riesgo de errores.

## Decisión

Opción 2. Se agrega `@radix-ui/react-toggle-group` para los indicadores y el
periodo del panel. Las gráficas son de una sola serie y se dibujan con HTML y
CSS propios (barras con el color de marca, que pasa 3:1 contra el fondo en
ambos temas), con su tabla para lectores de pantalla.

## Consecuencias

- La identidad visual no cambia y el verificador de tokens cubre todo.
- Cada control complejo nuevo se busca primero en Radix antes de escribirlo.
- Si algún día hacen falta gráficas con varias series, ejes de tiempo o zoom,
  se evalúa una librería de gráficas con su propio ADR (y la paleta categórica
  se valida con un script antes de usarla).

## Revisión (2026-11-30): Recharts para las gráficas

Motivo nuevo: las barras hechas con HTML y CSS se veían planas y el dueño las
rechazó al verlas ("charts buenísimos, no esos planos"). Se adopta Recharts
3.10.1 (fijada; la más nueva tenía días de publicada), la misma base de las
gráficas de shadcn, sin traer Tailwind: área con degradado y curva suave,
tooltip con guía, sparklines en los indicadores y un medidor radial de
aceptación. Los colores se pasan como `var(--color-...)`, así los tokens y el
tema oscuro siguen mandando. Pesa más que lo propio, pero solo se descarga en
el panel. La tabla con los mismos datos se mantiene para lectores de pantalla.
