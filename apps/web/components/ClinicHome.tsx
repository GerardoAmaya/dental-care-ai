'use client';

import {
  patientListSchema,
  REMINDER_AFTER_DAYS,
  sessionUserSchema,
  type PatientList,
  type PatientListItem,
  type SessionUser,
} from '@dental/shared';
import { Button, buttonClass, DURATION, EASE_OUT, Field, Icon } from '@dental/ui';
import { MotionConfig, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { useDeferredValue, useEffect, useMemo, useState, ViewTransition } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { ApiRequestError, apiFetch, apiSend } from '@/lib/api';
import { ageOn, cachedHome, forgetPatients, rememberHome } from '@/lib/patients-cache';
import styles from './app.module.css';

type State = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; user: SessionUser; patients: PatientList };

// Búsqueda sin tildes ni mayúsculas: "jose" encuentra a "José".
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

// Días desde una fecha civil (AAAA-MM-DD) hasta hoy; null sin fecha.
function daysSince(date: string | null): number | null {
  if (!date) return null;
  const today = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  return Math.max(0, Math.round((today - Date.parse(`${date}T00:00:00Z`)) / 86_400_000));
}

function initials(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase();
}

// Lo que la dentista quiere mover hoy: cada número del resumen filtra la lista.
const FILTERS = ['to_sign', 'to_pay', 'pending', 'away'] as const;
type Filter = (typeof FILTERS)[number] | 'all';
const MATCHES: Record<(typeof FILTERS)[number], (patient: PatientListItem) => boolean> = {
  to_sign: (patient) => patient.planState === 'to_sign',
  to_pay: (patient) => patient.planState === 'to_pay',
  pending: (patient) => patient.pendingCount > 0,
  away: (patient) => patient.pendingCount > 0 && (daysSince(patient.lastVisitOn) ?? 0) > REMINDER_AFTER_DAYS,
};

