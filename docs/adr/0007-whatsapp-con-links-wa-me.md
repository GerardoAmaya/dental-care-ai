# 0007. WhatsApp con links wa.me, sin la API de Meta

- Estado: aceptada
- Fecha: 2026-11-29

## Contexto

El link del paciente y los recordatorios se mandan por WhatsApp. La API
oficial (Cloud API) exige una app de Meta; con el número de prueba solo puede
escribir a 5 teléfonos registrados, y quitar ese límite exige verificar la
empresa y el número. smart-report-ia ya descartó WhatsApp por ese trámite.

## Opciones

1. **Cloud API con número de prueba.** Envío automático, pero solo a 5
   teléfonos: un visitante de la demo no recibiría nada.
2. **Proveedor intermediario (Twilio y similares).** Mismo trámite de Meta
   detrás, y costo por mensaje.
3. **Link `wa.me` con el mensaje ya escrito.** El dentista toca un botón y se
   abre su propio WhatsApp con el texto y el link del paciente. Funciona para
   cualquiera, sin cuenta ni costo.

## Decisión

Opción 3, detrás de una interfaz de envío (`MessageChannel`), para que un
adaptador de API pueda agregarse después sin tocar el resto.

## Consecuencias

- El envío lo confirma una persona: encaja con el "recordatorio de un clic".
- No hay confirmación de entrega; se registra que se generó el link y cuándo.
- El texto del mensaje se arma en el idioma del paciente y sin datos clínicos:
  solo el nombre de la clínica y el link.
