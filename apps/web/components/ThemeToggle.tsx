'use client';

import { applyTheme, buttonClass, Icon, readTheme, type Theme } from '@dental/ui';
import { useTranslations } from 'next-intl';
import { useSyncExternalStore } from 'react';

// El tema vive en el atributo data-theme de <html> (lo fija el script de
// <head> antes de pintar). Se observa ese atributo en vez de copiarlo a un
// estado de React, así no hay dos fuentes de verdad.
function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

// El nuevo tema entra con un fundido suave de toda la página (View
// Transitions API; la duración está en base.css). Sin soporte o con
// movimiento reducido, el cambio es inmediato.
function switchTheme(next: Theme): void {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || reduced) {
    applyTheme(next);
    return;
  }
  const root = document.documentElement;
  root.dataset.themeSwitch = 'true';
  const transition = document.startViewTransition(() => applyTheme(next));
  transition.finished.finally(() => delete root.dataset.themeSwitch);
}

export function ThemeToggle() {
  const t = useTranslations('Header');
  // En el servidor no se sabe el tema: null hasta hidratar.
  const theme = useSyncExternalStore<Theme | null>(subscribe, readTheme, () => null);
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  const label = next === 'dark' ? t('themeToDark') : t('themeToLight');

  return (
    <button
      type="button"
      className={buttonClass({ variant: 'secondary', size: 'icon' })}
      onClick={() => switchTheme(next)}
      aria-label={label}
      title={label}
      disabled={theme === null}
    >
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
    </button>
  );
}
