'use client';

import { buttonClass, Icon } from '@dental/ui';
import { useLocale, useTranslations } from 'next-intl';
import type { MouseEvent } from 'react';
import { Link, usePathname, useRouter } from '@/i18n/navigation';

// Botón con ícono, igual al del tema: el globo y el código del idioma al que
// lleva. El nombre accesible es ese idioma en su propia lengua.
function Switch({ href, onClick }: { href: string; onClick?: (event: MouseEvent<HTMLAnchorElement>) => void }) {
  const t = useTranslations('Header');
  const locale = useLocale();
  const other = locale === 'es' ? 'en' : 'es';
  const label = t(`languages.${other}`);
  return (
    <Link
      href={href}
      locale={other}
      className={buttonClass({ variant: 'secondary' })}
      hrefLang={other}
      lang={other}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Icon name="globe" />
      <span aria-hidden="true">{other.toUpperCase()}</span>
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

  return <Switch href={pathname} onClick={keepFragment} />;
}

// Mientras se conoce la ruta: el mismo control, que lleva al inicio del otro idioma.
export function LocaleSwitcherFallback() {
  return <Switch href="/" />;
}
