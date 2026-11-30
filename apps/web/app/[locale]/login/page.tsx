import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { use } from 'react';
import { LoginForm } from '@/components/LoginForm';
import styles from '@/components/login.module.css';
import site from '@/components/site.module.css';

export async function generateMetadata({ params }: PageProps<'/[locale]/login'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Login' });
  return { title: t('title'), robots: { index: false } };
}

export default function LoginPage({ params }: PageProps<'/[locale]/login'>) {
  const { locale } = use(params);
  setRequestLocale(locale);
  return <Login />;
}

function Login() {
  const t = useTranslations('Login');
  return (
    <div className={styles.page}>
      <div>
        <h1 className={site.title}>{t('title')}</h1>
        <p className={site.lead}>{t('lead')}</p>
      </div>
      <div className={styles.panelColumn}>
        <LoginForm />
      </div>
    </div>
  );
}
