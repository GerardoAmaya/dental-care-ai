import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import styles from '@/components/site.module.css';

// 404 dentro de un idioma, traducido.
export default function NotFound() {
  const t = useTranslations('NotFound');
  return (
    <>
      <h1 className={styles.title}>{t('title')}</h1>
      <p className={styles.lead}>{t('lead')}</p>
      <p className={styles.status}>
        <Link href="/" className={styles.control}>
          {t('cta')}
        </Link>
      </p>
    </>
  );
}
