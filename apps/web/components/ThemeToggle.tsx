'use client';

import { applyTheme, readTheme, type Theme } from '@dental/ui';
import { useTranslations } from 'next-intl';
import { useSyncExternalStore } from 'react';
import styles from './site.module.css';

// El tema vive en el atributo data-theme de <html> (lo fija el script de
// <head> antes de pintar). Se observa ese atributo en vez de copiarlo a un
// estado de React, así no hay dos fuentes de verdad.
function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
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
      className={styles.control}
      onClick={() => applyTheme(next)}
      aria-label={label}
      title={label}
      disabled={theme === null}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path fill="currentColor" d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 2v14a7 7 0 0 1 0-14Z" />
      </svg>
    </button>
  );
}
