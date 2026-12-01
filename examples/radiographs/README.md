# Radiografías de ejemplo

Panorámicas sintéticas para probar la lectura con IA subiendo una imagen.
Las genera `apps/api/scripts/example-radiographs.ts` con el mismo generador
de la app (ADR 0018); no son de pacientes reales. Como son sintéticas, de cada
una se sabe qué caries esconde: abajo está la respuesta para comparar.

## Cómo probarlas

1. Entra con "Probar la demo" y abre un paciente.
2. Toca "Empezar la consulta de hoy".
3. En "Asistentes de IA", abre la pestaña "Radiografía".
4. Toca "Subir una radiografía", elige una de estas imágenes y luego "Leer con IA".
5. Compara lo que propone con la respuesta de abajo. Nada entra al odontograma
   hasta que lo confirmes.

Al subir una imagen la app no conoce la respuesta, así que no muestra la
calificación (eso solo pasa con "Usar una radiografía de ejemplo"). La imagen
se manda a la IA para leerla y no se guarda.

Si el paciente tiene el odontograma vacío, la IA también propone lo que ya
está hecho y se ve en la placa (coronas, resinas, endodoncias, ausencias) como
"existente". Es lo esperado: no son caries.

Medido el 2026-12-01 en producción, subiendo las cuatro a un paciente sin
hallazgos: encontró las 6 caries ocultas, 0 falsas alarmas en el control, de 4
a 9 segundos por imagen.

## 01-adulto-dos-caries.png

Adulto sin trabajos previos, dos caries ocultas. El caso más fácil: dos caries claras y nada más en la boca.

- Dificultad: fácil.
- Lo que la IA debería encontrar: caries en 16 oclusal, caries en 36 distal.

## 02-restauraciones-y-una-caries.png

Restauraciones existentes y una caries nueva. Las resinas y la corona se ven claras en la placa: no son caries. La IA no debería proponerlas.

- Dificultad: fácil.
- Lo que la IA debería encontrar: caries en 24 mesial.

## 03-caso-dificil.png

Caso difícil: endodoncia, ausencia y tres caries tenues. Nivel difícil: imagen más borrosa, caries tenues y sombras cervicales que parecen caries pero no lo son.

- Dificultad: difícil.
- Lo que la IA debería encontrar: caries en 17 mesial, caries en 25 oclusal, caries en 47 distal.

## 04-sin-caries.png

Control: boca con trabajos y ninguna caries. Sirve para ver las falsas alarmas: lo correcto es que la IA no encuentre nada nuevo.

- Dificultad: difícil.
- Lo que la IA debería encontrar: Ninguna.

Para regenerarlas: `pnpm --filter @dental/api exec tsx scripts/example-radiographs.ts`.
