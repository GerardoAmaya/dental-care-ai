'use client';

import { useTranslations } from 'next-intl';
import { usePathname } from '@/i18n/navigation';
import styles from './site.module.css';

const SECTIONS = ['how', 'features', 'built'] as const;

// Anclas a las secciones de la portada. Solo en la portada y con espacio:
// en celular el encabezado ya lleva el idioma y el tema.
export function HomeNav() {
  const t = useTranslations('Home.nav');
  const pathname = usePathname();
  if (pathname !== '/') return null;
  return (
    <nav className={styles.homeNav} aria-label={t('label')}>
      {SECTIONS.map((section) => (
        <a key={section} href={`#${section}`} className={styles.homeNavLink}>
          {t(section)}
        </a>
      ))}
    </nav>
  );
}
