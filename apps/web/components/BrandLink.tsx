'use client';

import type { MouseEvent, ReactNode } from 'react';
import { Link } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';

// El logo lleva a la portada. Si ya se está en ella, sube al inicio (suave,
// salvo con movimiento reducido) y quita el ancla de la sección de la URL.
export function BrandLink({ className, label, children }: { className?: string; label: string; children: ReactNode }) {
  function toTop(event: MouseEvent<HTMLAnchorElement>) {
    // La ruta se lee al hacer clic: con usePathname, Next exigiría Suspense en
    // las páginas con parámetros (la ficha).
    const home = routing.locales.some((locale) => window.location.pathname.replace(/\/$/, '') === `/${locale}`);
    if (!home || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
    if (window.location.hash) history.replaceState(history.state, '', window.location.pathname);
  }
  return (
    <Link href="/" className={className} aria-label={label} onClick={toTop}>
      {children}
    </Link>
  );
}
