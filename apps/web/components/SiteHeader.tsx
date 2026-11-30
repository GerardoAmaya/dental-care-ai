import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { LocaleSwitcher } from './LocaleSwitcher';
import { ThemeToggle } from './ThemeToggle';
import styles from './site.module.css';

export function SiteHeader() {
  const t = useTranslations('Header');
  return (
    <header className={styles.header}>
      <Link href="/" className={styles.brand} aria-label={t('home')}>
        Dental Care AI
      </Link>
      <div className={styles.controls}>
        <LocaleSwitcher />
        <ThemeToggle />
      </div>
    </header>
  );
}
