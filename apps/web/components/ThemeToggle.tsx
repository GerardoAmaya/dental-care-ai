'use client';

import { applyTheme, buttonClass, Icon, readTheme, type Theme } from '@dental/ui';
import { useTranslations } from 'next-intl';
import { useSyncExternalStore, type MouseEvent } from 'react';

// El tema vive en el atributo data-theme de <html> (lo fija el script de
// <head> antes de pintar). Se observa ese atributo en vez de copiarlo a un
// estado de React, así no hay dos fuentes de verdad.
function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

// El nuevo tema crece en círculo desde el botón (View Transitions API). Sin
// soporte o con movimiento reducido, el cambio es inmediato.
function switchTheme(next: Theme, event: MouseEvent<HTMLButtonElement>): void {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || reduced) {
    applyTheme(next);
    return;
  }
  const rect = event.currentTarget.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const root = document.documentElement;
  root.dataset.themeSwitch = 'true';
  const transition = document.startViewTransition(() => applyTheme(next));
  transition.ready
    .then(() =>
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 420, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', pseudoElement: '::view-transition-new(root)' },
      ),
    )
    .catch(() => undefined);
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
      onClick={(event) => switchTheme(next, event)}
      aria-label={label}
      title={label}
      disabled={theme === null}
    >
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
    </button>
  );
}
