'use client';

import {
  diffFindings,
  surfaceName,
  timelineSchema,
  type FindingChange,
  type Timeline as TimelineData,
} from '@dental/shared';
import { Odontogram } from '@dental/odontogram';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { MouthViewer } from '../mouth/MouthViewer';
import styles from './timeline.module.css';

// Línea de tiempo entre consultas (fase 5): el deslizador recorre las visitas y
// el odontograma muestra la boca como quedó en cada una. Comparar pone dos
// consultas lado a lado con la lista de lo que cambió.
export function Timeline({ patientId }: { patientId: string }) {
  const t = useTranslations('Timeline');
  const o = useTranslations('Odontogram');
  const c = useTranslations('Chart');
  const format = useFormatter();
  const locale = useLocale();
  const id = useId();
  const [data, setData] = useState<TimelineData | null>(null);
  const [failed, setFailed] = useState(false);
  const [index, setIndex] = useState(0);
  const [compare, setCompare] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch(`/patients/${patientId}/timeline`, timelineSchema)
      .then((value) => {
        if (!active) return;
        setData(value);
        setIndex(Math.max(0, value.visits.length - 1));
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [patientId]);

  if (failed) return <p className={styles.muted}>{t('error')}</p>;
  if (!data || data.visits.length === 0) return null;

  const visits = data.visits;
  const current = visits[index]!;
  const when = (iso: string) => format.dateTime(new Date(`${iso}T12:00:00Z`), { dateStyle: 'medium', timeZone: 'UTC' });
  const base = compare === null ? null : visits[compare]!;
  const [older, newer] = base && compare! > index ? [current, base] : [base, current];
  const changes = older && newer ? diffFindings(older.findings, newer.findings) : [];

  const describe = (change: FindingChange) => {
    const finding = change.finding;
    const where =
      finding.scope === 'surface'
        ? `${finding.tooth} ${o(`surfaces.${surfaceName(finding.tooth, finding.surface)}`)}`
        : String(finding.tooth);
    const what = o(`conditions.${finding.condition}`);
    const status = c(`status.${finding.status}`).toLocaleLowerCase(locale);
    if (change.kind === 'added') return t('added', { what, where, status });
    if (change.kind === 'removed') return t('removed', { what, where });
    return t('changed', { what, where, from: c(`status.${change.from}`).toLocaleLowerCase(locale), to: status });
  };

  return (
    <section className={styles.timeline} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={styles.title}>
        {t('title')}
      </h2>

      {visits.length > 1 ? (
        <div className={styles.slider}>
          <label className={styles.label} htmlFor={`${id}-range`}>
            {t('sliderLabel')}
          </label>
          <input
            id={`${id}-range`}
            type="range"
            min={0}
            max={visits.length - 1}
            step={1}
            value={index}
            list={`${id}-ticks`}
            aria-valuetext={t('visitOf', { date: when(current.visitedOn), number: index + 1, total: visits.length })}
            onChange={(event) => setIndex(Number(event.target.value))}
            className={styles.range}
          />
          <datalist id={`${id}-ticks`}>
            {visits.map((visit, position) => (
              <option key={visit.id} value={position} />
            ))}
          </datalist>
          <ol className={styles.ticks} aria-hidden="true">
            {/* Con muchas consultas, solo los extremos: no caben todas las fechas. */}
            {visits.map((visit, position) =>
              visits.length <= 5 || position === 0 || position === visits.length - 1 ? (
                <li key={visit.id} data-active={position === index}>
                  {when(visit.visitedOn)}
                </li>
              ) : null,
            )}
          </ol>
        </div>
      ) : null}

      <p className={styles.caption} role="status">
        {t('caption', {
          date: when(current.visitedOn),
          dentist: current.dentistName,
          count: current.changes,
        })}
      </p>

      {visits.length > 1 ? (
        <div className={styles.compareBar}>
          <label className={styles.label} htmlFor={`${id}-compare`}>
            {t('compareLabel')}
          </label>
          <select
            id={`${id}-compare`}
            className={styles.select}
            value={compare ?? ''}
            onChange={(event) => setCompare(event.target.value === '' ? null : Number(event.target.value))}
          >
            <option value="">{t('noCompare')}</option>
            {visits.map((visit, position) =>
              position === index ? null : (
                <option key={visit.id} value={position}>
                  {when(visit.visitedOn)}
                </option>
              ),
            )}
          </select>
        </div>
      ) : null}

      {older && newer ? (
        <>
          <div className={styles.pair}>
            <figure className={styles.figure}>
              <figcaption className={styles.figcaption}>{when(older.visitedOn)}</figcaption>
              <Odontogram findings={older.findings} label={t('chartAt', { date: when(older.visitedOn) })} />
            </figure>
            <figure className={styles.figure}>
              <figcaption className={styles.figcaption}>{when(newer.visitedOn)}</figcaption>
              <Odontogram findings={newer.findings} label={t('chartAt', { date: when(newer.visitedOn) })} />
            </figure>
          </div>
          <h3 className={styles.subtitle}>
            {t('changesTitle', { from: when(older.visitedOn), to: when(newer.visitedOn) })}
          </h3>
          {changes.length === 0 ? (
            <p className={styles.muted}>{t('noChanges')}</p>
          ) : (
            <ul className={styles.changes}>
              {changes.map((change, position) => (
                <li key={position} data-kind={change.kind}>
                  {describe(change)}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <figure className={styles.figure}>
          <Odontogram findings={current.findings} label={t('chartAt', { date: when(current.visitedOn) })} />
        </figure>
      )}

      {/* La misma consulta del deslizador, en 3D. Uno solo aunque se comparen
          dos: un segundo lienzo WebGL pesa demasiado en un celular. */}
      <MouthViewer
        level={3}
        findings={current.findings}
        title={t('mouthAt', { date: when(current.visitedOn) })}
        chartLabel={t('chartAt', { date: when(current.visitedOn) })}
        views={['clinical', 'today']}
        viewLabels={{ today: t('realistic') }}
      />
    </section>
  );
}
