'use client';

import {
  dictationCapabilitiesSchema,
  MAX_RADIOGRAPH_BYTES,
  radiographResultSchema,
  radiographSampleSchema,
  type FindingOp,
  type HiddenCariesItem,
  type RadiographScore,
} from '@dental/shared';
import { Button } from '@dental/ui';
import { MotionConfig } from 'motion/react';
import { useLocale, useTranslations } from 'next-intl';
import { type ChangeEvent, useEffect, useId, useRef, useState } from 'react';
import { ApiRequestError, apiFetch } from '@/lib/api';
import { ProposalList, rowOf, type ProposalRow } from './ProposalList';
import styles from './dictation.module.css';

type Phase = 'idle' | 'loading' | 'analyzing' | 'review' | 'applying';

// Radiografía con IA (fase 7, docs/adr/0018). Una panorámica de ejemplo (del
// odontograma del paciente, con caries ocultas) o una subida por el doctor; la
// IA propone y el doctor confirma, igual que con el dictado. Siempre como
// sugerencia: no es un diagnóstico y la imagen no se guarda.
export function RadiographPanel({
  patientId,
  onApply,
  onFocusTooth,
}: {
  patientId: string;
  onApply: (ops: FindingOp[]) => Promise<void>;
  onFocusTooth: (tooth: number) => void;
}) {
  const t = useTranslations('Radiograph');
  const locale = useLocale();
  const o = useTranslations('Odontogram');
  const id = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [hidden, setHidden] = useState<HiddenCariesItem[] | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [rows, setRows] = useState<ProposalRow[]>([]);
  const [unrecognized, setUnrecognized] = useState<string[]>([]);
  const [score, setScore] = useState<RadiographScore | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch('/dictation/capabilities', dictationCapabilitiesSchema)
      .then((caps) => active && setEnabled(caps.interpret))
      .catch(() => active && setEnabled(false));
    return () => {
      active = false;
    };
  }, []);

  function reset() {
    setRows([]);
    setUnrecognized([]);
    setScore(null);
    setMessage(null);
  }

  async function loadSample() {
    reset();
    setPhase('loading');
    try {
      const sample = await apiFetch(`/patients/${patientId}/radiograph/sample`, radiographSampleSchema, {
        method: 'POST',
      });
      setImage(sample.image);
      setHidden(sample.hidden);
    } catch {
      setMessage(t('errors.sample'));
    }
    setPhase('idle');
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    reset();
    if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > MAX_RADIOGRAPH_BYTES) {
      setMessage(t('errors.file'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setImage(String(reader.result));
      setHidden(null);
    };
    reader.readAsDataURL(file);
  }

  async function analyze() {
    if (!image) return;
    reset();
    setPhase('analyzing');
    try {
      const result = await apiFetch(
        `/patients/${patientId}/radiograph/analyze?locale=${locale}`,
        radiographResultSchema,
        {
          method: 'POST',
          body: JSON.stringify({ image, ...(hidden ? { hidden } : {}) }),
        },
      );
      setRows(result.proposals.map((proposal) => rowOf(proposal)));
      setUnrecognized(result.unrecognized);
      setScore(result.score);
      if (result.proposals.length === 0) setMessage(t('none'));
      setPhase('review');
    } catch (caught) {
      setMessage(
        caught instanceof ApiRequestError && caught.status === 429
          ? t('errors.rateLimited')
          : caught instanceof ApiRequestError && caught.status === 400
            ? t('errors.file')
            : t('errors.failed'),
      );
      setPhase('idle');
    }
  }

  async function apply() {
    const ops: FindingOp[] = rows.filter((row) => row.checked).map((row) => ({ op: 'record', finding: row.finding }));
    if (ops.length === 0) return;
    setPhase('applying');
    await onApply(ops);
    setRows([]);
    setPhase('idle');
  }

  if (enabled === null) return null;
  const checked = rows.filter((row) => row.checked).length;
  const busy = phase === 'loading' || phase === 'analyzing' || phase === 'applying';
  const where = (item: HiddenCariesItem) => `${item.tooth} ${o(`surfaces.${item.surface}`)}`;

  return (
    <MotionConfig reducedMotion="user">
      <section className={styles.panel} aria-labelledby={`${id}-title`}>
        <div className={styles.head}>
          <h3 id={`${id}-title`} className={styles.title}>
            {t('title')}
          </h3>
          <p className={styles.lead}>{enabled ? t('lead') : t('notConfigured')}</p>
        </div>

        {enabled ? (
          <>
            <div className={styles.actions}>
              <Button variant="secondary" busy={phase === 'loading'} disabled={busy} onClick={() => void loadSample()}>
                {t('sample')}
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => fileRef.current?.click()}>
                {t('upload')}
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg"
                className={styles.fileInput}
                onChange={onFile}
                aria-label={t('upload')}
                tabIndex={-1}
              />
            </div>

            {image ? (
              <figure className={styles.radiograph}>
                {/* eslint-disable-next-line @next/next/no-img-element -- data URL local, sin optimización posible */}
                <img src={image} alt={hidden ? t('altSample') : t('altUpload')} />
                <figcaption className={styles.hint}>{hidden ? t('captionSample') : t('captionUpload')}</figcaption>
              </figure>
            ) : null}

            {image ? (
              <div className={styles.actions}>
                <Button variant="primary" busy={phase === 'analyzing'} disabled={busy} onClick={() => void analyze()}>
                  {phase === 'analyzing' ? t('analyzing') : t('analyze')}
                </Button>
              </div>
            ) : null}
          </>
        ) : null}

        <p className={styles.status} role="status">
          {message}
        </p>

        {score && hidden ? (
          <div className={styles.score}>
            <p>
              {t('score', {
                found: score.found,
                hidden: score.hidden,
                surface: score.surfaceCorrect,
                falseAlarms: score.falseAlarms,
              })}
            </p>
            <p className={styles.hint}>{t('answers', { list: hidden.map(where).join(', ') })}</p>
          </div>
        ) : null}

        {rows.length > 0 || unrecognized.length > 0 ? (
          <div className={styles.review}>
            <h4 className={styles.subtitle}>{t('reviewTitle')}</h4>
            <p className={styles.hint}>{t('reviewLead')}</p>
            <ProposalList
              rows={rows}
              disabled={phase === 'applying'}
              onToggle={(key) =>
                setRows((current) => current.map((row) => (row.key === key ? { ...row, checked: !row.checked } : row)))
              }
              onFocusTooth={onFocusTooth}
            />
            {unrecognized.length > 0 ? (
              <div className={styles.unrecognized}>
                <p className={styles.unrecognizedTitle}>{t('unrecognizedTitle')}</p>
                <ul>
                  {unrecognized.map((text, index) => (
                    <li key={index}>{text}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {rows.length > 0 ? (
              <div className={styles.actions}>
                <Button
                  variant="primary"
                  busy={phase === 'applying'}
                  disabled={checked === 0}
                  onClick={() => void apply()}
                >
                  {t('apply', { count: checked })}
                </Button>
                <Button variant="ghost" disabled={phase === 'applying'} onClick={reset}>
                  {t('discard')}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
    </MotionConfig>
  );
}
