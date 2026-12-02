'use client';

import { findingsForView, Odontogram } from '@dental/odontogram';
import type {
  CameraPreset,
  CameraReadout,
  MouthAnchors,
  MouthCamera,
  MouthView,
  ToothAnchor,
} from '@dental/odontogram/three';
import type { Finding } from '@dental/shared';
import { Icon } from '@dental/ui';
import { useLocale, useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { buildCallouts, pickShown, type Callout, type CalloutSide } from './callouts';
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
  callouts = false,
  selectedTooth,
  onSelectTooth,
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
  // Etiquetas de cada pieza con hallazgos, con su línea hasta la pieza.
  callouts?: boolean;
  // Pieza seleccionada fuera del visor (la ficha). Sin onSelectTooth, tocar
  // una etiqueta resalta esa pieza en la boca (link del paciente).
  selectedTooth?: number | null;
  onSelectTooth?: (tooth: number) => void;
}) {
  const t = useTranslations('Mouth');
  const titleId = useId();
  const [view, setView] = useState<MouthView>(views[0] ?? 'clinical');
  const Heading = level === 3 ? 'h3' : 'h2';
  const viewName = (value: MouthView) => viewLabels[value] ?? t(`view.${value}`);
  const webgl = useWebGL();
  const camera = useRef<MouthCamera | null>(null);
  const [readout, setReadout] = useState<CameraReadout>({ turn: 0, tilt: 0, zoom: 100 });

  // Etiquetas: salen de los hallazgos de la vista elegida ("Después del plan"
  // ya las muestra hechas).
  const o = useTranslations('Odontogram');
  const locale = useLocale();
  const [labelsOn, setLabelsOn] = useState(true);
  const [hovered, setHovered] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  // Una pieza fijada con clic: se ve ella y las demás quedan transparentes.
  // En la ficha se suelta sola si se elige otra pieza desde el odontograma.
  const pinned = picked !== null && (!onSelectTooth || selectedTooth === picked) ? picked : null;
  const selected = onSelectTooth ? (selectedTooth ?? null) : picked;
  const active = hovered ?? pinned ?? selected;
  const items = useMemo(
    () => (callouts ? buildCallouts(findingsForView(findings, view)) : []),
    [callouts, findings, view],
  );
  const shown = useMemo(() => pickShown(items, selected), [items, selected]);
  // Un clic fija la pieza y gira la cámara hasta dejarla de frente; otro clic
  // sobre la misma la suelta.
  const select = (tooth: number) => {
    const release = pinned === tooth;
    setPicked(release ? null : tooth);
    if (!release) camera.current?.face(tooth);
    onSelectTooth?.(tooth);
  };
  const describe = (callout: Callout) => {
    const list = new Intl.ListFormat(locale, { type: 'conjunction' });
    const text = callout.parts
      .map((part) =>
        [o(`conditions.${part.condition}`), list.format(part.surfaces.map((surface) => o(`surfaces.${surface}`)))]
          .filter(Boolean)
          .join(' '),
      )
      .join(', ');
    return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  };

  // Líneas guía: se mueven en cada cuadro del 3D tocando el DOM directo, sin
  // renderizar con React. El lienzo llena el escenario: mismas coordenadas.
  const labels = useRef(new Map<number, HTMLElement>());
  const lines = useRef(new Map<number, SVGGElement>());
  const stage = useRef<HTMLDivElement>(null);
  const onFrame = useCallback((points: ReadonlyMap<number, ToothAnchor>) => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    for (const [tooth, group] of lines.current) {
      const point = points.get(tooth);
      const element = labels.current.get(tooth);
      const label = element?.getBoundingClientRect();
      if (element) element.dataset.away = point && !point.facing ? 'true' : '';
      // Sin etiqueta visible (escenario angosto) o de espaldas: sin línea.
      if (!point || !label || label.width === 0 || !point.facing) {
        group.style.opacity = '0';
        continue;
      }
      const left = label.left + label.width / 2 < box.left + box.width / 2;
      const x1 = (left ? label.right : label.left) - box.left;
      const y1 = label.top - box.top + label.height / 2;
      const [line, dot] = group.children as unknown as [SVGLineElement, SVGCircleElement];
      line.setAttribute('x1', String(x1));
      line.setAttribute('y1', String(y1));
      line.setAttribute('x2', String(point.x));
      line.setAttribute('y2', String(point.y));
      dot.setAttribute('cx', String(point.x));
      dot.setAttribute('cy', String(point.y));
      group.style.opacity = '';
    }
  }, []);
  const anchorTeeth = useMemo(() => [...shown].sort((a, b) => a - b), [shown]);
  const anchors = useMemo<MouthAnchors>(() => ({ teeth: anchorTeeth, onFrame }), [anchorTeeth, onFrame]);
  const labelsShown = callouts && labelsOn && items.length > 0;

  const side = (which: CalloutSide) => (
    <ul className={styles.callouts} data-side={which}>
      {items
        .filter((callout) => callout.side === which && shown.has(callout.tooth))
        .map((callout) => (
          <li key={callout.tooth}>
            <button
              type="button"
              ref={(element) => {
                if (element) labels.current.set(callout.tooth, element);
                else labels.current.delete(callout.tooth);
              }}
              className={styles.callout}
              data-status={callout.status}
              data-active={active === callout.tooth || undefined}
              aria-pressed={pinned === callout.tooth}
              onClick={() => select(callout.tooth)}
              onPointerEnter={() => setHovered(callout.tooth)}
              onPointerLeave={() => setHovered(null)}
              onFocus={() => setHovered(callout.tooth)}
              onBlur={() => setHovered(null)}
            >
              <span className={styles.calloutTooth}>{callout.tooth}</span>
              <span className={styles.calloutText}>{describe(callout)}</span>
            </button>
          </li>
        ))}
    </ul>
  );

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
          <div ref={stage} className={styles.stage}>
            <Mouth3D
              findings={findings}
              view={view}
              focusTooth={hovered ?? pinned ?? focusTooth}
              label={t('label', { view: viewName(view) })}
              cameraRef={camera}
              onCamera={setReadout}
              anchors={labelsShown ? anchors : undefined}
            />
            {labelsShown ? (
              <>
                <svg className={styles.leaders} aria-hidden="true">
                  {anchorTeeth.map((tooth) => (
                    <g
                      key={tooth}
                      ref={(element) => {
                        if (element) lines.current.set(tooth, element);
                        else lines.current.delete(tooth);
                      }}
                      data-active={active === tooth || undefined}
                      style={{ opacity: 0 }}
                    >
                      <line />
                      <circle r="3" />
                    </g>
                  ))}
                </svg>
                {side('left')}
                {side('right')}
              </>
            ) : null}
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
          {callouts && items.length > 0 ? (
            <div className={styles.key}>
              {/* Qué significa cada color: la misma convención del odontograma. */}
              <ul className={styles.legendList} aria-label={t('callouts.legend')}>
                {(['pending', 'done', 'missing'] as const).map((status) => (
                  <li key={status} data-status={status}>
                    {t(`callouts.status.${status}`)}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className={styles.toggle}
                aria-pressed={labelsOn}
                onClick={() => setLabelsOn((on) => !on)}
              >
                {t('callouts.toggle')}
              </button>
            </div>
          ) : null}
          {labelsShown ? (
            // En un escenario angosto no caben a los lados: aquí están todas.
            // En uno ancho, solo las que no alcanzaron lugar junto a la boca.
            <div className={styles.chipsBlock}>
              <p className={styles.chipsMore}>
                {t('callouts.more', { count: items.filter((callout) => !shown.has(callout.tooth)).length })}
              </p>
              <ul className={styles.chips} aria-label={t('callouts.list')}>
                {[...items]
                  // En la lista, por número de pieza: así se busca más rápido.
                  .sort((a, b) => a.tooth - b.tooth)
                  .map((callout) => (
                    <li key={callout.tooth} data-overflow={shown.has(callout.tooth) ? undefined : true}>
                      <button
                        type="button"
                        className={styles.chip}
                        data-status={callout.status}
                        aria-pressed={pinned === callout.tooth}
                        onClick={() => select(callout.tooth)}
                      >
                        <span className={styles.calloutTooth}>{callout.tooth}</span>
                        <span>{describe(callout)}</span>
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          ) : null}
          <p className={styles.hint}>{t('hint')}</p>
        </>
      ) : null}
    </section>
  );
}
