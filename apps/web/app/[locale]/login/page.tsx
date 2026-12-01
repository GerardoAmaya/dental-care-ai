import type { Metadata } from 'next';
import { Icon } from '@dental/ui';
import { useTranslations } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import Image from 'next/image';
import { use } from 'react';
import { RADIOGRAPH } from '@/components/home/script';
import { LoginForm } from '@/components/LoginForm';
import { WakeApi } from '@/components/WakeApi';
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

// Lo que se puede probar en la demo, con su ícono.
const TRIES = [
  { key: 'dictate', icon: 'mic' },
  { key: 'read', icon: 'search' },
  { key: 'share', icon: 'tooth' },
] as const;

function Login() {
  const t = useTranslations('Login');
  return (
    <div className={styles.page}>
      <WakeApi />
      <div className={styles.intro}>
        <h1 className={site.title}>{t('title')}</h1>
        <p className={site.lead}>{t('lead')}</p>
      </div>
      <div className={styles.panelColumn}>
        <LoginForm />
      </div>
      {/* Muestra de lo que hace el producto: la radiografía con lo que sugirió
          la IA y las tres cosas que se prueban en la demo. */}
      <figure className={styles.showcase}>
        <div className={styles.film}>
          <Image
            src="/landing/panoramic.webp"
            width={960}
            height={492}
            alt={t('showcase.alt')}
            className={styles.filmImage}
          />
          <span
            className={styles.hit}
            aria-hidden="true"
            style={{
              left: `${RADIOGRAPH.box.left * 100}%`,
              top: `${RADIOGRAPH.box.top * 100}%`,
              width: `${RADIOGRAPH.box.width * 100}%`,
              height: `${RADIOGRAPH.box.height * 100}%`,
            }}
          />
        </div>
        <figcaption className={styles.caption}>{t('showcase.caption')}</figcaption>
        <ul className={styles.tries}>
          {TRIES.map(({ key, icon }) => (
            <li key={key}>
              <span className={styles.tryIcon}>
                <Icon name={icon} size={18} />
              </span>
              {t(`showcase.tries.${key}`)}
            </li>
          ))}
        </ul>
      </figure>
    </div>
  );
}
