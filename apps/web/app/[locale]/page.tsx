import { buttonClass } from '@dental/ui';
import { useTranslations } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { use } from 'react';
import { DemoButton } from '@/components/DemoButton';
import { ConsultationDemo } from '@/components/home/ConsultationDemo';
import styles from '@/components/home/home.module.css';
import { Link } from '@/i18n/navigation';

export default function HomePage({ params }: PageProps<'/[locale]'>) {
  const { locale } = use(params);
  setRequestLocale(locale);
  return <Home />;
}

const STEPS = ['dictate', 'explain', 'sign'] as const;

function Home() {
  const t = useTranslations('Home');
  return (
    <>
      <div className={styles.hero}>
        <div className={styles.copy}>
          <h1 className={styles.title}>{t('title')}</h1>
          <p className={styles.lead}>{t('lead')}</p>
          <div className={styles.actions}>
            <DemoButton />
            <Link href="/login" className={buttonClass({ variant: 'secondary', size: 'large' })}>
              {t('ctaSignIn')}
            </Link>
          </div>
          <p className={styles.note}>{t('demoNote')}</p>
        </div>
        <ConsultationDemo />
      </div>

      <section className={styles.steps} aria-labelledby="steps-title">
        <h2 id="steps-title" className={styles.stepsTitle}>
          {t('stepsTitle')}
        </h2>
        <ol className={styles.stepList}>
          {STEPS.map((step) => (
            <li key={step} className={styles.step}>
              <h3 className={styles.stepTitle}>{t(`steps.${step}.title`)}</h3>
              <p className={styles.stepBody}>{t(`steps.${step}.body`)}</p>
            </li>
          ))}
        </ol>
        <p className={styles.roadmap}>{t('roadmap')}</p>
      </section>
    </>
  );
}