// Inicio de la app del dentista: quién entró, de qué clínica y sus pacientes.
// Sin sesión válida, vuelve al login.
export function ClinicHome() {
  const t = useTranslations('App');
  const router = useRouter();
  // Lo último que se vio, si hay (por ejemplo, al cambiar de idioma). En una
  // carga completa la memoria está vacía, así que no difiere del HTML.
  const [state, setState] = useState<State>(() => {
    const cached = cachedHome();
    return cached ? { kind: 'ready', ...cached } : { kind: 'loading' };
  });
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);

  useEffect(() => {
    let active = true;
    Promise.all([apiFetch('/auth/me', sessionUserSchema), apiFetch('/patients', patientListSchema)])
      .then(([user, patients]) => {
        if (!active) return;
        rememberHome(user, patients);
        setState({ kind: 'ready', user, patients });
      })
      .catch((caught: unknown) => {
        if (!active) return;
        if (caught instanceof ApiRequestError && caught.status === 401) {
          forgetPatients();
          router.replace('/login');
        } else setState({ kind: 'error' });
      });
    return () => {
      active = false;
    };
  }, [attempt, router]);

  const [filter, setFilter] = useState<Filter>('all');
  const items = useMemo(() => (state.kind === 'ready' ? state.patients.items : []), [state]);
  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((key) => [key, items.filter(MATCHES[key]).length])) as Record<Filter, number>,
    [items],
  );
  const filtered = useMemo(() => (filter === 'all' ? items : items.filter(MATCHES[filter])), [items, filter]);
  const visible = useMemo(() => {
    const needle = normalize(deferredQuery.trim());
    return needle ? filtered.filter((patient) => normalize(patient.fullName).includes(needle)) : filtered;
  }, [filtered, deferredQuery]);

  async function logout() {
    forgetPatients();
    await apiSend('/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.replace('/login');
  }

  if (state.kind === 'loading') {
    return (
      <div className={styles.page} aria-busy="true" aria-label={t('loading')}>
        <div>
          <span className={styles.skeleton} style={{ width: '12rem' }} />
          <span className={styles.skeleton} style={{ width: '18rem', height: '1.75rem', marginTop: '0.75rem' }} />
        </div>
        <div className={styles.list}>
          {[0, 1, 2, 3].map((key) => (
            <div key={key} className={styles.skeletonRow}>
              <span className={styles.skeleton} style={{ width: `${40 + ((key * 13) % 25)}%` }} />
              <span className={styles.skeleton} style={{ width: '6rem' }} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (state.kind === 'error') {
    return (
      <div className={styles.page}>
        <div className={styles.state} role="alert">
          <p>{t('error')}</p>
          <Button
            onClick={() => {
              setState({ kind: 'loading' });
              setAttempt((n) => n + 1);
            }}
          >
            {t('retry')}
          </Button>
        </div>
      </div>
    );
  }

  const { user, patients } = state;
  return (
    <MotionConfig reducedMotion="user">
      <div className={styles.page}>
        <div className={styles.top}>
          <div>
            <p className={styles.clinic}>{user.clinic.name}</p>
            <h1 className={styles.heading}>{t('greeting', { name: user.name })}</h1>
            <p className={styles.who}>{t(`roles.${user.role}`)}</p>
          </div>
          <div className={styles.topActions}>
            {user.role !== 'assistant' ? (
              <Link href="/app/dashboard" className={buttonClass({ variant: 'secondary' })}>
                {t('dashboardLink')}
              </Link>
            ) : null}
            <Link href="/app/prices" className={buttonClass({ variant: 'secondary' })}>
              {t('pricesLink')}
            </Link>
            <Button variant="ghost" onClick={() => void logout()}>
              <Icon name="logOut" size={18} />
              {t('logout')}
            </Button>
          </div>
        </div>

        <div className={styles.homeGrid}>
          {/* Para mover hoy: cuatro indicadores en fila que filtran la lista. */}
          <section className={styles.today} aria-labelledby="summary-title">
            <div className={styles.todayHead}>
              <h2 id="summary-title" className={styles.sectionTitle}>
                {t('summary.title')}
              </h2>
              <p className={styles.results}>{t('summary.note')}</p>
            </div>
            <ul className={styles.tiles}>
              {FILTERS.map((key) => (
                <li key={key}>
                  <button
                    type="button"
                    className={styles.tile}
                    aria-pressed={filter === key}
                    data-empty={counts[key] === 0}
                    onClick={() => setFilter(filter === key ? 'all' : key)}
                  >
                    <span className={styles.tileCount}>{counts[key]}</span>
                    <span className={styles.tileLabel}>{t(`filters.${key}.label`)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className={styles.listCard} aria-labelledby="patients-title">
            <div className={styles.listBar}>
              <div className={styles.listTop}>
                <h2 id="patients-title" className={styles.sectionTitle}>
                  {filter === 'all'
                    ? t('patients', { count: patients.items.length })
                    : t(`filters.${filter}.title`, { count: filtered.length })}
                </h2>
                {filter !== 'all' ? (
                  <Button variant="ghost" onClick={() => setFilter('all')}>
                    {t('filters.clear')}
                  </Button>
                ) : null}
              </div>
              {patients.items.length > 0 ? (
                <div className={styles.search}>
                  <Field
                    label={t('search')}
                    id="patient-search"
                    type="search"
                    placeholder={t('searchPlaceholder')}
                    autoComplete="off"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </div>
              ) : null}
            </div>

            <p className={styles.results} role="status">
              {deferredQuery.trim() ? t('results', { shown: visible.length, total: patients.items.length }) : ''}
            </p>

            {patients.items.length === 0 ? (
              <p className={styles.state}>{t('empty')}</p>
            ) : visible.length === 0 ? (
              <p className={styles.state}>
                {deferredQuery.trim() ? t('noMatches', { query: deferredQuery.trim() }) : t('filters.none')}
              </p>
            ) : (
              <div className={styles.rows}>
                {/* Encabezados de columna (solo vista ancha; cada fila es un link). */}
                <div className={styles.columns} aria-hidden="true">
                  <span />
                  <span>{t('columns.patient')}</span>
                  <span>{t('columns.lastVisit')}</span>
                  <span>{t('columns.pending')}</span>
                  <span>{t('columns.plan')}</span>
                  <span />
                </div>
                <ul className={styles.list}>
                  {visible.map((patient, index) => {
                    const days = daysSince(patient.lastVisitOn);
                    const visit = days === null ? t('noVisits') : t('lastVisit', { days });
                    return (
                      <motion.li
                        key={patient.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: DURATION.slow, ease: EASE_OUT, delay: Math.min(index, 8) * 0.03 }}
                      >
                        <Link
                          href={`/app/patients/${patient.id}`}
                          className={styles.row}
                          aria-label={t('openPatient', { name: patient.fullName })}
                        >
                          <span className={styles.initials} aria-hidden="true">
                            {initials(patient.fullName)}
                          </span>
                          <span className={styles.who2}>
                            <ViewTransition name={`patient-${patient.id}`} share="patient-name" default="none">
                              <span className={styles.name}>{patient.fullName}</span>
                            </ViewTransition>
                            <span className={styles.meta}>
                              {t('age', { years: ageOn(patient.birthDate) })}
                              <span className={styles.metaVisit}>, {visit}</span>
                            </span>
                          </span>
                          <span className={styles.visit} data-away={days !== null && days > REMINDER_AFTER_DAYS}>
                            {days === null ? t('noVisits') : t('visitAgo', { days })}
                          </span>
                          <span className={styles.signals}>
                            <span className={styles.cell}>
                              {patient.pendingCount > 0 ? (
                                <span className={styles.chip}>{t('pending', { count: patient.pendingCount })}</span>
                              ) : null}
                            </span>
                            <span className={styles.cell}>
                              {patient.planState !== 'none' ? (
                                <span className={styles.chip} data-tone={patient.planState}>
                                  {t(`planState.${patient.planState}`)}
                                </span>
                              ) : null}
                            </span>
                          </span>
                          <Icon name="chevronRight" size={18} className={styles.chevron} />
                        </Link>
                      </motion.li>
                    );
                  })}
                </ul>
              </div>
            )}
          </section>
        </div>
      </div>
    </MotionConfig>
  );
}
