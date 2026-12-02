import { buttonClass, Icon } from '@dental/ui';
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
// El link del paciente en tres teléfonos: su boca, el plan y la firma. El
// del centro va al frente; los de los lados, girados hacia él.
const PHONES = [
  { key: 'mouth', image: 'phone-mouth' },
  { key: 'plan', image: 'patient' },
  { key: 'sign', image: 'phone-sign' },
] as const;
const STACK = ['web', 'api', 'db', 'ai', 'three', 'cloud', 'obs', 'tests'] as const;
const REPO = 'https://github.com/GerardoAmaya/dental-care-ai';

// Funciones con su captura en una ventana. La radiografía va entre ellas con
// su propia figura (la placa con el recuadro de la IA).
type Feature = 'dictation' | 'dashboard' | 'presentation';
const POINTS_OF: Record<Feature, readonly string[]> = {
  dictation: ['fdi', 'cite', 'private'],
  dashboard: ['month', 'accept', 'rls'],
  presentation: ['step', 'same', 'keys'],
};

// Captura de la app en una ventana, una por tema: se ve la que toca.
function AppWindow({ name, bar, alt }: { name: Feature; bar: string; alt: string }) {
  return (
    <figure className={styles.window}>
      <figcaption className={styles.windowBar}>
        <span className={styles.windowDots} aria-hidden="true" />
        {bar}
      </figcaption>
      <Image
        src={`/landing/${name}-light.png`}
        width={1280}
        height={760}
        alt={alt}
        className={styles.lightOnly}
        sizes="(min-width: 64rem) 40rem, 92vw"
      />
      <Image
        src={`/landing/${name}-dark.png`}
        width={1280}
        height={760}
        alt={alt}
        className={styles.darkOnly}
        sizes="(min-width: 64rem) 40rem, 92vw"
      />
    </figure>
  );
}

// Portada: un negatoscopio con la consulta de ejemplo (el único momento
// animado), el producto en la laptop y el celular, cada función con su
// captura, lo medido con qué está hecho, y la invitación a probarla.
function Home() {
  const t = useTranslations('Home');
  const feature = (name: Feature, flip = false) => (
    <article className={styles.feature} data-flip={flip || undefined} aria-labelledby={`feature-${name}`}>
      <div className={styles.featureText}>
        <h3 id={`feature-${name}`} className={styles.featureTitle}>
          {t(`features.${name}.title`)}
        </h3>
        <p className={styles.sectionLead}>{t(`features.${name}.lead`)}</p>
        <ul className={styles.measures}>
          {POINTS_OF[name].map((point) => (
            <li key={point}>{t(`features.${name}.points.${point}`)}</li>
          ))}
        </ul>
      </div>
      <AppWindow name={name} bar={t(`features.${name}.bar`)} alt={t(`features.${name}.alt`)} />
    </article>
  );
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
                <Icon name="logIn" size={18} />
                {t('ctaSignIn')}
              </Link>
            </div>
          </div>
        </div>
        <HeroStage />
      </section>

      <section id="how" className={styles.chair} aria-labelledby="chair-title">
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

      <section id="features" className={styles.features} aria-labelledby="features-title">
        <div className={styles.sectionHead}>
          <h2 id="features-title" className={styles.sectionTitle}>
            {t('features.title')}
          </h2>
          <p className={styles.sectionLead}>{t('features.lead')}</p>
        </div>

        {feature('dictation')}

        <article className={styles.feature} data-flip aria-labelledby="xray-title">
          <div className={styles.featureText}>
            <h3 id="xray-title" className={styles.featureTitle}>
              {t('xray.title')}
            </h3>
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
        </article>

        {feature('dashboard')}
        {feature('presentation', true)}
      </section>

      <section className={styles.phones} aria-labelledby="phones-title">
        <div className={styles.phonesHead}>
          <h2 id="phones-title" className={styles.sectionTitle}>
            {t('phones.title')}
          </h2>
          <p className={styles.sectionLead}>{t('phones.lead')}</p>
        </div>
        <ul className={styles.handsets} aria-label={t('phones.label')}>
          {PHONES.map((phone) => (
            <li key={phone.key} className={styles.handsetItem} data-position={phone.key}>
              <figure className={styles.handsetFigure}>
                <div className={styles.handset}>
                  <Image
                    src={`/landing/${phone.image}-light.png`}
                    width={390}
                    height={844}
                    alt={t(`phones.items.${phone.key}.alt`)}
                    className={styles.lightOnly}
                    sizes="(min-width: 64rem) 16rem, 70vw"
                  />
                  <Image
                    src={`/landing/${phone.image}-dark.png`}
                    width={390}
                    height={844}
                    alt={t(`phones.items.${phone.key}.alt`)}
                    className={styles.darkOnly}
                    sizes="(min-width: 64rem) 16rem, 70vw"
                  />
                </div>
                <figcaption className={styles.handsetCaption}>{t(`phones.items.${phone.key}.caption`)}</figcaption>
              </figure>
            </li>
          ))}
        </ul>
      </section>

      <section id="built" className={styles.measured} aria-labelledby="measured-title">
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
                <dd className={styles.figureHow}>{t(`measured.figures.${figure}.how`)}</dd>
              </div>
            ))}
          </dl>
          <div className={styles.stack}>
            <h3 className={styles.stackTitle}>{t('measured.stack.title')}</h3>
            <ul className={styles.stackList}>
              {STACK.map((item) => (
                <li key={item}>{t(`measured.stack.items.${item}`)}</li>
              ))}
            </ul>
            <p className={styles.stackLinks}>
              <a href={`${REPO}/tree/main/docs/adr`} className={styles.textLink}>
                {t('measured.stack.adr')}
                <Icon name="external" size={16} />
              </a>
              <a href={REPO} className={styles.textLink}>
                {t('measured.stack.repo')}
                <Icon name="external" size={16} />
              </a>
            </p>
          </div>
        </div>
      </section>

      <section className={styles.final} aria-labelledby="final-title">
        <h2 id="final-title" className={styles.sectionTitle}>
          {t('final.title')}
        </h2>
        <p className={styles.sectionLead}>{t('final.lead')}</p>
        <div className={styles.finalActions}>
          <DemoButton />
          <Link href="/login" className={buttonClass({ variant: 'secondary', size: 'large' })}>
            <Icon name="logIn" size={18} />
            {t('ctaSignIn')}
          </Link>
        </div>
      </section>
    </>
  );
}
