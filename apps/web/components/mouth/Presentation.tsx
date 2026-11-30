'use client';

import { surfaceName, type Finding, type Quote } from '@dental/shared';
import { Button, Icon } from '@dental/ui';
import { useLocale, useTranslations } from 'next-intl';
import { type KeyboardEvent, useState } from 'react';
import { formatCents } from '@/lib/format';
import { MouthViewer } from './MouthViewer';
import styles from './presentation.module.css';

// Modo presentación (PLAN.md, fase 2): el plan tratamiento por tratamiento,
// con la pieza destacada en 3D y el resto atenuado. Es el mismo recorrido en
// el sillón (la dentista) y en el link (el paciente).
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
  const m = useTranslations('Mouth');
  const locale = useLocale();
  const [index, setIndex] = useState(0);

  if (items.length === 0) {
    return (
      <section className={styles.panel}>
        <p className={styles.muted}>{t('empty')}</p>
        <Button onClick={onClose}>{t('close')}</Button>
      </section>
    );
  }

  const item = items[Math.min(index, items.length - 1)]!;
  const where =
    item.finding.scope === 'surface'
      ? `${p('on', { tooth: item.finding.tooth })}, ${o(`surfaces.${surfaceName(item.finding.tooth, item.finding.surface)}`)}`
      : p('on', { tooth: item.finding.tooth });
  const go = (delta: number) => setIndex((current) => Math.max(0, Math.min(items.length - 1, current + delta)));

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      go(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      go(-1);
    } else if (event.key === 'Escape') {
      onClose();
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="presentation-title" onKeyDown={onKeyDown}>
      <div className={styles.head}>
        <h2 id="presentation-title" className={styles.title}>
          {t('title')}
        </h2>
        <Button variant="ghost" onClick={onClose}>
          {t('close')}
        </Button>
      </div>

      <MouthViewer
        findings={findings}
        title={m('staffTitle')}
        chartLabel={p('chartLabel')}
        focusTooth={item.finding.tooth}
      />

      <div className={styles.step} aria-live="polite">
        <p className={styles.counter}>{t('step', { current: index + 1, total: items.length })}</p>
        <div className={styles.stepHead}>
          <h3 className={styles.treatment}>{o(`treatments.${item.treatment}`)}</h3>
          <span className={styles.price}>{item.priceCents === null ? '' : formatCents(item.priceCents, locale)}</span>
        </div>
        <p className={styles.where}>{where}</p>
        <p className={styles.explain}>{p(`explain.${item.treatment}`)}</p>
      </div>

      <div className={styles.controls}>
        <Button onClick={() => go(-1)} disabled={index === 0}>
          <Icon name="chevronLeft" size={18} />
          {t('prev')}
        </Button>
        <Button variant="primary" onClick={() => go(1)} disabled={index === items.length - 1}>
          {t('next')}
          <Icon name="chevronRight" size={18} />
        </Button>
      </div>
      <p className={styles.muted}>{t('keys')}</p>
    </section>
  );
}
