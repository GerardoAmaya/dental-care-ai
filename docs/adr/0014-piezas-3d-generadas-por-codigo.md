# 0014. Piezas 3D generadas por código, no modelos descargados

- Estado: aceptada
- Fecha: 2026-11-30

## Contexto

El plan pide un visor 3D de la boca sincronizado con el odontograma 2D, cada
corona dividida en cinco superficies que se colorean según los hallazgos, con
menos de 3 MB y respaldo 2D sin WebGL. El plan original suponía modelos GLB por
pieza (32 piezas, cinco mallas por corona) comprimidos con Meshopt (ADR 0006).

## Opciones

1. **Modelos GLB de terceros.** Más realistas, pero hay que encontrar 32 piezas
   con licencia compatible, cortarlas en cinco superficies a mano, mantener
   créditos y vigilar el peso.
2. **Un modelo genérico por tipo de pieza** (incisivo, canino, premolar, molar)
   reutilizado y reflejado. Menos trabajo que 1, pero sigue haciendo falta
   cortar las superficies y licenciar los modelos.
3. **Geometría generada por código** según el tipo de pieza, con las cinco
   superficies como grupos de la malla, asignadas por la orientación de cada
   cara: oclusal hacia el plano de mordida, vestibular hacia afuera, mesial
   hacia la línea media.

## Decisión

Opción 3. Cada corona parte de una caja subdividida que se redondea y se
escala según el tipo de pieza (ancho mesiodistal, alto y profundidad
aproximados a medidas reales); sus caras se agrupan en las cinco superficies
con la misma convención del 2D (`packages/odontogram`). Las raíces son conos
simples. Las piezas se ubican sobre dos arcadas parabólicas.

## Consecuencias

- Cero archivos que descargar: el peso del 3D es el código de three.js y
  React Three Fiber, que se carga solo en las pantallas que lo usan.
- El 3D sale del mismo estado que el 2D y con la misma lógica de superficies:
  no hay dos fuentes de verdad.
- Menos realismo que un modelo escaneado. El objetivo del visor es que el
  paciente ubique cada tratamiento en su boca, no un render anatómico. Si se
  quiere más realismo, la interfaz del visor permite cambiar la geometría por
  modelos GLB más adelante sin tocar el resto.
- Sin créditos de terceros que mantener para el 3D.
