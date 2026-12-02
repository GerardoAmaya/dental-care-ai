'use client';

import { patientSummarySchema, type PatientSummary } from '@dental/shared';
import { Button, buttonClass, Icon } from '@dental/ui';
import { useFormatter, useTranslations } from 'next-intl';
import { type ReactNode, useEffect, useState, ViewTransition } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { ApiRequestError, apiFetch } from '@/lib/api';
import { ageOn, cachedPatient } from '@/lib/patients-cache';
import { ChartEditor } from './chart/ChartEditor';
import { ShareLinks } from './share/ShareLinks';
import { Timeline } from './timeline/Timeline';
import styles from './app.module.css';

type State = { kind: 'loading' } | { kind: 'missing' } | { kind: 'error' } | { kind: 'ready'; patient: PatientSummary };

// Expediente del paciente (fase 0: datos básicos y odontograma vacío). Si el
// paciente viene de la lista, su nombre se pinta de inmediato desde memoria y
// la transición lo lleva de la fila al encabezado; la API confirma y registra
// la lectura en la auditoría.
export function PatientRecord({ id }: { id: string }) {
  const t = useTranslations('Patient');
  const a = useTranslations('App');
  const router = useRouter();
  const [state, setState] = useState<State>(() => {
    const cached = cachedPatient(id);
    return cached ? { kind: 'ready', patient: cached } : { kind: 'loading' };
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    apiFetch(`/patients/${encodeURIComponent(id)}`, patientSummarySchema)
      .then((patient) => active && setState({ kind: 'ready', patient }))
      .catch((caught: unknown) => {
        if (!active) return;
        if (caught instanceof ApiRequestError && caught.status === 401) router.replace('/login');
        else if (caught instanceof ApiRequestError && caught.status === 404) setState({ kind: 'missing' });
        else setState({ kind: 'error' });
      });
    return () => {
      active = false;
    };
  }, [id, attempt, router]);

  const back = (
    <Link href="/app" className={buttonClass({ variant: 'ghost' }, styles.back)}>
      <Icon name="chevronLeft" size={18} />
      {t('back')}
    </Link>
  );

  if (state.kind === 'loading') {
    return (
      <div className={styles.page} aria-busy="true" aria-label={a('loading')}>
        {back}
        <span className={styles.skeleton} style={{ width: '16rem', height: '2rem' }} />
      </div>
    );
  }

  if (state.kind === 'missing' || state.kind === 'error') {
    return (
      <div className={styles.page}>
        {back}
        <h1 className={styles.recordName}>{t('title')}</h1>
        <div className={styles.state} role="alert">
          <p>{state.kind === 'missing' ? t('notFound') : t('error')}</p>
          {state.kind === 'error' ? (
            <Button
              onClick={() => {
                setState({ kind: 'loading' });
                setAttempt((n) => n + 1);
              }}
            >
              {t('retry')}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  const { patient } = state;
  return <RecordView patient={patient} back={back} />;
}

// Vista del expediente. El título de la pestaña lleva el nombre del paciente,
// así se distinguen varias pestañas y el anunciador de rutas no queda viejo.
function RecordView({ patient, back }: { patient: PatientSummary; back: ReactNode }) {
  const t = useTranslations('Patient');
  const a = useTranslations('App');
  const format = useFormatter();
  useEffect(() => {
    const previous = document.title;
    document.title = `${patient.fullName} · Dental Care AI`;
    return () => {
      document.title = previous;
    };
  }, [patient.fullName]);
  const born = format.dateTime(new Date(`${patient.birthDate}T00:00:00Z`), { dateStyle: 'long', timeZone: 'UTC' });
  return (
    <div className={styles.page}>
      {back}
      <header className={styles.record}>
        <ViewTransition name={`patient-${patient.id}`} share="patient-name" default="none">
          <h1 className={styles.recordName}>{patient.fullName}</h1>
        </ViewTransition>
        <p className={styles.recordMeta}>
          {a('age', { years: ageOn(patient.birthDate) })}, {t('born', { date: born })}
        </p>
      </header>

      <section className={styles.chartArea} aria-labelledby="chart-title">
        <h2 id="chart-title" className={styles.sectionTitle}>
          {t('chartTitle')}
        </h2>
        <ChartEditor
          patientId={patient.id}
          patientName={patient.fullName}
          after={<Timeline patientId={patient.id} />}
        />
      </section>

      <ShareLinks patientId={patient.id} />
    </div>
  );
}
