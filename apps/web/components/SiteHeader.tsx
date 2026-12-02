import { Icon } from '@dental/ui';
import { useTranslations } from 'next-intl';
import { Suspense } from 'react';
import { Link } from '@/i18n/navigation';
import { HomeNav } from './HomeNav';
import { LocaleSwitcher, LocaleSwitcherFallback } from './LocaleSwitcher';
import { ThemeToggle } from './ThemeToggle';
import styles from './site.module.css';

export function SiteHeader() {
  const t = useTranslations('Header');
  return (
    <div className={styles.headerBand}>
      <header className={styles.header}>
        <Link href="/" className={styles.brand} aria-label={t('home')}>
          <Icon name="tooth" size={22} className={styles.brandMark} />
          Dental Care AI
        </Link>
        <Suspense fallback={null}>
          <HomeNav />
        </Suspense>
        <div className={styles.controls}>
          {/* Lee la ruta actual: en rutas con parámetros va dentro de Suspense. */}
          <Suspense fallback={<LocaleSwitcherFallback />}>
            <LocaleSwitcher />
          </Suspense>
          <ThemeToggle />
        </div>
      </header>
    </div>
  );
}
