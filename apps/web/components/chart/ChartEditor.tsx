'use client';

import {
  buildQuote,
  civilDate,
  chartSchema,
  foldFindings,
  inverseOf,
  keyOf,
  keyString,
  priceListSchema,
  surfaceName,
  visitSchema,
  type Chart,
  type Finding,
  type FindingKey,
  type FindingOp,
  type FindingStatus,
  type PriceList,
  type Surface,
} from '@dental/shared';
import { Button, Icon } from '@dental/ui';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { type KeyboardEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { ApiRequestError, apiFetch } from '@/lib/api';
import { formatCents } from '@/lib/format';
import { WIDE } from '../odontogram/geometry';
import { Odontogram, type ChartSelection } from '../odontogram/Odontogram';
import styles from './chart.module.css';

type Condition = Finding['condition'];

// Atajos del plan (PLAN.md, odontograma 2D).
const CONDITION_KEYS: Record<string, Condition> = {
  c: 'caries',
  r: 'resin',
  s: 'sealant',
  e: 'root_canal',
  o: 'crown',
  x: 'extraction',
  a: 'missing',
  i: 'implant',
};
const CONDITIONS = Object.entries(CONDITION_KEYS) as [string, Condition][];
const SURFACE_CONDITIONS = new Set<Condition>(['caries', 'resin', 'sealant']);
const SURFACE_KEYS: Surface[] = ['occlusal', 'buccal', 'lingual', 'mesial', 'distal'];
const STATUSES: FindingStatus[] = ['diagnosis', 'planned', 'done', 'existing'];
const [UPPER_ROW, LOWER_ROW] = [WIDE.rows[0]!.teeth, WIDE.rows[1]!.teeth];

function sameKey(a: FindingKey, b: FindingKey): boolean {
  return keyString(a) === keyString(b);
}

// Pieza vecina con el teclado: izquierda y derecha dentro de la arcada, arriba
// y abajo a la pieza de la otra arcada en la misma columna del odontograma.
function neighbour(tooth: number, key: string): number {
  const upper = UPPER_ROW.includes(tooth);
  const row = upper ? UPPER_ROW : LOWER_ROW;
  const index = row.indexOf(tooth);
  if (key === 'ArrowLeft') return row[Math.max(0, index - 1)]!;
  if (key === 'ArrowRight') return row[Math.min(row.length - 1, index + 1)]!;
  if (key === 'ArrowUp' && !upper) return UPPER_ROW[index]!;
  if (key === 'ArrowDown' && upper) return LOWER_ROW[index]!;
  return tooth;
}

type Load = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; chart: Chart; prices: PriceList };

