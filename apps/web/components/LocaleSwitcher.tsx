'use client';

import { buttonClass, Icon } from '@dental/ui';
import { useLocale, useTranslations } from 'next-intl';
import type { MouseEvent } from 'react';
import { Link, usePathname, useRouter } from '@/i18n/navigation';

// Botón de ícono, igual al del tema: el ícono de traducir lleva al otro
// idioma. El nombre accesible es ese idioma en su propia lengua.
function Switch({
  href,
  onClick,
  onIntent,
}: {
  href: string;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
  onIntent?: () => void;
}) {
  const t = useTranslations('Header');
  const locale = useLocale();
  const other = locale === 'es' ? 'en' : 'es';
  const label = t(`languages.${other}`);
  return (
    <Link
      href={href}
      locale={other}
      className={buttonClass({ variant: 'secondary', size: 'icon' })}
      hrefLang={other}
      lang={other}
      aria-label={label}
      title={label}
      onClick={onClick}
      onPointerEnter={onIntent}
      onFocus={onIntent}
      onTouchStart={onIntent}
    >
      <Icon name="translate" />
    </Link>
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

  // El link no precarga la página del otro idioma: se pide apenas el cursor o
  // el foco llegan al botón, así el clic ya la encuentra descargada.
  function prefetch() {
    router.prefetch(pathname, { locale: other });
  }

  return <Switch href={pathname} onClick={keepFragment} onIntent={prefetch} />;
}

// Mientras se conoce la ruta: el mismo control, que lleva al inicio del otro idioma.
export function LocaleSwitcherFallback() {
  return <Switch href="/" />;
}
