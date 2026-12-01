'use client';

import { Odontogram } from '@dental/odontogram';
import type { MouthAnchors, ToothAnchor } from '@dental/odontogram/three';
import { Button, Icon } from '@dental/ui';
import { useLocale, useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatMoney } from '@/lib/format';
import { useReducedMotion, useWebGL } from '../mouth/webgl';
import { RADIOGRAPH, SCRIPT } from './script';
import styles from './stage.module.css';

// three.js solo se descarga si hay WebGL y la portada se ve.
const Mouth3D = dynamic(() => import('@dental/odontogram/three').then((module) => module.Mouth3D), {
  ssr: false,
  loading: () => null,
});

const TYPE_MS = 42;
const HOLD_MS = 950;
const FOCUS_MS = 1500;
// Segundo acto: la radiografía entra, el barrido la recorre y la IA sugiere.
const READ_AFTER_MS = 1800;
const SCAN_MS = 5500;
const CONFIRM_MS = 4500;

type Act = 'dictation' | 'scan' | 'found' | 'done';

// Lado del paciente: su derecha (cuadrantes 1 y 4) queda a la izquierda de la
// pantalla, como en una radiografía.
function sideOf(tooth: number): 'left' | 'right' {
  const quadrant = Math.floor(tooth / 10);
  return quadrant === 1 || quadrant === 4 ? 'left' : 'right';
}

// Piezas con etiqueta, en el orden en que aparecen en la consulta.
const CALLOUT_TEETH = [...new Set([...SCRIPT.map((step) => step.finding.tooth), RADIOGRAPH.finding.tooth])];

