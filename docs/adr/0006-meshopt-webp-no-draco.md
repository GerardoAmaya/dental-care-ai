# 0006. Modelos 3D con Meshopt y WebP, no Draco

- Estado: aceptada
- Fecha: 2026-11-29

## Contexto

El plan original decía Draco. El presupuesto es de menos de 3 MB para todos los
modelos, y la CSP del sitio debe ser estricta (solo mismo origen).

## Opciones

1. **Draco.** Buena compresión de geometría, pero el decodificador se descarga
   por defecto desde gstatic, lo que obliga a abrir `script-src` y
   `connect-src` a un tercero (riesgo A08 de integridad), o a alojar el WASM.
2. **Meshopt + WebP.** Compresión comparable, decodificador pequeño que drei ya
   incluye, texturas WebP. Es lo que usan airspace-wear y portal-towers.

## Decisión

Meshopt (`EXT_meshopt_compression`) y texturas WebP (`EXT_texture_webp`),
generados con gltf-transform.

## Consecuencias

- La CSP queda en mismo origen, sin excepciones para decodificadores.
- El pipeline de modelos (fase 2) reutiliza el enfoque de airspace-wear.
