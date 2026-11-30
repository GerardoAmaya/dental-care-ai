# 0005. Autenticación propia con access token corto y refresh token rotativo

- Estado: aceptada
- Fecha: 2026-11-29

## Contexto

El plan pide refresh tokens rotativos y roles por clínica (dueño, dentista,
asistente), y la autenticación es parte de lo que se quiere mostrar y probar
en CI.

## Opciones

1. **Proveedor externo (Auth0, Clerk).** Menos código, pero la parte que se
   quiere demostrar queda fuera del repositorio y los niveles gratuitos limitan.
2. **Librería integrada (Better Auth).** Buena opción, ya usada en airspace-wear,
   pero las sesiones viven en el servidor de la web y aquí la autoridad es la API.
3. **Autenticación propia en la API.** Contraseñas con argon2id, access token
   JWT de 15 minutos y refresh token opaco de un solo uso, guardado como hash,
   con familia y detección de reuso.

## Decisión

Opción 3. El refresh token viaja en una cookie `HttpOnly`, `Secure`,
`SameSite=Strict`, con ruta acotada al endpoint de refresco. Cada uso emite uno
nuevo e invalida el anterior; si se presenta uno ya usado, se revoca toda la
familia (señal de robo).

## Consecuencias

- Tests en CI: reuso de refresh token revoca la familia, token vencido falla,
  rol insuficiente da 403, límite de intentos en el login.
- El usuario de demo de un clic emite una sesión normal sobre datos ficticios.
- Más código propio que mantener; se compensa con tests.
