'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { MouseEvent } from 'react';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import styles from './site.module.css';

const LOCALES = ['es', 'en'] as const;

// Control segmentado ES | EN: el idioma actual marcado y el otro como link a la
// misma página. El nombre accesible del link es el idioma en su propia lengua.
function Switch({ href, onClick }: { href: string; onClick?: (event: MouseEvent<HTMLAnchorElement>) => void }) {
  const t = useTranslations('Header');
  const locale = useLocale();
  return (
    <nav className={styles.locales} aria-label={t('language')}>
      {LOCALES.map((code) =>
        code === locale ? (
          <span key={code} className={styles.locale} aria-current="true" lang={code}>
            <span aria-hidden="true">{code.toUpperCase()}</span>
            <span className={styles.srOnly}>{t(`languages.${code}`)}</span>
          </span>
        ) : (
          <Link
            key={code}
            href={href}
            locale={code}
            className={styles.locale}
            hrefLang={code}
            lang={code}
            aria-label={t(`languages.${code}`)}
            onClick={onClick}
          >
            {code.toUpperCase()}
          </Link>
        ),
      )}
    </nav>
  );
}

// Cambia al otro idioma en la misma página.
export function LocaleSwitcher() {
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

  return <Switch href={pathname} onClick={keepFragment} />;
}

// Mientras se conoce la ruta: el mismo control, que lleva al inicio del otro idioma.
export function LocaleSwitcherFallback() {
  return <Switch href="/" />;
}
