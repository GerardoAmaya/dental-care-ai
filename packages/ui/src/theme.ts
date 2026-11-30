// Tema claro y oscuro. El atributo data-theme de <html> lo fija THEME_BOOT_SCRIPT
// en <head> antes de pintar (sin parpadeo): primero la elección guardada y
// luego la preferencia del sistema.

export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_STORAGE_KEY = 'dental-theme';

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}

// Script en línea para <head>. Si localStorage no está disponible (modo
// privado, almacenamiento bloqueado), sigue la preferencia del sistema.
export const THEME_BOOT_SCRIPT = `(function () {
  var saved = null;
  try { saved = localStorage.getItem('${THEME_STORAGE_KEY}'); } catch (error) {}
  var system = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', saved === 'light' || saved === 'dark' ? saved : system);
})();`;

export function readTheme(): Theme {
  const current = document.documentElement.getAttribute('data-theme');
  return isTheme(current) ? current : 'light';
}

export function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Sin almacenamiento el tema dura solo esta visita.
  }
}
