# 0008. Firma PAdES propia del lado de la clínica

- Estado: aceptada
- Fecha: 2026-11-29

## Contexto

El consentimiento informado se firma en el celular del paciente, y el PDF final
se sella con firma electrónica de la clínica para que cualquier cambio
posterior sea detectable.

## Opciones

1. **API de firma comercial (Dropbox Sign, DocuSign y similares).** Las versiones
   gratuitas de prueba ponen marca de agua o no sirven para firmar en producción.
2. **DocuSeal alojado por nosotros.** Gratis y de código abierto, pero es otro
   servicio que desplegar y vigilar, y no se confirmó que produzca PAdES.
3. **Firma propia con `pdf-lib` y `@signpdf`.** PAdES básico con el certificado
   de la clínica guardado en Secret Manager, sin dependencias externas.

## Decisión

Opción 3. El servidor arma el PDF del consentimiento (texto, etapa, ítems,
precio, trazo de la firma del paciente, hora e IP), calcula su huella SHA-256,
lo firma con el certificado de la clínica y lo guarda en Cloud Storage.

## Consecuencias

- Adobe Reader detecta cualquier modificación posterior a la firma.
- El certificado de la demo es autofirmado, así que Reader muestra la
  identidad como no verificada. El README lo aclara: una firma con validez
  legal plena requiere un proveedor de certificación acreditado, y el diseño
  permite cambiar el certificado sin tocar el código.
- La llave privada nunca sale de Secret Manager ni se escribe en disco.
