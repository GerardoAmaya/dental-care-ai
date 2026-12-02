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
  type FindingSource,
  type FindingOp,
  type FindingStatus,
  type PriceList,
  type Surface,
} from '@dental/shared';
import { Button, Icon } from '@dental/ui';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { ApiRequestError, apiFetch } from '@/lib/api';
import { formatCents } from '@/lib/format';
import { Odontogram, WIDE, type ChartSelection } from '@dental/odontogram';
import { AiTools } from '../dictation/AiTools';
import { DictationPanel } from '../dictation/DictationPanel';
import { NotePanel } from '../dictation/NotePanel';
import { RadiographPanel } from '../dictation/RadiographPanel';
import { MouthViewer } from '../mouth/MouthViewer';
import { PlanStages } from '../plan/PlanStages';
import { Presentation } from '../mouth/Presentation';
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
// Cambios recientes en la columna lateral; la historia completa está en la
// línea de tiempo, debajo del editor.
const HISTORY_SHOWN = 5;

// `after` va al final de la columna principal (la línea de tiempo): así sube
// junto a las etapas y el historial en vez de esperar a que termine la columna
// lateral, que en un plan largo deja un hueco.
export function ChartEditor({
  patientId,
  patientName,
  after,
}: {
  patientId: string;
  patientName: string;
  after?: ReactNode;
}) {
  const t = useTranslations('Chart');
  const o = useTranslations('Odontogram');
  const m = useTranslations('Mouth');
  const pr = useTranslations('Presentation');
  const ai = useTranslations('AiTools');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [selection, setSelection] = useState<ChartSelection>({ tooth: 16, surface: 'occlusal' });
  const [status, setStatus] = useState<FindingStatus>('diagnosis');
  const [announcement, setAnnouncement] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [startingVisit, setStartingVisit] = useState(false);
  const [presenting, setPresenting] = useState(false);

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

  // Cola de guardado: las operaciones llegan al servidor en el orden en que la
  // dentista las hizo, y solo la última respuesta actualiza la pantalla. Sin
  // esto, registrar y deshacer rápido mandaba dos peticiones a la vez y la
  // respuesta vieja podía pisar a la nueva (o el servidor aplicarlas al revés).
  const findingsRef = useRef<Finding[]>([]);
  const undoRef = useRef<FindingOp[]>([]);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const seqRef = useRef(0);
  const [undoCount, setUndoCount] = useState(0);

  useEffect(() => {
    if (load.kind === 'ready' && seqRef.current === 0) findingsRef.current = load.chart.findings;
  }, [load]);

  // Mensaje para el lector de pantalla de una operación.
  const describe = useCallback(
    (op: FindingOp) => {
      const key = op.op === 'record' ? keyOf(op.finding) : op.key;
      const what = o(`conditions.${key.condition}`);
      return op.op === 'record'
        ? t('recorded', {
            what,
            where: where(key),
            status: t(`status.${op.finding.status}`).toLocaleLowerCase(locale),
          })
        : t('removed', { what, where: where(key) });
    },
    [o, t, where, locale],
  );

  // Aplica un lote: se ve al instante, se guarda en la cola y cada operación
  // se puede deshacer por separado. Devuelve cuándo terminó de guardarse.
  const save = useCallback(
    (ops: FindingOp[], options: { undoing: boolean; source: FindingSource; message: string }): Promise<void> => {
      if (!visit || ops.length === 0) return Promise.resolve();
      let next = findingsRef.current;
      const inverses: FindingOp[] = [];
      for (const op of ops) {
        inverses.push(inverseOf(op, next));
        next = foldFindings([...next.map((finding) => ({ op: 'record' as const, finding })), op]);
      }
      findingsRef.current = next;
      setLoad((current) =>
        current.kind === 'ready' ? { ...current, chart: { ...current.chart, findings: next } } : current,
      );
      setError(null);
      if (!options.undoing) {
        undoRef.current.push(...inverses);
        setUndoCount(undoRef.current.length);
      }
      const mine = ++seqRef.current;

      queueRef.current = queueRef.current.then(async () => {
        try {
          const saved = await apiFetch(`/patients/${patientId}/findings`, chartSchema, {
            method: 'POST',
            body: JSON.stringify({ visitId: visit.id, batchId: crypto.randomUUID(), ops, source: options.source }),
          });
          if (mine === seqRef.current) {
            findingsRef.current = saved.findings;
            setLoad((current) => (current.kind === 'ready' ? { ...current, chart: saved } : current));
          }
          setAnnouncement(options.message);
        } catch {
          // Algo no se guardó: se vuelve al estado real del servidor y se avisa.
          setError(t('saveError'));
          undoRef.current = [];
          setUndoCount(0);
          try {
            const fresh = await apiFetch(`/patients/${patientId}/chart`, chartSchema);
            findingsRef.current = fresh.findings;
            setLoad((current) => (current.kind === 'ready' ? { ...current, chart: fresh } : current));
          } catch {
            // Sin conexión: queda el aviso; al reintentar se recarga todo.
          }
        }
      });
      return queueRef.current;
    },
    [visit, patientId, t],
  );

  const apply = useCallback(
    (condition: Condition) => {
      const key: FindingKey = SURFACE_CONDITIONS.has(condition)
        ? ({ scope: 'surface', tooth: selection.tooth, surface: selection.surface, condition } as FindingKey)
        : ({ scope: 'tooth', tooth: selection.tooth, condition } as FindingKey);
      const existing = findingsRef.current.find((finding) => sameKey(keyOf(finding), key));
      // La misma condición con el mismo estado la quita; si no, la registra.
      const op: FindingOp =
        existing && existing.status === status
          ? { op: 'remove', key }
          : { op: 'record', finding: { ...key, status } as Finding };
      void save([op], { undoing: false, source: 'manual', message: describe(op) });
    },
    [selection, status, save, describe],
  );

  const undo = useCallback(() => {
    const last = undoRef.current.pop();
    setUndoCount(undoRef.current.length);
    if (last) void save([last], { undoing: true, source: 'manual', message: t('undone') });
  }, [save, t]);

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
  // Historial de la pieza seleccionada: qué se hizo, cuándo y quién.
  const toothHistory = load.chart.events
    .filter((event) => (event.op.op === 'record' ? event.op.finding.tooth : event.op.key.tooth) === selection.tooth)
    .slice(0, 8);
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
          <Button variant="secondary" disabled={undoCount === 0} onClick={undo} aria-keyshortcuts="Control+Z Meta+Z">
            <Icon name="replay" size={18} />
            {t('undo')}
          </Button>
        </div>

        <details className={styles.shortcuts}>
          <summary>{t('shortcutsTitle')}</summary>
          <p id="chart-shortcuts">{t('shortcuts')}</p>
        </details>

        {visit ? (
          <AiTools
            tabs={[
              {
                key: 'dictation',
                label: ai('dictation'),
                panel: (
                  <DictationPanel
                    patientId={patientId}
                    onApply={(ops) =>
                      save(ops, {
                        undoing: false,
                        source: 'dictation',
                        message: t('dictationApplied', { count: ops.length }),
                      })
                    }
                    onFocusTooth={(tooth) => setSelection((current) => ({ ...current, tooth }))}
                  />
                ),
              },
              {
                key: 'radiograph',
                label: ai('radiograph'),
                panel: (
                  <RadiographPanel
                    patientId={patientId}
                    onApply={(ops) =>
                      save(ops, {
                        undoing: false,
                        source: 'radiograph',
                        message: t('radiographApplied', { count: ops.length }),
                      })
                    }
                    onFocusTooth={(tooth) => setSelection((current) => ({ ...current, tooth }))}
                  />
                ),
              },
            ]}
          />
        ) : null}

        {/* La presentación se abre encima, a pantalla completa; mientras tanto
            no se monta un segundo visor 3D. El botón queda para que el foco
            vuelva a él al cerrar. */}
        {presenting ? null : (
          <MouthViewer
            findings={findings}
            title={m('staffTitle')}
            chartLabel={t('editorLabel', { name: patientName })}
            callouts
            selectedTooth={selection.tooth}
            onSelectTooth={(tooth) => setSelection((current) => ({ ...current, tooth }))}
          />
        )}
        <div>
          <Button variant="secondary" disabled={quote.items.length === 0} onClick={() => setPresenting(true)}>
            <Icon name="play" size={18} />
            {pr('startStaff')}
          </Button>
        </div>
        {presenting ? (
          <Presentation items={quote.items} findings={findings} onClose={() => setPresenting(false)} />
        ) : null}

        {visit ? <NotePanel patientId={patientId} visitId={visit.id} /> : null}
        {after ? <div className={styles.after}>{after}</div> : null}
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
          {toothHistory.length > 0 ? (
            <>
              <h4 className={styles.panelSubtitle}>{t('toothHistory')}</h4>
              <ol className={styles.history}>
                {toothHistory.map((event) => {
                  const key = event.op.op === 'record' ? keyOf(event.op.finding) : event.op.key;
                  const values = { who: event.authorName, what: o(`conditions.${key.condition}`), where: where(key) };
                  return (
                    <li key={event.id}>
                      <span>
                        {event.op.op === 'record'
                          ? `${t('historyRecord', values)}, ${t(`status.${event.op.finding.status}`).toLocaleLowerCase(locale)}`
                          : t('historyRemove', values)}
                      </span>
                      <time className={styles.time} dateTime={event.at}>
                        {format.dateTime(new Date(event.at), { dateStyle: 'medium' })}
                      </time>
                    </li>
                  );
                })}
              </ol>
            </>
          ) : null}
        </section>

        <section aria-labelledby="quote-title" className={`${styles.panel} ${styles.quote}`}>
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

        <div className={styles.panel}>
          <PlanStages
            patientId={patientId}
            version={findings.map((finding) => `${keyString(keyOf(finding))}=${finding.status}`).join('|')}
          />
        </div>

        <section aria-labelledby="history-title" className={styles.panel}>
          <h3 id="history-title" className={styles.panelTitle}>
            {t('history')}
          </h3>
          {load.chart.events.length === 0 ? (
            <p className={styles.muted}>{t('historyEmpty')}</p>
          ) : (
            <ol className={styles.history}>
              {load.chart.events.slice(0, HISTORY_SHOWN).map((event) => {
                const key = event.op.op === 'record' ? keyOf(event.op.finding) : event.op.key;
                const values = { who: event.authorName, what: o(`conditions.${key.condition}`), where: where(key) };
                return (
                  <li key={event.id}>
                    <span>
                      {event.op.op === 'record' ? t('historyRecord', values) : t('historyRemove', values)}
                      {event.source === 'dictation' ? ` ${t('historyDictation')}` : ''}
                      {event.source === 'radiograph' ? ` ${t('historyRadiograph')}` : ''}
                    </span>
                    <time className={styles.time} dateTime={event.at}>
                      {format.dateTime(new Date(event.at), { dateStyle: 'short', timeStyle: 'short' })}
                    </time>
                  </li>
                );
              })}
            </ol>
          )}
          {load.chart.events.length > HISTORY_SHOWN ? (
            <p className={styles.muted}>{t('historyMore', { count: load.chart.events.length - HISTORY_SHOWN })}</p>
          ) : null}
        </section>
      </aside>
    </div>
  );
}
