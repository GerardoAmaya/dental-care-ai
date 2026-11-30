'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import styles from './site.module.css';

// Cambia al otro idioma en la misma página.
export function LocaleSwitcher() {
  const t = useTranslations('Header');
  const locale = useLocale();
  const pathname = usePathname();
  const other = locale === 'es' ? 'en' : 'es';

  return (
    <Link href={pathname} locale={other} className={styles.control} hrefLang={other} lang={other}>
      {t('switchTo')}
    </Link>
  );
}
