'use client';

import {
  dictationCapabilitiesSchema,
  dictationEventSchema,
  keyOf,
  keyString,
  MAX_TRANSCRIPT_CHARS,
  readNdjson,
  surfaceName,
  transcriptSchema,
  type DictationCapabilities,
  type FindingOp,
  type Proposal,
} from '@dental/shared';
import { Button, DURATION, EASE_OUT, Icon } from '@dental/ui';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { ApiRequestError, apiFetch, apiStream, apiUpload } from '@/lib/api';
import styles from './dictation.module.css';

type Phase = 'idle' | 'recording' | 'transcribing' | 'interpreting' | 'review' | 'applying';
type Row = Proposal & { key: string; checked: boolean };

// Tope de grabación: Speech-to-Text síncrono acepta hasta 60 s.
const MAX_RECORDING_SECONDS = 55;

// Formato que el navegador sabe grabar y la API sabe transcribir.
function recordingType(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  return (
    ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus'].find((type) => MediaRecorder.isTypeSupported(type)) ?? null
  );
}

function rowOf(proposal: Proposal, checked = true): Row {
  return { ...proposal, key: keyString(keyOf(proposal.finding)), checked };
}

// Dictado con IA (fase 3). El doctor dicta o escribe, la IA propone hallazgos
// que aparecen mientras se generan, y el doctor desmarca lo que no va. Nada
// entra al odontograma hasta que pulsa "Agregar": la IA propone, el doctor
// confirma.
export function DictationPanel({
  patientId,
  onApply,
  onFocusTooth,
}: {
  patientId: string;
  onApply: (ops: FindingOp[]) => Promise<void>;
  onFocusTooth: (tooth: number) => void;
}) {
  const t = useTranslations('Dictation');
  const c = useTranslations('Chart');
  const o = useTranslations('Odontogram');
  const locale = useLocale();
  const id = useId();
  const [caps, setCaps] = useState<DictationCapabilities | null>(null);
  const [transcript, setTranscript] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [rows, setRows] = useState<Row[]>([]);
  const [unrecognized, setUnrecognized] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [canRecord, setCanRecord] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch('/dictation/capabilities', dictationCapabilitiesSchema)
      .then((value) => {
        if (!active) return;
        setCaps(value);
        setCanRecord(value.speech && recordingType() !== null);
      })
      .catch(() => active && setCaps({ interpret: false, speech: false }));
    return () => {
      active = false;
      abortRef.current?.abort();
      recorderRef.current?.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);

  // Cuenta los segundos de grabación y corta en el tope.
  useEffect(() => {
    if (phase !== 'recording') return;
    const timer = setInterval(() => {
      setSeconds((value) => {
        if (value + 1 >= MAX_RECORDING_SECONDS) recorderRef.current?.stop();
        return value + 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [phase]);

  function errorText(caught: unknown): string {
    if (caught instanceof ApiRequestError && caught.status === 429) return t('errors.rateLimited');
    if (caught instanceof ApiRequestError && caught.status === 503) return t('errors.unavailable');
    return t('errors.failed');
  }

  async function record() {
    const type = recordingType();
    if (!type) return;
    setMessage(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setMessage(t('errors.micDenied'));
      return;
    }
    const recorder = new MediaRecorder(stream, { mimeType: type });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => event.data.size > 0 && chunks.push(event.data);
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      recorderRef.current = null;
      void transcribe(new Blob(chunks, { type }));
    };
    recorderRef.current = recorder;
    setSeconds(0);
    setPhase('recording');
    recorder.start();
  }

  async function transcribe(audio: Blob) {
    setPhase('transcribing');
    try {
      const result = await apiUpload(`/dictation/transcribe?locale=${locale}`, transcriptSchema, audio);
      setTranscript((current) =>
        [current.trim(), result.transcript].filter(Boolean).join(' ').slice(0, MAX_TRANSCRIPT_CHARS),
      );
      if (!result.transcript) setMessage(t('errors.silence'));
    } catch {
      setMessage(t('errors.speechFailed'));
    } finally {
      setPhase('idle');
    }
  }

  async function interpret() {
    const text = transcript.trim();
    if (!text) return;
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    setRows([]);
    setUnrecognized([]);
    setMessage(null);
    setPhase('interpreting');
    try {
      const body = await apiStream(`/patients/${patientId}/dictation`, { transcript: text }, abort.signal);
      for await (const raw of readNdjson(body)) {
        const event = dictationEventSchema.parse(raw);
        if (event.type === 'proposal') {
          setRows((current) =>
            current.some((row) => row.key === keyString(keyOf(event.proposal.finding)))
              ? current
              : [...current, rowOf(event.proposal)],
          );
        } else if (event.type === 'done') {
          // La lista final manda; se respeta lo que el doctor ya desmarcó.
          setRows((current) => {
            const unchecked = new Set(current.filter((row) => !row.checked).map((row) => row.key));
            return event.proposals.map((proposal) =>
              rowOf(proposal, !unchecked.has(keyString(keyOf(proposal.finding)))),
            );
          });
          setUnrecognized(event.unrecognized);
          setPhase('review');
          if (event.proposals.length === 0) setMessage(t('none'));
          return;
        } else {
          setMessage(event.code === 'ai_refused' ? t('errors.refused') : t('errors.failed'));
          setPhase('idle');
          return;
        }
      }
      setPhase('idle');
    } catch (caught) {
      if (abort.signal.aborted) return;
      setMessage(errorText(caught));
      setPhase('idle');
    }
  }

  async function apply() {
    const ops: FindingOp[] = rows.filter((row) => row.checked).map((row) => ({ op: 'record', finding: row.finding }));
    if (ops.length === 0) return;
    setPhase('applying');
    await onApply(ops);
    setRows([]);
    setUnrecognized([]);
    setTranscript('');
    setPhase('idle');
  }

  function discard() {
    abortRef.current?.abort();
    setRows([]);
    setUnrecognized([]);
    setMessage(null);
    setPhase('idle');
  }

  function toggle(key: string) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, checked: !row.checked } : row)));
  }

  const describe = (row: Row) => {
    const { finding } = row;
    const where = finding.scope === 'surface' ? o(`surfaces.${surfaceName(finding.tooth, finding.surface)}`) : null;
    return { what: o(`conditions.${finding.condition}`), where };
  };

  if (!caps) return null;
  if (!caps.interpret) {
    return (
      <section className={styles.panel} aria-labelledby={`${id}-title`}>
        <h3 id={`${id}-title`} className={styles.title}>
          {t('title')}
        </h3>
        <p className={styles.lead}>{t('notConfigured')}</p>
      </section>
    );
  }

  const busy = phase === 'interpreting' || phase === 'transcribing' || phase === 'applying';
  const checked = rows.filter((row) => row.checked).length;
  const showReview = rows.length > 0 || phase === 'interpreting' || unrecognized.length > 0;

  return (
    <MotionConfig reducedMotion="user">
      <section className={styles.panel} aria-labelledby={`${id}-title`}>
        <div className={styles.head}>
          <h3 id={`${id}-title`} className={styles.title}>
            {t('title')}
          </h3>
          <p className={styles.lead}>{t('lead')}</p>
        </div>

        <label className={styles.label} htmlFor={`${id}-text`}>
          {t('label')}
        </label>
        <textarea
          id={`${id}-text`}
          className={styles.text}
          rows={3}
          maxLength={MAX_TRANSCRIPT_CHARS}
          value={transcript}
          placeholder={t('placeholder')}
          onChange={(event) => setTranscript(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
              event.preventDefault();
              void interpret();
            }
          }}
          disabled={phase === 'recording' || phase === 'transcribing'}
          aria-describedby={`${id}-hint`}
        />
        <p id={`${id}-hint`} className={styles.hint}>
          {t('hint')}
        </p>

        <div className={styles.actions}>
          {canRecord ? (
            phase === 'recording' ? (
              <Button variant="secondary" onClick={() => recorderRef.current?.stop()}>
                <Icon name="stop" size={18} />
                <span className={styles.recording}>{t('stop', { seconds })}</span>
              </Button>
            ) : (
              <Button variant="secondary" busy={phase === 'transcribing'} disabled={busy} onClick={() => void record()}>
                <Icon name="mic" size={18} />
                {phase === 'transcribing' ? t('transcribing') : t('record')}
              </Button>
            )
          ) : null}
          <Button
            variant="primary"
            busy={phase === 'interpreting'}
            disabled={!transcript.trim() || busy || phase === 'recording'}
            onClick={() => void interpret()}
            aria-keyshortcuts="Control+Enter Meta+Enter"
          >
            {phase === 'interpreting' ? t('interpreting') : t('interpret')}
          </Button>
        </div>

        <p className={styles.status} role="status">
          {message}
        </p>

        {showReview ? (
          <div className={styles.review} aria-busy={phase === 'interpreting'}>
            <h4 className={styles.subtitle}>{t('reviewTitle')}</h4>
            <p className={styles.hint}>{t('reviewLead')}</p>
            <ul className={styles.proposals}>
              <AnimatePresence initial={false}>
                {rows.map((row) => {
                  const { what, where } = describe(row);
                  const status = c(`status.${row.finding.status}`);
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
                        onChange={() => toggle(row.key)}
                        disabled={phase === 'applying'}
                      />
                      <label htmlFor={`${id}-${row.key}`} className={styles.proposalBody}>
                        <span className={styles.proposalLine}>
                          <span className={styles.tooth}>{row.finding.tooth}</span>
                          <span>{where ? t('itemSurface', { what, where }) : what}</span>
                          <span
                            className={styles.badge}
                            data-pending={row.finding.status === 'diagnosis' || row.finding.status === 'planned'}
                          >
                            {row.kind === 'change' && row.previous
                              ? t('changes', {
                                  from: c(`status.${row.previous}`).toLocaleLowerCase(locale),
                                  to: status.toLocaleLowerCase(locale),
                                })
                              : status}
                          </span>
                        </span>
                        <q className={styles.quote}>{row.quote}</q>
                      </label>
                      <button
                        type="button"
                        className={styles.locate}
                        onClick={() => onFocusTooth(row.finding.tooth)}
                        aria-label={t('locate', { tooth: row.finding.tooth })}
                      >
                        <Icon name="tooth" size={18} />
                      </button>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ul>
            {phase === 'interpreting' ? <p className={styles.waiting}>{t('waiting')}</p> : null}

            {unrecognized.length > 0 ? (
              <div className={styles.unrecognized}>
                <p className={styles.unrecognizedTitle}>{t('unrecognizedTitle')}</p>
                <ul>
                  {unrecognized.map((text, index) => (
                    <li key={index}>
                      <q>{text}</q>
                    </li>
                  ))}
                </ul>
                <p className={styles.hint}>{t('unrecognizedLead')}</p>
              </div>
            ) : null}

            {phase !== 'interpreting' ? (
              <div className={styles.actions}>
                <Button
                  variant="primary"
                  busy={phase === 'applying'}
                  disabled={checked === 0}
                  onClick={() => void apply()}
                >
                  {t('apply', { count: checked })}
                </Button>
                <Button variant="ghost" disabled={phase === 'applying'} onClick={discard}>
                  {t('discard')}
                </Button>
              </div>
            ) : (
              <div className={styles.actions}>
                <Button variant="ghost" onClick={discard}>
                  {t('cancel')}
                </Button>
              </div>
            )}
          </div>
        ) : null}
      </section>
    </MotionConfig>
  );
}
