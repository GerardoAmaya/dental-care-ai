'use client';

import {
  clinicalNoteListSchema,
  clinicalNoteSchema,
  MAX_NOTE_CHARS,
  noteEventSchema,
  readNdjson,
  sessionUserSchema,
  type ClinicalNote,
} from '@dental/shared';
import { Button } from '@dental/ui';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { ApiRequestError, apiFetch, apiStream } from '@/lib/api';
import styles from './dictation.module.css';

// Nota clínica de la consulta de hoy. La IA redacta un borrador desde el
// odontograma (no desde el audio); el doctor lo corrige y lo guarda. Cada
// guardado es una versión nueva: nada se sobrescribe.
export function NotePanel({ patientId, visitId }: { patientId: string; visitId: string }) {
  const t = useTranslations('Notes');
  const format = useFormatter();
  const locale = useLocale();
  const id = useId();
  const [notes, setNotes] = useState<ClinicalNote[] | null>(null);
  const [canWrite, setCanWrite] = useState(false);
  const [body, setBody] = useState('');
  const [fromDraft, setFromDraft] = useState(false);
  const [unsavedDraft, setUnsavedDraft] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'drafting' | 'saving'>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch(`/patients/${patientId}/notes`, clinicalNoteListSchema),
      apiFetch('/auth/me', sessionUserSchema),
    ])
      .then(([list, me]) => {
        if (!active) return;
        setNotes(list.items);
        setCanWrite(me.role !== 'assistant');
        // Si hoy ya hay nota, se parte de ella: guardar crea otra versión.
        const today = list.items.find((note) => note.visitId === visitId);
        if (today) {
          setBody(today.body);
          setFromDraft(today.fromDraft);
        }
      })
      .catch(() => active && setMessage(t('errors.load')));
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [patientId, visitId, t]);

  async function draft() {
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    setMessage(null);
    setPhase('drafting');
    setBody('');
    let text = '';
    try {
      const stream = await apiStream(`/patients/${patientId}/notes/draft?locale=${locale}`, { visitId }, abort.signal);
      for await (const raw of readNdjson(stream)) {
        const event = noteEventSchema.parse(raw);
        if (event.type === 'text') {
          text += event.text;
          setBody(text.slice(0, MAX_NOTE_CHARS));
        } else if (event.type === 'error') {
          setMessage(event.code === 'ai_refused' ? t('errors.refused') : t('errors.draft'));
          break;
        }
      }
      if (text) {
        setFromDraft(true);
        setUnsavedDraft(true);
      }
    } catch (caught) {
      if (abort.signal.aborted) return;
      setMessage(
        caught instanceof ApiRequestError && caught.status === 429
          ? t('errors.rateLimited')
          : caught instanceof ApiRequestError && caught.status === 503
            ? t('errors.unavailable')
            : t('errors.draft'),
      );
    }
    setPhase('idle');
  }

  async function save() {
    const text = body.trim();
    if (!text) return;
    setPhase('saving');
    setMessage(null);
    try {
      const note = await apiFetch(`/patients/${patientId}/notes`, clinicalNoteSchema, {
        method: 'POST',
        body: JSON.stringify({ visitId, body: text, fromDraft }),
      });
      setNotes((current) => [note, ...(current ?? []).filter((item) => item.visitId !== note.visitId)]);
      setUnsavedDraft(false);
      setMessage(t('saved'));
    } catch {
      setMessage(t('errors.save'));
    } finally {
      setPhase('idle');
    }
  }

  const when = (iso: string) => format.dateTime(new Date(`${iso}T12:00:00`), { dateStyle: 'medium' });

  return (
    <section className={styles.note} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className={styles.title}>
        {t('title')}
      </h3>
      {canWrite ? (
        <>
          <p className={styles.lead}>{t('lead')}</p>
          <div className={styles.actions}>
            <Button
              variant="secondary"
              busy={phase === 'drafting'}
              disabled={phase !== 'idle'}
              onClick={() => void draft()}
            >
              {phase === 'drafting' ? t('drafting') : t('draft')}
            </Button>
          </div>
          {unsavedDraft ? <p className={styles.draftFlag}>{t('draftFlag')}</p> : null}
          <label className={styles.label} htmlFor={`${id}-body`}>
            {t('label')}
          </label>
          <textarea
            id={`${id}-body`}
            className={`${styles.text} ${styles.noteText}`}
            value={body}
            maxLength={MAX_NOTE_CHARS}
            readOnly={phase === 'drafting'}
            aria-busy={phase === 'drafting'}
            onChange={(event) => setBody(event.target.value)}
          />
          <div className={styles.actions}>
            <Button
              variant="primary"
              busy={phase === 'saving'}
              disabled={!body.trim() || phase !== 'idle'}
              onClick={() => void save()}
            >
              {t('save')}
            </Button>
          </div>
        </>
      ) : (
        <p className={styles.lead}>{t('readOnly')}</p>
      )}
      <p className={styles.status} role="status">
        {message}
      </p>

      <h4 className={styles.subtitle}>{t('history')}</h4>
      {notes && notes.length === 0 ? <p className={styles.hint}>{t('empty')}</p> : null}
      {notes && notes.length > 0 ? (
        <ul className={styles.notes}>
          {notes.map((note) => (
            <li key={note.id}>
              <p className={styles.noteMeta}>
                {t('meta', { date: when(note.visitedOn), author: note.authorName })}
                {note.fromDraft ? `. ${t('fromDraft')}` : ''}
              </p>
              <p className={styles.noteBody}>{note.body}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
