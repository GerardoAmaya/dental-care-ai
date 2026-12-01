'use client';

import { Odontogram } from '@dental/odontogram';
import { Button, Icon } from '@dental/ui';
import { useLocale, useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import { useEffect, useState } from 'react';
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

// El único momento animado de la portada, en dos actos. Primero la IA escucha
// una consulta dictada que se escribe sola: cada frase marca su pieza en la
// boca en 3D y suma al presupuesto. Después la IA lee la radiografía: un
// barrido la recorre, sugiere una caries que no se dictó y, al confirmarla la
// dentista, entra a la boca. Con movimiento reducido se ve el final, quieto;
// sin WebGL, en el odontograma 2D.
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
  const findings = [
    ...SCRIPT.slice(0, committed).map((item) => item.finding),
    ...(confirmed ? [RADIOGRAPH.finding] : []),
  ];
  const total =
    SCRIPT.slice(0, committed).reduce((sum, item) => sum + (item.plan?.priceUsd ?? 0), 0) +
    (confirmed ? RADIOGRAPH.plan.priceUsd : 0);
  const current = dictated ? phrases[phrases.length - 1]! : (phrases[step] ?? '').slice(0, typed);
  const reading = shownAct !== 'dictation';

  return (
    <figure className={styles.stage} aria-label={t('label')}>
      {/* Una sola tarjeta: arriba la escena (nada la tapa) y abajo la franja
          con lo que la IA escucha o lee. */}
      <div className={styles.frame}>
        <div className={styles.scene}>
          {webgl ? (
            <Mouth3D
              findings={findings}
              view="clinical"
              focusTooth={reduced ? null : focus}
              sway={reduced === false}
              limited
              label={finished ? t('mouthDone') : t('mouthFilling')}
            />
          ) : webgl === false ? (
            <div className={styles.flat}>
              <Odontogram findings={findings} label={finished ? t('mouthDone') : t('mouthFilling')} />
            </div>
          ) : null}
          <p className={styles.total}>
            <span>{t('total')}</span>
            <span className={styles.amount}>{formatMoney(total, locale)}</span>
          </p>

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

        <div className={styles.console}>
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
      </div>

      <figcaption className={styles.caption}>
        {reduced === false ? (
          <Button
            variant="ghost"
            aria-disabled={!finished || undefined}
            className={finished ? undefined : styles.waiting}
            onClick={() => {
              if (!finished) return;
              setStep(0);
              setTyped(0);
              setAct('dictation');
              setRun((n) => n + 1);
            }}
          >
            <Icon name="replay" size={18} />
            {t('replay')}
          </Button>
        ) : null}
      </figcaption>
    </figure>
  );
}
