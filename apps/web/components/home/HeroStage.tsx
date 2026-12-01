'use client';

import { Odontogram } from '@dental/odontogram';
import { Button, Icon } from '@dental/ui';
import { useLocale, useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { formatMoney } from '@/lib/format';
import { useReducedMotion, useWebGL } from '../mouth/webgl';
import { SCRIPT } from './script';
import styles from './stage.module.css';

// three.js solo se descarga si hay WebGL y la portada se ve.
const Mouth3D = dynamic(() => import('@dental/odontogram/three').then((module) => module.Mouth3D), {
  ssr: false,
  loading: () => null,
});

const TYPE_MS = 26;
const HOLD_MS = 420;
const FOCUS_MS = 900;

// El único momento animado de la portada: una consulta dictada que se escribe
// sola. Cada frase al terminar marca su pieza en la boca en 3D (se resalta un
// momento) y suma al presupuesto. Con movimiento reducido se ve completa y
// quieta; sin WebGL, en el odontograma 2D.
export function HeroStage() {
  const t = useTranslations('Home.stage');
  const locale = useLocale();
  const webgl = useWebGL();
  const reduced = useReducedMotion();
  const [step, setStep] = useState(0);
  const [typed, setTyped] = useState(0);
  const [focus, setFocus] = useState<number | null>(null);
  const [run, setRun] = useState(0);

  const phrases = SCRIPT.map((_, index) => t(`say.${index}`));
  const finished = reduced === true || step >= SCRIPT.length;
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

  const findings = SCRIPT.slice(0, committed).map((item) => item.finding);
  const total = SCRIPT.slice(0, committed).reduce((sum, item) => sum + (item.plan?.priceUsd ?? 0), 0);
  const current = finished ? phrases[phrases.length - 1]! : (phrases[step] ?? '').slice(0, typed);

  return (
    <figure className={styles.stage} aria-labelledby="stage-caption">
      <div className={styles.scene}>
        {webgl ? (
          <Mouth3D
            findings={findings}
            view="clinical"
            focusTooth={finished ? null : focus}
            sway={reduced === false}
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

        <div className={styles.transcript}>
          <p className={styles.transcriptLabel}>
            <Icon name="mic" size={16} />
            {t('dictating')}
          </p>
          <p className={styles.phrase} aria-hidden="true">
            {current}
            {finished ? null : <span className={styles.caret} />}
          </p>
          {/* Para lectores de pantalla: la consulta completa, sin la animación. */}
          <ol className={styles.srOnly}>
            {phrases.map((phrase, index) => (
              <li key={index}>{phrase}</li>
            ))}
          </ol>
        </div>
      </div>

      <figcaption id="stage-caption" className={styles.caption}>
        <span>{t('caption')}</span>
        {reduced === false ? (
          <Button
            variant="ghost"
            aria-disabled={!finished || undefined}
            className={finished ? undefined : styles.waiting}
            onClick={() => {
              if (!finished) return;
              setStep(0);
              setTyped(0);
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
