import { z } from 'zod';

// Idiomas de la interfaz. Español es el predeterminado.
export const LOCALES = ['es', 'en'] as const;
export const DEFAULT_LOCALE = 'es';

export const localeSchema = z.enum(LOCALES);
export type Locale = z.infer<typeof localeSchema>;
