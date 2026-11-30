# 0010. Stripe en modo prueba como único adaptador de pago

- Estado: aceptada
- Fecha: 2026-11-29

## Contexto

El pago por etapas va detrás de una interfaz `PaymentProvider`. Se evaluó
agregar Wompi El Salvador como segundo adaptador local.

## Opciones

1. **Stripe en modo prueba.** Cualquier visitante de la demo puede pagar con la
   tarjeta de prueba 4242, sin activar una cuenta real.
2. **Wompi El Salvador.** Integración técnica sencilla (OAuth client credentials,
   enlace de pago, webhooks), pero exige registrarse como comercio con DUI, NIT
   y una cuenta del Banco Agrícola, y no se encontró un entorno de pruebas
   documentado.

## Decisión

Solo Stripe en modo prueba. La configuración rechaza cualquier llave que no sea
de prueba.

## Consecuencias

- La interfaz `PaymentProvider` se mantiene, para que otro adaptador entre sin
  tocar el dominio.
- Si el dueño abre una cuenta de comercio en el Banco Agrícola, se revisa esta
  decisión.
