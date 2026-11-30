'use client';

import { surfaceName } from '@dental/shared';
import { Button, Icon } from '@dental/ui';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Odontogram } from '../odontogram/Odontogram';
import { SCRIPT, type ScriptStep } from './script';
import { formatMoney } from '@/lib/format';
import styles from './demo.module.css';

const FIRST_DELAY_MS = 700;
const STEP_MS = 850;
// Fecha de la consulta de ejemplo (dato, no texto: pasa por el formateador).
const VISIT_DATE = new Date(Date.UTC(2026, 10, 30));

// La consulta de ejemplo de la portada. Los hallazgos entran uno a uno, como
// si la dentista los dictara, y el presupuesto se arma con cada tratamiento.
// Todas las filas existen desde el inicio y solo se revelan: así el panel no
// cambia de alto mientras se llena. Con movimiento reducido se muestra completa.
export function ConsultationDemo() {
  const t = useTranslations('Home.demo');
  const o = useTranslations('Odontogram');
  const format = useFormatter();
  const locale = useLocale();
  const [count, setCount] = useState(0);
  const [run, setRun] = useState(0);
  const [animate, setAnimate] = useState(true);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      const id = window.setTimeout(() => {
        setAnimate(false);
        setCount(SCRIPT.length);
      }, 0);
      return () => window.clearTimeout(id);
    }
    const timers = SCRIPT.map((_, index) =>
      window.setTimeout(() => setCount(index + 1), FIRST_DELAY_MS + index * STEP_MS),
    );
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [run]);

  const done = count === SCRIPT.length;
  const total = SCRIPT.slice(0, count).reduce((sum, step) => sum + (step.plan?.priceUsd ?? 0), 0);
  const money = (usd: number) => formatMoney(usd, locale);

  function lineFor({ finding }: ScriptStep): string {
    const condition = o(`conditions.${finding.condition}`);
    // "Ausente" ya dice que es así desde antes: no lleva "(existente)".
    const status = finding.status === 'existing' && finding.condition !== 'missing' ? o('existing') : '';
    if (finding.scope === 'surface') {
      const surface = o(`surfaces.${surfaceName(finding.tooth, finding.surface)}`);
      return t('lineSurface', { tooth: finding.tooth, surface, condition, status });
    }
    return t('lineTooth', { tooth: finding.tooth, condition, status });
  }

  // Clase de cada fila: oculta hasta su turno; al aparecer, entra animada.
  const rowClass = (index: number) => (index >= count ? styles.hidden : animate ? styles.line : undefined);

  return (
    <section className={styles.panel} aria-labelledby="demo-title">
      <div className={styles.chartWrap}>
        <div className={styles.patient}>
          <h2 id="demo-title" className={styles.patientName}>
            {t('patient')}
          </h2>
          <span className={styles.patientMeta}>
            {t('visit', { date: format.dateTime(VISIT_DATE, { dateStyle: 'medium', timeZone: 'UTC' }) })}
          </span>
        </div>
        <Odontogram
          findings={SCRIPT.slice(0, count).map((step) => step.finding)}
          animate={animate}
          label={done ? t('chartLabel') : t('chartLabelFilling')}
        />
        <ul className={styles.legend}>
          <li>
            <span className={`${styles.swatch} ${styles.swatchPending}`} aria-hidden="true" />
            {o('legendPending')}
          </li>
          <li>
            <span className={`${styles.swatch} ${styles.swatchDone}`} aria-hidden="true" />
            {o('legendDone')}
          </li>
        </ul>
      </div>

      <div className={styles.columns}>
        <div>
          <h3 className={styles.heading}>{t('dictation')}</h3>
          <ol className={styles.dictation}>
            {SCRIPT.map((step, index) => {
              const isDone = step.finding.status === 'existing' || step.finding.status === 'done';
              return (
                <li key={`${run}-${index}`} className={rowClass(index)} aria-hidden={index >= count || undefined}>
                  <span className={`${styles.dot} ${isDone ? styles.dotDone : styles.dotPending}`} aria-hidden="true" />
                  {lineFor(step)}
                </li>
              );
            })}
          </ol>
        </div>
        <div>
          <h3 className={styles.heading}>{t('plan')}</h3>
          <ul className={styles.plan}>
            {SCRIPT.map((step, index) =>
              step.plan ? (
                <li key={`${run}-${index}`} className={rowClass(index)} aria-hidden={index >= count || undefined}>
                  <span>
                    {t('planItem', { treatment: o(`treatments.${step.plan.treatment}`), tooth: step.finding.tooth })}
                  </span>
                  <span className={styles.price}>{money(step.plan.priceUsd)}</span>
                </li>
              ) : null,
            )}
          </ul>
          <div className={styles.total}>
            <span>{t('total')}</span>
            <span className={styles.totalAmount}>{money(total)}</span>
          </div>
        </div>
      </div>

      <div className={styles.footer}>
        <p className={styles.caption}>{t('caption')}</p>
        {animate ? (
          // Siempre montado: si desapareciera durante la repetición, el foco del
          // teclado volvería al inicio de la página.
          <Button
            variant="ghost"
            aria-disabled={!done || undefined}
            className={done ? undefined : styles.waiting}
            onClick={() => {
              if (!done) return;
              setCount(0);
              setRun((n) => n + 1);
            }}
          >
            <Icon name="replay" size={18} />
            {t('replay')}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