// El único momento animado de la portada, en dos actos, sobre un negatoscopio.
// Primero la IA escucha una consulta dictada: cada frase marca su pieza en la
// boca en 3D, le pone una etiqueta al costado con su precio y suma al
// presupuesto. Después la IA lee la radiografía: un barrido la recorre, sugiere
// una caries que no se dictó y, al confirmarla la dentista, entra a la boca.
// Con movimiento reducido se ve el final, quieto; sin WebGL, en el odontograma
// 2D (sin líneas guía).
export function HeroStage() {
  const t = useTranslations('Home.stage');
  const locale = useLocale();
  const webgl = useWebGL();
  const reduced = useReducedMotion();
  const [step, setStep] = useState(0);
  const [typed, setTyped] = useState(0);
  const [focus, setFocus] = useState<number | null>(null);
  const [run, setRun] = useState(0);
  const [act, setAct] = useState<Act>('dictation');

  const phrases = SCRIPT.map((_, index) => t(`say.${index}`));
  const dictated = reduced === true || step >= SCRIPT.length;
  const shownAct: Act = reduced ? 'done' : act;
  const finished = shownAct === 'done';
  const committed = reduced ? SCRIPT.length : step;

  useEffect(() => {
    if (reduced !== false || step >= SCRIPT.length) return;
    const phrase = phrases[step] ?? '';
    if (typed < phrase.length) {
      const id = window.setTimeout(() => setTyped((n) => n + 1), TYPE_MS);
      return () => window.clearTimeout(id);
    }
    const id = window.setTimeout(() => {
      setFocus(SCRIPT[step]!.finding.tooth);
      setStep((n) => n + 1);
      setTyped(0);
    }, HOLD_MS);
    return () => window.clearTimeout(id);
    // phrases depende del idioma: el texto ya está fijo para este paso.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced, step, typed, run]);

  useEffect(() => {
    if (focus === null) return;
    const id = window.setTimeout(() => setFocus(null), FOCUS_MS);
    return () => window.clearTimeout(id);
  }, [focus]);

  // Segundo acto: al terminar el dictado entra la radiografía.
  useEffect(() => {
    if (reduced !== false) return;
    const next: Partial<Record<Act, [Act, number]>> = {
      dictation: ['scan', READ_AFTER_MS],
      scan: ['found', SCAN_MS],
      found: ['done', CONFIRM_MS],
    };
    const move = next[act];
    if (!move || (act === 'dictation' && !dictated)) return;
    const id = window.setTimeout(() => {
      setAct(move[0]);
      if (move[0] === 'done') setFocus(RADIOGRAPH.finding.tooth);
    }, move[1]);
    return () => window.clearTimeout(id);
  }, [reduced, act, dictated]);

  const confirmed = shownAct === 'done';
  const steps = SCRIPT.slice(0, committed);
  const findings = [...steps.map((item) => item.finding), ...(confirmed ? [RADIOGRAPH.finding] : [])];
  const total =
    steps.reduce((sum, item) => sum + (item.plan?.priceUsd ?? 0), 0) + (confirmed ? RADIOGRAPH.plan.priceUsd : 0);
  const current = dictated ? phrases[phrases.length - 1]! : (phrases[step] ?? '').slice(0, typed);
  const reading = shownAct !== 'dictation';
  const lastTooth = confirmed ? RADIOGRAPH.finding.tooth : steps.at(-1)?.finding.tooth;
  const shownTooth = focus ?? lastTooth ?? null;

  // Etiquetas: una por pieza ya registrada, con lo que se planificó y su precio.
  const callouts = useMemo(() => {
    const priced = new Map<number, number>();
    for (const item of steps)
      priced.set(item.finding.tooth, (priced.get(item.finding.tooth) ?? 0) + (item.plan?.priceUsd ?? 0));
    if (confirmed) priced.set(RADIOGRAPH.finding.tooth, RADIOGRAPH.plan.priceUsd);
    return CALLOUT_TEETH.filter((tooth) => priced.has(tooth)).map((tooth) => ({ tooth, price: priced.get(tooth)! }));
    // steps cambia con committed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [committed, confirmed]);

  // Líneas guía: del borde de cada etiqueta a su pieza. Se mueven en cada
  // cuadro del 3D tocando el DOM directo, sin renderizar con React.
  const scene = useRef<HTMLDivElement>(null);
  const mouth = useRef<HTMLDivElement>(null);
  const labels = useRef(new Map<number, HTMLLIElement>());
  const lines = useRef(new Map<number, SVGGElement>());
  const onFrame = useCallback((points: ReadonlyMap<number, ToothAnchor>) => {
    const box = scene.current?.getBoundingClientRect();
    const canvas = mouth.current?.getBoundingClientRect();
    if (!box || !canvas) return;
    for (const [tooth, group] of lines.current) {
      const point = points.get(tooth);
      const label = labels.current.get(tooth)?.getBoundingClientRect();
      // Sin etiqueta visible (celular), sin línea.
      if (!point || !label || label.width === 0) {
        group.style.opacity = '0';
        continue;
      }
      const x2 = canvas.left - box.left + point.x;
      const y2 = canvas.top - box.top + point.y;
      const x1 = sideOf(tooth) === 'left' ? label.right - box.left : label.left - box.left;
      const y1 = label.top - box.top + label.height / 2;
      const [line, dot] = group.children as unknown as [SVGLineElement, SVGCircleElement];
      line.setAttribute('x1', String(x1));
      line.setAttribute('y1', String(y1));
      line.setAttribute('x2', String(x2));
      line.setAttribute('y2', String(y2));
      dot.setAttribute('cx', String(x2));
      dot.setAttribute('cy', String(y2));
      group.style.opacity = '';
    }
  }, []);
  const anchors = useMemo<MouthAnchors>(() => ({ teeth: CALLOUT_TEETH, onFrame }), [onFrame]);

  const label = finished ? t('mouthDone') : t('mouthFilling');
  const side = (which: 'left' | 'right') => (
    <ol className={styles.callouts} data-side={which} aria-hidden="true">
      {callouts
        .filter((callout) => sideOf(callout.tooth) === which)
        .map((callout) => (
          <li
            key={callout.tooth}
            ref={(element) => {
              if (element) labels.current.set(callout.tooth, element);
              else labels.current.delete(callout.tooth);
            }}
            className={styles.callout}
            data-active={shownTooth === callout.tooth || undefined}
          >
            <span className={styles.calloutTooth}>{callout.tooth}</span>
            <span className={styles.calloutText}>{t(`callouts.${callout.tooth}`)}</span>
            {callout.price > 0 ? (
              <span className={styles.calloutPrice}>{formatMoney(callout.price, locale)}</span>
            ) : null}
          </li>
        ))}
    </ol>
  );

  return (
    <figure className={styles.stage} aria-label={t('label')}>
      <div ref={scene} className={styles.scene}>
        {/* Ejes de los cuatro cuadrantes FDI, como en una placa. */}
        <div className={styles.axes} aria-hidden="true">
          <span className={styles.axisTop}>
            <span>18</span>
            <span>11</span>
            <span>21</span>
            <span>28</span>
          </span>
          <span className={styles.axisBottom}>
            <span>48</span>
            <span>41</span>
            <span>31</span>
            <span>38</span>
          </span>
        </div>

        <div ref={mouth} className={styles.mouth}>
          {webgl ? (
            <Mouth3D
              findings={findings}
              view="clinical"
              focusTooth={reduced ? null : focus}
              sway={reduced === false}
              limited
              label={label}
              anchors={anchors}
              closeness={1.3}
            />
          ) : webgl === false ? (
            <div className={styles.flat}>
              <Odontogram findings={findings} label={label} />
            </div>
          ) : null}
        </div>

        {webgl ? (
          <svg className={styles.leaders} aria-hidden="true">
            {callouts.map((callout) => (
              <g
                key={callout.tooth}
                ref={(element) => {
                  if (element) lines.current.set(callout.tooth, element);
                  else lines.current.delete(callout.tooth);
                }}
                data-active={shownTooth === callout.tooth || undefined}
                style={{ opacity: 0 }}
              >
                <line />
                <circle r="3" />
              </g>
            ))}
          </svg>
        ) : null}

        {side('left')}
        {side('right')}

        {/* La radiografía toma la escena mientras la IA la lee; al
            confirmarse se retira y la boca muestra la 26. */}
        {shownAct === 'scan' || shownAct === 'found' ? (
          <div className={styles.filmLayer}>
            <div className={styles.film}>
              <Image
                src="/landing/panoramic.webp"
                width={960}
                height={492}
                alt={t('radiographAlt')}
                className={styles.filmImage}
              />
              {shownAct === 'scan' ? <span className={styles.sweep} aria-hidden="true" /> : null}
              {shownAct === 'found' ? (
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
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {/* Franja de lectura: los datos de la consulta y lo que la IA escucha. */}
      <div className={styles.console}>
        <dl className={styles.readout} aria-label={t('readout.label')}>
          <div>
            <dt>{t('readout.tooth')}</dt>
            <dd>{shownTooth ?? t('readout.none')}</dd>
          </div>
          <div>
            <dt>{t('readout.findings')}</dt>
            <dd>{findings.length}</dd>
          </div>
          <div>
            <dt>{t('readout.source')}</dt>
            <dd>{reading ? t('readout.sourceRadiograph') : t('readout.sourceDictation')}</dd>
          </div>
          <div>
            <dt>{t('readout.total')}</dt>
            <dd className={styles.total}>{formatMoney(total, locale)}</dd>
          </div>
        </dl>
        <div className={styles.transcript}>
          <p className={styles.consoleLabel}>
            <Icon name={reading ? 'search' : 'mic'} size={16} />
            {reading ? t('reading') : t('dictating')}
          </p>
          {reading ? (
            <p className={styles.phrase} role="status">
              {shownAct === 'scan' ? t('scanning') : shownAct === 'found' ? t('suggests') : t('confirmed')}
            </p>
          ) : (
            <p className={styles.phrase} aria-hidden="true">
              {current}
              {dictated ? null : <span className={styles.caret} />}
            </p>
          )}
          {/* Para lectores de pantalla: la consulta completa, sin la animación. */}
          <ol className={styles.srOnly}>
            {phrases.map((phrase, index) => (
              <li key={index}>{phrase}</li>
            ))}
            <li>{t('confirmed')}</li>
          </ol>
        </div>
        {reduced === false ? (
          <Button
            variant="ghost"
            className={finished ? styles.replay : `${styles.replay} ${styles.waiting}`}
            aria-disabled={!finished || undefined}
            onClick={() => {
              if (!finished) return;
              setStep(0);
              setTyped(0);
              setAct('dictation');
              setFocus(null);
              setRun((n) => n + 1);
            }}
          >
            <Icon name="replay" size={18} />
            {t('replay')}
          </Button>
        ) : null}
      </div>
    </figure>
  );
}
