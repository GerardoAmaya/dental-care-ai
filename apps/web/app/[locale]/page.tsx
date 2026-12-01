import { buttonClass } from '@dental/ui';
import { useTranslations } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import Image from 'next/image';
import { use } from 'react';
import { DemoButton } from '@/components/DemoButton';
import { HeroStage } from '@/components/home/HeroStage';
import { RADIOGRAPH } from '@/components/home/script';
import styles from '@/components/home/home.module.css';
import { WakeApi } from '@/components/WakeApi';
import { Link } from '@/i18n/navigation';

export default function HomePage({ params }: PageProps<'/[locale]'>) {
  const { locale } = use(params);
  setRequestLocale(locale);
  return <Home />;
}

// Del sillón al celular: es una secuencia real (ficha, link, firma).
const POINTS = ['record', 'link', 'sign'] as const;
const MEASURES = ['easy', 'hard', 'alarms'] as const;
const FIGURES = ['dictation', 'caries', 'login', 'models'] as const;

// Portada: un negatoscopio con la consulta de ejemplo (el único momento
// animado), el producto en la laptop y el celular, la lectura de la
// radiografía y lo medido.
function Home() {
  const t = useTranslations('Home');
  return (
    <>
      <WakeApi />
      <section className={styles.hero} aria-labelledby="home-title">
        <div className={styles.heroHead}>
          <h1 id="home-title" className={styles.title}>
            {t('title')}
          </h1>
          <div className={styles.intro}>
            <p className={styles.lead}>{t('lead')}</p>
            <div className={styles.actions}>
              <DemoButton />
              <Link href="/login" className={buttonClass({ variant: 'secondary', size: 'large' })}>
                {t('ctaSignIn')}
              </Link>
            </div>
          </div>
        </div>
        <HeroStage />
      </section>

      <section className={styles.chair} aria-labelledby="chair-title">
        <div className={styles.sectionHead}>
          <h2 id="chair-title" className={styles.sectionTitle}>
            {t('chair.title')}
          </h2>
          <p className={styles.sectionLead}>{t('chair.lead')}</p>
        </div>

        {/* Capturas reales de la app, una por tema: se ve la que toca. */}
        <div className={styles.devices}>
          <div className={styles.laptop}>
            <div className={styles.laptopScreen}>
              <Image
                src="/landing/record-light.png"
                width={1280}
                height={800}
                alt={t('chair.recordAlt')}
                className={styles.lightOnly}
                sizes="(min-width: 64rem) 48rem, 92vw"
              />
              <Image
                src="/landing/record-dark.png"
                width={1280}
                height={800}
                alt={t('chair.recordAlt')}
                className={styles.darkOnly}
                sizes="(min-width: 64rem) 48rem, 92vw"
              />
            </div>
          </div>
          <div className={styles.phone}>
            <Image
              src="/landing/patient-light.png"
              width={390}
              height={844}
              alt={t('chair.patientAlt')}
              className={styles.lightOnly}
              sizes="(min-width: 64rem) 15rem, 40vw"
            />
            <Image
              src="/landing/patient-dark.png"
              width={390}
              height={844}
              alt={t('chair.patientAlt')}
              className={styles.darkOnly}
              sizes="(min-width: 64rem) 15rem, 40vw"
            />
          </div>
        </div>

        <ol className={styles.points}>
          {POINTS.map((point, index) => (
            <li key={point} className={styles.point}>
              <span className={styles.pointNumber} aria-hidden="true">
                {String(index + 1).padStart(2, '0')}
              </span>
              <h3 className={styles.pointTitle}>{t(`chair.points.${point}.title`)}</h3>
              <p className={styles.pointBody}>{t(`chair.points.${point}.body`)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className={styles.xray} aria-labelledby="xray-title">
        <div className={styles.xrayText}>
          <h2 id="xray-title" className={styles.sectionTitle}>
            {t('xray.title')}
          </h2>
          <p className={styles.sectionLead}>{t('xray.lead')}</p>
          <ul className={styles.measures}>
            {MEASURES.map((measure) => (
              <li key={measure}>{t(`xray.measures.${measure}`)}</li>
            ))}
          </ul>
          <p className={styles.note}>{t('xray.note')}</p>
        </div>

        <figure className={styles.xrayFigure}>
          <div className={styles.plate}>
            <Image
              src="/landing/panoramic.webp"
              width={960}
              height={492}
              alt={t('xray.alt')}
              className={styles.plateImage}
              sizes="(min-width: 64rem) 40rem, 92vw"
            />
            <span
              className={styles.plateHit}
              aria-hidden="true"
              style={{
                left: `${RADIOGRAPH.box.left * 100}%`,
                top: `${RADIOGRAPH.box.top * 100}%`,
                width: `${RADIOGRAPH.box.width * 100}%`,
                height: `${RADIOGRAPH.box.height * 100}%`,
              }}
            />
          </div>
          {/* La sugerencia como se ve en la ficha. */}
          <figcaption className={styles.suggestion}>
            <span className={styles.suggestionTitle}>{t('xray.cardTitle')}</span>
            <span className={styles.suggestionRow}>
              <span className={styles.suggestionTooth}>{RADIOGRAPH.finding.tooth}</span>
              <span>{t('xray.finding')}</span>
              <span className={styles.suggestionStatus}>{t('xray.status')}</span>
            </span>
            <q className={styles.suggestionQuote}>{t('xray.quote')}</q>
            <span className={styles.suggestionPending}>{t('xray.pending')}</span>
          </figcaption>
        </figure>
      </section>

      <section className={styles.measured} aria-labelledby="measured-title">
        <div className={styles.measuredInner}>
          <div className={styles.sectionHead}>
            <h2 id="measured-title" className={styles.sectionTitle}>
              {t('measured.title')}
            </h2>
            <p className={styles.sectionLead}>{t('measured.lead')}</p>
          </div>
          <dl className={styles.figures}>
            {FIGURES.map((figure) => (
              <div key={figure} className={styles.figure}>
                <dt className={styles.figureLabel}>{t(`measured.figures.${figure}.label`)}</dt>
                <dd className={styles.figureValue}>{t(`measured.figures.${figure}.value`)}</dd>
              </div>
            ))}
          </dl>
          <div className={styles.measuredActions}>
            <DemoButton />
            <p className={styles.note}>{t('filmNote')}</p>
          </div>
        </div>
      </section>
    </>
  );
}
