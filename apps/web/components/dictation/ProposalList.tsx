'use client';

import { keyOf, keyString, surfaceName, type Proposal } from '@dental/shared';
import { DURATION, EASE_OUT, Icon } from '@dental/ui';
import { AnimatePresence, motion } from 'motion/react';
import { useLocale, useTranslations } from 'next-intl';
import { useId } from 'react';
import styles from './dictation.module.css';

export type ProposalRow = Proposal & { key: string; checked: boolean };

export function rowOf(proposal: Proposal, checked = true): ProposalRow {
  return { ...proposal, key: keyString(keyOf(proposal.finding)), checked };
}

// Propuestas de la IA para revisar: casilla por ítem, la cita (o la señal
// vista en la radiografía) y un botón para ubicar la pieza. La comparten el
// dictado y la radiografía.
export function ProposalList({
  rows,
  disabled,
  onToggle,
  onFocusTooth,
}: {
  rows: readonly ProposalRow[];
  disabled: boolean;
  onToggle: (key: string) => void;
  onFocusTooth: (tooth: number) => void;
}) {
  const t = useTranslations('Dictation');
  const c = useTranslations('Chart');
  const o = useTranslations('Odontogram');
  const locale = useLocale();
  const id = useId();

  return (
    <ul className={styles.proposals}>
      <AnimatePresence initial={false}>
        {rows.map((row) => {
          const { finding } = row;
          const what = o(`conditions.${finding.condition}`);
          const where =
            finding.scope === 'surface' ? o(`surfaces.${surfaceName(finding.tooth, finding.surface)}`) : null;
          const status = c(`status.${finding.status}`);
          return (
            <motion.li
              key={row.key}
              layout="position"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: DURATION.base, ease: EASE_OUT }}
              className={styles.proposal}
              data-checked={row.checked}
            >
              <input
                id={`${id}-${row.key}`}
                type="checkbox"
                checked={row.checked}
                onChange={() => onToggle(row.key)}
                disabled={disabled}
              />
              <label htmlFor={`${id}-${row.key}`} className={styles.proposalBody}>
                <span className={styles.proposalLine}>
                  <span className={styles.tooth}>{finding.tooth}</span>
                  <span>{where ? t('itemSurface', { what, where }) : what}</span>
                  <span
                    className={styles.badge}
                    data-pending={finding.status === 'diagnosis' || finding.status === 'planned'}
                  >
                    {row.kind === 'change' && row.previous
                      ? t('changes', {
                          from: c(`status.${row.previous}`).toLocaleLowerCase(locale),
                          to: status.toLocaleLowerCase(locale),
                        })
                      : status}
                  </span>
                </span>
                {row.quote ? <q className={styles.quote}>{row.quote}</q> : null}
              </label>
              <button
                type="button"
                className={styles.locate}
                onClick={() => onFocusTooth(finding.tooth)}
                aria-label={t('locate', { tooth: finding.tooth })}
              >
                <Icon name="tooth" size={18} />
              </button>
            </motion.li>
          );
        })}
      </AnimatePresence>
    </ul>
  );
}