// Editor del odontograma: selección con puntero o teclado, registro con las
// letras del plan, deshacer como evento inverso y presupuesto en vivo. Los
// cambios se muestran al instante y se guardan en lotes idempotentes; si
// guardar falla, se revierten y se avisa.
export function ChartEditor({ patientId, patientName }: { patientId: string; patientName: string }) {
  const t = useTranslations('Chart');
  const o = useTranslations('Odontogram');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [selection, setSelection] = useState<ChartSelection>({ tooth: 16, surface: 'occlusal' });
  const [status, setStatus] = useState<FindingStatus>('diagnosis');
  const [undoStack, setUndoStack] = useState<FindingOp[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [startingVisit, setStartingVisit] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([apiFetch(`/patients/${patientId}/chart`, chartSchema), apiFetch('/prices', priceListSchema)])
      .then(([chart, prices]) => active && setLoad({ kind: 'ready', chart, prices }))
      .catch((caught: unknown) => {
        if (!active) return;
        if (caught instanceof ApiRequestError && caught.status === 401) router.replace('/login');
        else setLoad({ kind: 'error' });
      });
    return () => {
      active = false;
    };
  }, [patientId, attempt, router]);

  const chart = load.kind === 'ready' ? load.chart : null;
  const findings = useMemo(() => chart?.findings ?? [], [chart]);
  const visit = chart?.visits.find((candidate) => candidate.visitedOn === civilDate()) ?? null;

  const where = useCallback(
    (key: FindingKey) =>
      key.scope === 'surface'
        ? `${key.tooth} ${o(`surfaces.${surfaceName(key.tooth, key.surface)}`)}`
        : String(key.tooth),
    [o],
  );

  const save = useCallback(
    async (op: FindingOp, undoing: boolean) => {
      if (load.kind !== 'ready' || !visit) return;
      const before = load.chart;
      const optimistic = foldFindings([...before.findings.map((finding) => ({ op: 'record' as const, finding })), op]);
      setLoad({ ...load, chart: { ...before, findings: optimistic } });
      setError(null);
      if (!undoing) setUndoStack((stack) => [...stack, inverseOf(op, before.findings)]);
      try {
        const saved = await apiFetch(`/patients/${patientId}/findings`, chartSchema, {
          method: 'POST',
          body: JSON.stringify({ visitId: visit.id, batchId: crypto.randomUUID(), ops: [op] }),
        });
        setLoad((current) => (current.kind === 'ready' ? { ...current, chart: saved } : current));
        const key = op.op === 'record' ? keyOf(op.finding) : op.key;
        const what = o(`conditions.${key.condition}`);
        setAnnouncement(
          undoing
            ? t('undone')
            : op.op === 'record'
              ? t('recorded', {
                  what,
                  where: where(key),
                  status: t(`status.${op.finding.status}`).toLocaleLowerCase(locale),
                })
              : t('removed', { what, where: where(key) }),
        );
      } catch {
        // Revertir: el estado vuelve a lo que estaba guardado.
        setLoad((current) => (current.kind === 'ready' ? { ...current, chart: before } : current));
        if (!undoing) setUndoStack((stack) => stack.slice(0, -1));
        setError(t('saveError'));
      }
    },
    [load, visit, patientId, o, t, where, locale],
  );

  const apply = useCallback(
    (condition: Condition) => {
      const key: FindingKey = SURFACE_CONDITIONS.has(condition)
        ? ({ scope: 'surface', tooth: selection.tooth, surface: selection.surface, condition } as FindingKey)
        : ({ scope: 'tooth', tooth: selection.tooth, condition } as FindingKey);
      const existing = findings.find((finding) => sameKey(keyOf(finding), key));
      // La misma condición con el mismo estado la quita; si no, la registra.
      const op: FindingOp =
        existing && existing.status === status
          ? { op: 'remove', key }
          : { op: 'record', finding: { ...key, status } as Finding };
      void save(op, false);
    },
    [findings, selection, status, save],
  );

  const undo = useCallback(() => {
    const last = undoStack.at(-1);
    if (!last) return;
    setUndoStack((stack) => stack.slice(0, -1));
    void save(last, true);
  }, [undoStack, save]);

  function select(next: ChartSelection) {
    setSelection(next);
    setAnnouncement(
      t('selected', { tooth: next.tooth, surface: o(`surfaces.${surfaceName(next.tooth, next.surface)}`) }),
    );
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      undo();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key.startsWith('Arrow')) {
      event.preventDefault();
      select({ tooth: neighbour(selection.tooth, event.key), surface: selection.surface });
      return;
    }
    const surfaceIndex = Number(event.key) - 1;
    if (surfaceIndex >= 0 && surfaceIndex < SURFACE_KEYS.length) {
      event.preventDefault();
      select({ tooth: selection.tooth, surface: SURFACE_KEYS[surfaceIndex]! });
      return;
    }
    const condition = CONDITION_KEYS[event.key.toLowerCase()];
    if (condition && visit) {
      event.preventDefault();
      apply(condition);
    }
  }

  async function startVisit() {
    setStartingVisit(true);
    setError(null);
    try {
      const created = await apiFetch(`/patients/${patientId}/visits`, visitSchema, { method: 'POST' });
      setLoad((current) =>
        current.kind === 'ready'
          ? { ...current, chart: { ...current.chart, visits: [created, ...current.chart.visits] } }
          : current,
      );
    } catch {
      setError(t('saveError'));
    } finally {
      setStartingVisit(false);
    }
  }

  if (load.kind === 'loading') {
    return <div className={styles.skeleton} aria-busy="true" />;
  }
  if (load.kind === 'error') {
    return (
      <div className={styles.state} role="alert">
        <p>{t('loadError')}</p>
        <Button onClick={() => (setLoad({ kind: 'loading' }), setAttempt((n) => n + 1))}>{t('retry')}</Button>
      </div>
    );
  }

  const { prices } = load;
  const quote = buildQuote(findings, prices.items);
  const onTooth = findings.filter((finding) => finding.tooth === selection.tooth);
  const money = (cents: number) => formatCents(cents, locale);

  return (
    <div className={styles.layout}>
      <div className={styles.main}>
        <div className={styles.visitBar}>
          {visit ? (
            <p className={styles.visit}>{t('visitToday', { dentist: visit.dentistName })}</p>
          ) : (
            <>
              <p className={styles.visit}>{t('noVisit')}</p>
              <Button variant="primary" busy={startingVisit} onClick={() => void startVisit()}>
                {t('startVisit')}
              </Button>
            </>
          )}
        </div>

        <div
          className={styles.editor}
          tabIndex={0}
          role="group"
          aria-label={t('editorLabel', { name: patientName })}
          aria-describedby="chart-shortcuts"
          onKeyDown={onKeyDown}
        >
          <Odontogram
            findings={findings}
            label={t('editorLabel', { name: patientName })}
            interaction={{ selection, onSelect: select }}
          />
        </div>
        <p className={styles.live} role="status">
          {announcement}
        </p>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}

        <fieldset className={styles.statuses} disabled={!visit}>
          <legend className={styles.label}>{t('statusLabel')}</legend>
          {STATUSES.map((value) => (
            <label key={value} className={styles.statusOption}>
              <input
                type="radio"
                name="finding-status"
                value={value}
                checked={status === value}
                onChange={() => setStatus(value)}
              />
              <span>{t(`status.${value}`)}</span>
            </label>
          ))}
        </fieldset>

        <div className={styles.palette} role="group" aria-label={t('conditionsLabel')}>
          {CONDITIONS.map(([letter, condition]) => (
            <button
              key={condition}
              type="button"
              className={styles.conditionButton}
              disabled={!visit}
              onClick={() => apply(condition)}
              aria-keyshortcuts={letter.toUpperCase()}
            >
              <span>{o(`conditions.${condition}`)}</span>
              <kbd className={styles.kbd}>{letter.toUpperCase()}</kbd>
            </button>
          ))}
          <Button
            variant="secondary"
            disabled={undoStack.length === 0}
            onClick={undo}
            aria-keyshortcuts="Control+Z Meta+Z"
          >
            <Icon name="replay" size={18} />
            {t('undo')}
          </Button>
        </div>

        <details className={styles.shortcuts}>
          <summary>{t('shortcutsTitle')}</summary>
          <p id="chart-shortcuts">{t('shortcuts')}</p>
        </details>
      </div>

      <aside className={styles.side}>
        <section aria-labelledby="tooth-title" className={styles.panel}>
          <h3 id="tooth-title" className={styles.panelTitle}>
            {t('toothFindings', { tooth: selection.tooth })}
          </h3>
          {onTooth.length === 0 ? (
            <p className={styles.muted}>{t('toothEmpty')}</p>
          ) : (
            <ul className={styles.list}>
              {onTooth.map((finding) => (
                <li key={keyString(keyOf(finding))}>
                  <span>{`${o(`conditions.${finding.condition}`)}${finding.scope === 'surface' ? `, ${o(`surfaces.${surfaceName(finding.tooth, finding.surface)}`)}` : ''}`}</span>
                  <span
                    className={styles.badge}
                    data-pending={finding.status === 'diagnosis' || finding.status === 'planned'}
                  >
                    {t(`status.${finding.status}`)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="quote-title" className={styles.panel}>
          <h3 id="quote-title" className={styles.panelTitle}>
            {t('quoteTitle')}
          </h3>
          {quote.items.length === 0 ? (
            <p className={styles.muted}>{t('quoteEmpty')}</p>
          ) : (
            <ul className={styles.list}>
              {quote.items.map((item) => (
                <li key={item.key}>
                  <span>
                    {t('quoteItem', {
                      treatment: o(`treatments.${item.treatment}`),
                      where: where(keyOf(item.finding)),
                    })}
                  </span>
                  <span className={styles.money}>
                    {item.priceCents === null ? t('noPrice') : money(item.priceCents)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className={styles.total}>
            <span>{t('quoteTotal')}</span>
            <span className={styles.money}>{money(quote.totalCents)}</span>
          </p>
          {quote.missingPrices.length > 0 ? (
            <p className={styles.warning}>
              {t('quoteMissing', {
                treatments: quote.missingPrices.map((treatment) => o(`treatments.${treatment}`)).join(', '),
              })}
            </p>
          ) : null}
        </section>

        <section aria-labelledby="history-title" className={styles.panel}>
          <h3 id="history-title" className={styles.panelTitle}>
            {t('history')}
          </h3>
          {load.chart.events.length === 0 ? (
            <p className={styles.muted}>{t('historyEmpty')}</p>
          ) : (
            <ol className={styles.history}>
              {load.chart.events.slice(0, 12).map((event) => {
                const key = event.op.op === 'record' ? keyOf(event.op.finding) : event.op.key;
                const values = { who: event.authorName, what: o(`conditions.${key.condition}`), where: where(key) };
                return (
                  <li key={event.id}>
                    <span>{event.op.op === 'record' ? t('historyRecord', values) : t('historyRemove', values)}</span>
                    <time className={styles.time} dateTime={event.at}>
                      {format.dateTime(new Date(event.at), { dateStyle: 'short', timeStyle: 'short' })}
                    </time>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </aside>
    </div>
  );
}
