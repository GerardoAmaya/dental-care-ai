'use client';

import { Odontogram } from '@dental/odontogram';
import { surfaceName, type Finding, type Quote } from '@dental/shared';
import { Button, Icon } from '@dental/ui';
import { useLocale, useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { formatCents } from '@/lib/format';
import { useWebGL } from './webgl';
import styles from './presentation.module.css';

const Mouth3D = dynamic(() => import('@dental/odontogram/three').then((module) => module.Mouth3D), {
  ssr: false,
  loading: () => null,
});

// Modo presentación (PLAN.md, fase 2): el plan tratamiento por tratamiento,
// con la pieza destacada en 3D y el resto atenuado. Ocupa toda la pantalla
// (un <dialog> modal: atrapa el foco, Escape lo cierra y el resto de la página
// queda inerte), para que la dentista gire la pantalla hacia el paciente sin
// el ruido de la ficha. Es el mismo recorrido en el sillón y en el link.
export function Presentation({
  items,
  findings,
  onClose,
}: {
  items: Quote['items'];
  findings: readonly Finding[];
  onClose: () => void;
}) {
  const t = useTranslations('Presentation');
  const p = useTranslations('PatientLink');
  const o = useTranslations('Odontogram');
  const locale = useLocale();
  const webgl = useWebGL();
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const element = dialog.current;
    // Quien abrió la presentación recupera el foco al cerrarla: React quita el
    // diálogo del DOM y el navegador no lo devuelve solo.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (element && !element.open) element.showModal();
    return () => {
      element?.close();
      opener?.focus();
    };
  }, []);

  const go = (delta: number) => setIndex((current) => Math.max(0, Math.min(items.length - 1, current + delta)));

  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      go(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      go(-1);
    }
  }

  const item = items[Math.min(index, items.length - 1)];
  const where = !item
    ? ''
    : item.finding.scope === 'surface'
      ? `${p('on', { tooth: item.finding.tooth })}, ${o(`surfaces.${surfaceName(item.finding.tooth, item.finding.surface)}`)}`
      : p('on', { tooth: item.finding.tooth });

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="presentation-title"
      // Escape: el navegador cierra el diálogo; aquí se avisa a quien lo abrió.
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={onKeyDown}
    >
      <div className={styles.shell}>
        <header className={styles.bar}>
          <h2 id="presentation-title" className={styles.title}>
            {t('title')}
          </h2>
          <Button variant="ghost" onClick={onClose}>
            <Icon name="chevronLeft" size={18} />
            {t('close')}
          </Button>
        </header>

        {item ? (
          <>
            <div className={styles.stage}>
              {webgl ? (
                <Mouth3D
                  findings={findings}
                  view="clinical"
                  focusTooth={item.finding.tooth}
                  label={t('mouthLabel', { tooth: item.finding.tooth })}
                />
              ) : webgl === false ? (
                <div className={styles.flat}>
                  <Odontogram findings={findings} label={p('chartLabel')} />
                </div>
              ) : null}
            </div>

            <div className={styles.info}>
              {/* Puntos de avance: cada uno lleva a su paso. */}
              <ol className={styles.dots}>
                {items.map((entry, position) => (
                  <li key={entry.key}>
                    <button
                      type="button"
                      className={styles.dot}
                      aria-current={position === index ? 'step' : undefined}
                      aria-label={t('goTo', {
                        step: position + 1,
                        treatment: o(`treatments.${entry.treatment}`),
                      })}
                      onClick={() => setIndex(position)}
                    >
                      <span />
                    </button>
                  </li>
                ))}
              </ol>

              <div className={styles.step} aria-live="polite">
                <p className={styles.counter}>{t('step', { current: index + 1, total: items.length })}</p>
                <h3 className={styles.treatment}>{o(`treatments.${item.treatment}`)}</h3>
                <p className={styles.where}>{where}</p>
                <p className={styles.explain}>{p(`explain.${item.treatment}`)}</p>
                {item.priceCents === null ? null : (
                  <p className={styles.price}>{formatCents(item.priceCents, locale)}</p>
                )}
              </div>

              <div className={styles.controls}>
                <Button size="large" onClick={() => go(-1)} disabled={index === 0}>
                  <Icon name="chevronLeft" size={18} />
                  {t('prev')}
                </Button>
                <Button size="large" variant="primary" onClick={() => go(1)} disabled={index === items.length - 1}>
                  {t('next')}
                  <Icon name="chevronRight" size={18} />
                </Button>
              </div>
              <p className={styles.keys}>{t('keys')}</p>
            </div>
          </>
        ) : (
          <div className={styles.info}>
            <p className={styles.explain}>{t('empty')}</p>
            <Button onClick={onClose}>{t('close')}</Button>
          </div>
        )}
      </div>
    </dialog>
  );
}
