'use client';

import { Odontogram } from '@dental/odontogram';
import type { MouthView } from '@dental/odontogram/three';
import type { Finding } from '@dental/shared';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useId, useState, useSyncExternalStore } from 'react';
import styles from './mouth.module.css';

// three.js solo se descarga cuando esta vista se monta.
const Mouth3D = dynamic(() => import('@dental/odontogram/three').then((module) => module.Mouth3D), {
  ssr: false,
  loading: () => <div className={styles.loading} />,
});

const VIEWS: MouthView[] = ['clinical', 'today', 'after'];

// ¿Hay WebGL? Se pregunta una vez en el navegador; en el servidor, null.
let webglSupport: boolean | null = null;
function hasWebGL(): boolean {
  if (webglSupport === null) {
    try {
      const canvas = document.createElement('canvas');
      webglSupport = Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
    } catch {
      webglSupport = false;
    }
  }
  return webglSupport;
}
const noSubscribe = () => () => undefined;

// Boca en 3D con selector de vista y respaldo 2D sin WebGL (PLAN.md, fase 2).
export function MouthViewer({
  findings,
  title,
  chartLabel,
  focusTooth = null,
}: {
  findings: readonly Finding[];
  title: string;
  chartLabel: string;
  focusTooth?: number | null;
}) {
  const t = useTranslations('Mouth');
  const titleId = useId();
  const [view, setView] = useState<MouthView>('clinical');
  const webgl = useSyncExternalStore(noSubscribe, hasWebGL, () => null);

  return (
    <section className={styles.panel} aria-labelledby={titleId}>
      <div className={styles.head}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        {webgl ? (
          <fieldset className={styles.views}>
            <legend className={styles.legend}>{t('views')}</legend>
            {VIEWS.map((value) => (
              <label key={value} className={styles.option}>
                <input
                  type="radio"
                  name={`mouth-view-${titleId}`}
                  value={value}
                  checked={view === value}
                  onChange={() => setView(value)}
                />
                <span>{t(`view.${value}`)}</span>
              </label>
            ))}
          </fieldset>
        ) : null}
      </div>
      {webgl === null ? <div className={styles.loading} /> : null}
      {webgl === false ? (
        <>
          <p className={styles.hint}>{t('fallback')}</p>
          <div className={styles.flat}>
            <Odontogram findings={findings} label={chartLabel} />
          </div>
        </>
      ) : null}
      {webgl ? (
        <>
          <div className={styles.stage}>
            <Mouth3D
              findings={findings}
              view={view}
              focusTooth={focusTooth}
              label={t('label', { view: t(`view.${view}`) })}
            />
          </div>
          <p className={styles.hint}>{t('hint')}</p>
        </>
      ) : null}
    </section>
  );
}
