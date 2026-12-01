'use client';

import { Odontogram } from '@dental/odontogram';
import type { CameraPreset, CameraReadout, MouthCamera, MouthView } from '@dental/odontogram/three';
import type { Finding } from '@dental/shared';
import { Icon } from '@dental/ui';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useId, useRef, useState } from 'react';
import { useWebGL } from './webgl';
import styles from './mouth.module.css';

// three.js solo se descarga cuando esta vista se monta.
const Mouth3D = dynamic(() => import('@dental/odontogram/three').then((module) => module.Mouth3D), {
  ssr: false,
  loading: () => <div className={styles.loading} />,
});

const VIEWS: MouthView[] = ['clinical', 'today', 'after'];
const PRESETS: CameraPreset[] = ['front', 'right', 'left', 'top'];

// Boca en 3D con selector de vista y respaldo 2D sin WebGL (PLAN.md, fase 2).
export function MouthViewer({
  findings,
  title,
  chartLabel,
  focusTooth = null,
  level = 2,
  views = VIEWS,
  viewLabels = {},
}: {
  findings: readonly Finding[];
  title: string;
  chartLabel: string;
  focusTooth?: number | null;
  // Nivel del título según dónde vive el visor (dentro de otra sección, 3).
  level?: 2 | 3;
  // Vistas que se ofrecen y, si hace falta, otro nombre para alguna (en la
  // línea de tiempo "Hoy" sería engañoso: es la boca de esa consulta).
  views?: MouthView[];
  viewLabels?: Partial<Record<MouthView, string>>;
}) {
  const t = useTranslations('Mouth');
  const titleId = useId();
  const [view, setView] = useState<MouthView>(views[0] ?? 'clinical');
  const Heading = level === 3 ? 'h3' : 'h2';
  const viewName = (value: MouthView) => viewLabels[value] ?? t(`view.${value}`);
  const webgl = useWebGL();
  const camera = useRef<MouthCamera | null>(null);
  const [readout, setReadout] = useState<CameraReadout>({ turn: 0, tilt: 0, zoom: 100 });

  return (
    <section className={styles.panel} aria-labelledby={titleId}>
      <div className={styles.head}>
        <Heading id={titleId} className={styles.title}>
          {title}
        </Heading>
        {webgl ? (
          <fieldset className={styles.views}>
            <legend className={styles.legend}>{t('views')}</legend>
            {views.map((value) => (
              <label key={value} className={styles.option}>
                <input
                  type="radio"
                  name={`mouth-view-${titleId}`}
                  value={value}
                  checked={view === value}
                  onChange={() => setView(value)}
                />
                <span>{viewName(value)}</span>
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
              label={t('label', { view: viewName(view) })}
              cameraRef={camera}
              onCamera={setReadout}
            />
          </div>
          {/* Debajo de la vista, no encima: la lectura del ángulo y los
              botones de cámara. */}
          <div className={styles.controls}>
            <p className={styles.readout} aria-hidden="true">
              <span>{t('camera.turn', { degrees: readout.turn })}</span>
              <span>{t('camera.tilt', { degrees: readout.tilt })}</span>
              <span>{t('camera.zoom', { percent: readout.zoom })}</span>
            </p>
            <div className={styles.tools} role="group" aria-label={t('camera.label')}>
              <div className={styles.presets}>
                {PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={styles.preset}
                    aria-label={t(`camera.presetLabel.${preset}`)}
                    onClick={() => camera.current?.preset(preset)}
                  >
                    {t(`camera.preset.${preset}`)}
                  </button>
                ))}
              </div>
              <div className={styles.zoom}>
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label={t('camera.zoomOut')}
                  title={t('camera.zoomOut')}
                  onClick={() => camera.current?.zoom(0.8)}
                >
                  <Icon name="minus" size={18} />
                </button>
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label={t('camera.zoomIn')}
                  title={t('camera.zoomIn')}
                  onClick={() => camera.current?.zoom(1.25)}
                >
                  <Icon name="plus" size={18} />
                </button>
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label={t('camera.reset')}
                  title={t('camera.reset')}
                  onClick={() => camera.current?.reset()}
                >
                  <Icon name="replay" size={18} />
                </button>
              </div>
            </div>
          </div>
          <p className={styles.hint}>{t('hint')}</p>
        </>
      ) : null}
    </section>
  );
}
