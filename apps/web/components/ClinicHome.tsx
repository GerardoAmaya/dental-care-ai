'use client';

import { patientListSchema, sessionUserSchema, type PatientList, type SessionUser } from '@dental/shared';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { ApiRequestError, apiFetch, apiSend } from '@/lib/api';
import styles from './app.module.css';
import forms from './forms.module.css';

type State = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; user: SessionUser; patients: PatientList };

// Inicio de la app del dentista (fase 0): quién entró, de qué clínica y sus
// pacientes. Sin sesión válida, vuelve al login.
export function ClinicHome() {
  const t = useTranslations('App');
  const format = useFormatter();
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([apiFetch('/auth/me', sessionUserSchema), apiFetch('/patients', patientListSchema)])
      .then(([user, patients]) => active && setState({ kind: 'ready', user, patients }))
      .catch((caught: unknown) => {
        if (!active) return;
        if (caught instanceof ApiRequestError && caught.status === 401) router.replace('/login');
        else setState({ kind: 'error' });
      });
    return () => {
      active = false;
    };
  }, [attempt, router]);

  async function logout() {
    await apiSend('/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.replace('/login');
  }

  if (state.kind === 'loading') {
    return (
      <div aria-busy="true" aria-label={t('loading')}>
        <div className={styles.skeleton} style={{ width: '40%' }} />
        <ul className={styles.list}>
          {[0, 1, 2].map((key) => (
            <li key={key} className={styles.row}>
              <div className={styles.skeleton} style={{ width: '60%' }} />
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (state.kind === 'error') {
    return (
      <div className={styles.state} role="alert">
        <p>{t('error')}</p>
        <button
          type="button"
          className={forms.secondary}
          onClick={() => (setState({ kind: 'loading' }), setAttempt((n) => n + 1))}
        >
          {t('retry')}
        </button>
      </div>
    );
  }

  const { user, patients } = state;
  return (
    <>
      <div className={styles.top}>
        <div>
          <p className={styles.eyebrow}>{user.clinic.name}</p>
          <h1 className={styles.heading}>{t('greeting', { name: user.name })}</h1>
          <p className={styles.who}>{t(`roles.${user.role}`)}</p>
        </div>
        <button type="button" className={forms.secondary} onClick={() => void logout()}>
          {t('logout')}
        </button>
      </div>

      <h2 className={styles.sectionTitle}>{t('patients', { count: patients.items.length })}</h2>
      {patients.items.length === 0 ? (
        <p className={styles.state}>{t('empty')}</p>
      ) : (
        <ul className={styles.list}>
          {patients.items.map((patient) => (
            <li key={patient.id} className={styles.row}>
              <span className={styles.name}>{patient.fullName}</span>
              <span className={styles.meta}>
                {format.dateTime(new Date(`${patient.birthDate}T00:00:00Z`), { dateStyle: 'medium', timeZone: 'UTC' })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
