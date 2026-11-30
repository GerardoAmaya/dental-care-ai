# 0001. Monorepo con pnpm y Turborepo

- Estado: aceptada
- Fecha: 2026-11-29

## Contexto

La web y la API comparten los esquemas Zod, los tipos y el catálogo FDI. Si
viven en repositorios distintos, el contrato se copia y tarde o temprano se
desincroniza: la API acepta una superficie que la web no sabe dibujar.

## Opciones

1. **Dos repositorios y un paquete publicado.** Versiones explícitas, pero cada
   cambio de contrato es publicar, subir la versión y actualizar dos lados.
2. **Monorepo con workspaces de pnpm.** Un solo cambio toca contrato, API y web
   en el mismo PR, y CI prueba la combinación exacta.
3. **Monorepo con Nx.** Más potente, pero más configuración y conceptos de los
   que este tamaño necesita.

## Decisión

Monorepo con workspaces de pnpm y Turborepo para ordenar y cachear las tareas
(`build`, `lint`, `typecheck`, `test`) según el grafo de dependencias.

## Consecuencias

- `packages/shared` se compila antes de que la API lo use; Turborepo lo
  resuelve con `dependsOn: ["^build"]`.
- Un PR que rompe el contrato rompe el CI de ambos lados en el mismo PR.
- Si algún día otro equipo consume el contrato, se publica `packages/shared`.
