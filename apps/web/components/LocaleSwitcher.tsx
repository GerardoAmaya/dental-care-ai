'use client';

import { buttonClass } from '@dental/ui';
import { useLocale, useTranslations } from 'next-intl';
import type { MouseEvent } from 'react';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import styles from './site.module.css';

// Cambia al otro idioma en la misma página.
export function LocaleSwitcher() {
  const t = useTranslations('Header');
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const other = locale === 'es' ? 'en' : 'es';

  // El link del paciente lleva su token en el fragmento (#...): al cambiar de
  // idioma hay que conservarlo, o el paciente pierde el acceso.
  function keepFragment(event: MouseEvent<HTMLAnchorElement>) {
    const hash = window.location.hash;
    if (!hash) return;
    event.preventDefault();
    router.push(`${pathname}${hash}`, { locale: other });
  }

  return (
    <Link
      href={pathname}
      locale={other}
      className={buttonClass({ variant: 'secondary' })}
      hrefLang={other}
      lang={other}
      aria-label={t('switchTo')}
      onClick={keepFragment}
    >
      <span className={styles.labelLong}>{t('switchTo')}</span>
      <span className={styles.labelShort} aria-hidden="true">
        {t('switchToShort')}
      </span>
    </Link>
  );
}

// Mientras se conoce la ruta: el mismo botón, que lleva al inicio del otro idioma.
export function LocaleSwitcherFallback() {
  const t = useTranslations('Header');
  const locale = useLocale();
  const other = locale === 'es' ? 'en' : 'es';
  return (
    <Link
      href="/"
      locale={other}
      className={buttonClass({ variant: 'secondary' })}
      hrefLang={other}
      lang={other}
      aria-label={t('switchTo')}
    >
      <span className={styles.labelLong}>{t('switchTo')}</span>
      <span className={styles.labelShort} aria-hidden="true">
        {t('switchToShort')}
      </span>
    </Link>
  );
}
