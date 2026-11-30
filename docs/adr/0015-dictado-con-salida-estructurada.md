# 0015. Dictado: voz a texto en el servidor y Claude con salida estructurada

- Estado: aceptada
- Fecha: 2026-11-30

## Contexto

El dentista dicta lo que encuentra y la IA lo convierte en hallazgos del
odontograma. Tres decisiones con alternativas: dónde se hace la voz a texto,
cómo se garantiza que lo que devuelve el modelo sea un hallazgo válido, y cómo
se prueba el flujo sin pagar ni depender de la red en CI.

## Opciones

Voz a texto:

1. **Web Speech API del navegador.** Gratis y sin servidor, pero no existe en
   Firefox, en Chrome manda el audio a Google sin que la app lo controle, y el
   resultado cambia según el navegador.
2. **Google Speech-to-Text desde la API.** Un solo proveedor, 60 minutos
   gratis al mes, autenticado con la cuenta de servicio de Cloud Run (sin
   llaves), con frases del dominio para que reconozca "oclusal" o
   "endodoncia". Exige grabar en Opus (WebM u Ogg): Safari sin soporte de
   MediaRecorder en esos formatos no ve el botón de grabar.

Interpretación:

1. **Texto libre y expresiones regulares.** Frágil ante la forma de hablar.
2. **Claude con salida estructurada** (esquema JSON de la respuesta) y un
   esquema plano propio: pieza, superficie o "none", condición, estado y la
   cita textual. La regla de dominio se aplica después con el esquema
   compartido (`packages/shared`): lo que no pasa queda como "no reconocido" y
   el doctor lo ve.

Pruebas:

1. **Grabar respuestas del modelo.** Se vuelven viejas con cada cambio de
   prompt.
2. **Un intérprete por reglas con la misma interfaz** (`AI_PROVIDER=fake`,
   prohibido en producción) para las pruebas de API y de navegador, y una
   evaluación aparte contra el modelo real (`pnpm --filter @dental/api
eval:dictation`), que se corre a mano porque cuesta tokens.

## Decisión

Speech-to-Text en el servidor, opcional (sin él, el doctor escribe o pega el
dictado), y Claude (`claude-opus-5-5`, esfuerzo bajo) con salida estructurada y
streaming. La API nunca escribe hallazgos: devuelve propuestas y la web manda
solo lo que el doctor deja marcado, como un lote normal marcado
`source = dictation`. Las pruebas usan el intérprete por reglas.

## Consecuencias

- Medido el 30 de noviembre de 2026 con 12 dictados (dos fuera de catálogo y
  uno con instrucciones inyectadas): 12 de 12 exactos, precisión y
  exhaustividad del 100 %, mediana de 2,1 s por dictado y primera propuesta
  en 1,3 a 2,3 s. La primera corrida dio 11 de 12: no suponía la superficie
  oclusal en los sellantes; se agregó esa regla al prompt. Ese caso ya no es
  una prueba independiente: la evaluación necesita casos nuevos antes de
  cambiar otra regla.
- Al modelo va el dictado y el odontograma actual, nunca el nombre, la fecha
  de nacimiento ni otro dato que identifique al paciente. La nota clínica se
  redacta desde el odontograma, no desde el audio.
- Si el modelo declina, la API reintenta con el modelo de respaldo que elige
  Anthropic (`fallbacks: "default"`); si todo falla, el doctor ve el error y
  registra a mano. Nada se guarda a medias.
- Costo acotado: 30 llamadas por persona cada 10 minutos y 300 por clínica al
  día, en memoria por instancia, como el resto de los límites.
- Cambiaría a la Web Speech API si Speech-to-Text deja de ser gratuito para
  este volumen, y a un modelo más barato si la evaluación muestra la misma
  exactitud con él.
