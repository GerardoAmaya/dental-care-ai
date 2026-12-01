import { buttonClass } from '@dental/ui';
import { useTranslations } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { use } from 'react';
import { DemoButton } from '@/components/DemoButton';
import { HeroStage } from '@/components/home/HeroStage';
import { WakeApi } from '@/components/WakeApi';
import styles from '@/components/home/home.module.css';
import { Link } from '@/i18n/navigation';

export default function HomePage({ params }: PageProps<'/[locale]'>) {
  const { locale } = use(params);
  setRequestLocale(locale);
  return <Home />;
}

// La consulta en cuatro pasos: es una secuencia real (el número dice el
// orden), y cada paso lleva lo que se midió en el proyecto.
const STEPS = ['dictate', 'read', 'show', 'sign'] as const;

function Home() {
  const t = useTranslations('Home');
  return (
    <>
      <WakeApi />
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
        </div>
        <HeroStage />
      </div>

      <section className={styles.film} aria-labelledby="steps-title">
        <div className={styles.filmInner}>
          <h2 id="steps-title" className={styles.filmTitle}>
            {t('stepsTitle')}
          </h2>
          <p className={styles.filmLead}>{t('stepsLead')}</p>
          <ol className={styles.stepList}>
            {STEPS.map((step, index) => (
              <li key={step} className={styles.step}>
                <span className={styles.stepNumber} aria-hidden="true">
                  {index + 1}
                </span>
                <h3 className={styles.stepTitle}>{t(`steps.${step}.title`)}</h3>
                <p className={styles.stepBody}>{t(`steps.${step}.body`)}</p>
                <p className={styles.stepMeasure}>{t(`steps.${step}.measure`)}</p>
              </li>
            ))}
          </ol>
          <div className={styles.filmActions}>
            <DemoButton />
            <p className={styles.filmNote}>{t('filmNote')}</p>
          </div>
        </div>
      </section>
    </>
  );
}
