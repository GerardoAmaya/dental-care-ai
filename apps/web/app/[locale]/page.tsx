import { useTranslations } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import forms from '@/components/forms.module.css';
import { use } from 'react';
import styles from '@/components/site.module.css';

export default function HomePage({ params }: PageProps<'/[locale]'>) {
  const { locale } = use(params);
  setRequestLocale(locale);
  return <Home />;
}

function Home() {
  const t = useTranslations('Home');
  return (
    <>
      <h1 className={styles.title}>{t('title')}</h1>
      <p className={styles.lead}>{t('lead')}</p>
      <div className={forms.actions}>
        <Link href="/login" className={forms.primary}>
          {t('cta')}
        </Link>
      </div>
      <p className={styles.status}>{t('status')}</p>
    </>
  );
}
