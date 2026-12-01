# 0018. Radiografía con IA: banco de pruebas sintético y siempre como sugerencia

- Estado: aceptada
- Fecha: 2026-12-01

## Contexto

La fase 7 del plan agrega la lectura de radiografías con IA. Para decir qué tan
bien funciona hace falta saber qué hay en cada imagen, y no hay panorámicas
reales con datos de pacientes que se puedan usar en un proyecto de portafolio.
Además, una lectura automática nunca debe pasar por diagnóstico.

## Opciones

1. **Dataset público de panorámicas anotadas.** Mediciones sobre imágenes
   reales, pero hay que revisar licencias de datos médicos, preparar
   anotaciones en FDI y, para un modelo propio, entrenar con GPU. Es un
   proyecto aparte.
2. **Panorámicas sintéticas desde el odontograma.** Se dibuja la boca del
   paciente (piezas, raíces, restauraciones, coronas, endodoncias, implantes,
   ausencias) y se esconden caries al azar: la respuesta se conoce siempre y
   cada caso se reproduce con su semilla. No mide la lectura de una
   radiografía real.
3. **Sin medir.** Mostrar la lectura sin cifras. No cumple la regla de
   respaldar decisiones con lo medido.

## Decisión

Opción 2 para esta fase, con Claude (visión, salida estructurada, esfuerzo
medio) y el mismo flujo del dictado: la IA propone, el doctor marca y
confirma, el hallazgo entra con origen `radiograph`, y la imagen no se guarda.
Dos niveles: fácil (caries claras) y difícil (caries pequeñas y de poco
contraste, más desenfoque y "burnout cervical", la sombra normal junto al
cuello del diente que en radiografías reales provoca falsos positivos). La
opción 1 queda como siguiente paso.

## Consecuencias

- Medido el 1 de diciembre de 2026 (12 casos por corrida, 1 a 3 caries ocultas
  por caso, `pnpm --filter @dental/api eval:radiograph`):

  | Corrida                                                      | Ocultas encontradas | Superficie correcta | Falsas alarmas | Mediana |
  | ------------------------------------------------------------ | ------------------- | ------------------- | -------------- | ------- |
  | Fácil, odontograma solo con trabajo previo                   | 24 de 24 (100 %)    | 24 de 24            | 0              | 5,0 s   |
  | Difícil, odontograma solo con trabajo previo, esfuerzo bajo  | 19 de 24 (79 %)     | 19 de 19            | 0              | 3,8 s   |
  | Difícil, odontograma solo con trabajo previo, esfuerzo medio | 22 de 24 (92 %)     | 22 de 22            | 0              | 5,9 s   |
  | Difícil, con caries ya registradas y tratamientos planeados  | 19 de 24 (79 %)     | 19 de 19            | 0              | 5,8 s   |

| Fácil, con caries ya registradas y tratamientos planeados | 24 de 24 (100 %) | 24 de 24 | 0 | 5,6 s |

Las dos últimas son las más parecidas a un paciente real. Los fallos se concentran
en caries muy pequeñas y de poco contraste. En ningún caso el burnout
cervical produjo una falsa alarma.

- Dos correcciones salieron de probar con un paciente real de la demo: el
  generador dibujaba como existentes los tratamientos planeados (una
  radiografía solo muestra lo que hay), y el prompt se leía como "ignora una
  pieza que ya tiene una caries registrada". Las dos están corregidas y la
  primera tiene su prueba.
- Una tercera salió de las capturas del README: la IA describía lo que veía en
  inglés aunque la interfaz estuviera en español. Ahora la web manda el idioma
  y el mensaje lo pide; medido otra vez, las cifras no cambiaron (24 de 24 en
  fácil y 19 de 24 en difícil, sin falsas alarmas).
- La cifra sintética no es la de una radiografía real: el caso de estudio lo
  dice así. Medir sobre imágenes reales (opción 1) es el paso siguiente.
- La interfaz dice "sugerencia, no diagnóstico", la radiografía de ejemplo
  muestra su calificación y sus respuestas, y nada se registra sin el doctor.
