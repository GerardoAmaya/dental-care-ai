'use client';

import { dashboardSchema, REMINDER_AFTER_DAYS, sessionUserSchema, type Dashboard } from '@dental/shared';
import { buttonClass, Icon } from '@dental/ui';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { ApiRequestError, apiFetch } from '@/lib/api';
import { formatCents } from '@/lib/format';
import styles from './dashboard.module.css';

type State =
  { kind: 'loading' } | { kind: 'forbidden' } | { kind: 'error' } | { kind: 'ready'; data: Dashboard; clinic: string };

// Panel de la clínica (fase 5): las tres cosas que la dueña revisa cada semana.
export function ClinicDashboard() {
  const t = useTranslations('Dashboard');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    let active = true;
    Promise.all([apiFetch('/clinic/dashboard', dashboardSchema), apiFetch('/auth/me', sessionUserSchema)])
      .then(([data, me]) => active && setState({ kind: 'ready', data, clinic: me.clinic.name }))
      .catch((caught: unknown) => {
        if (!active) return;
        if (caught instanceof ApiRequestError && caught.status === 401) router.replace('/login');
        else if (caught instanceof ApiRequestError && caught.status === 403) setState({ kind: 'forbidden' });
        else setState({ kind: 'error' });
      });
    return () => {
      active = false;
    };
  }, [router]);

  const back = (
    <Link href="/app" className={buttonClass({ variant: 'ghost' }, styles.back)}>
      <Icon name="chevronLeft" size={18} />
      {t('back')}
    </Link>
  );

  if (state.kind === 'loading')
    return (
      <div className={styles.page} aria-busy="true">
        {back}
      </div>
    );
  if (state.kind !== 'ready') {
    return (
      <div className={styles.page}>
        {back}
        <h1 className={styles.heading}>{t('title')}</h1>
        <p className={styles.muted} role="alert">
          {state.kind === 'forbidden' ? t('forbidden') : t('error')}
        </p>
      </div>
    );
  }

  const { data, clinic } = state;
  const { acceptance } = data;
  const money = (cents: number) => formatCents(cents, locale);
  const when = (iso: string) => format.dateTime(new Date(`${iso}T12:00:00Z`), { dateStyle: 'medium', timeZone: 'UTC' });
  const percent = acceptance.rate === null ? null : Math.round(acceptance.rate * 100);

  return (
    <div className={styles.page}>
      {back}
      <header>
        <p className={styles.clinic}>{clinic}</p>
        <h1 className={styles.heading}>{t('title')}</h1>
      </header>

      <section className={styles.metric} aria-labelledby="acceptance-title">
        <h2 id="acceptance-title" className={styles.metricTitle}>
          {t('acceptanceTitle')}
        </h2>
        {percent === null ? (
          <p className={styles.muted}>{t('acceptanceEmpty')}</p>
        ) : (
          <>
            <p className={styles.figure}>
              {/* Espacio fino antes de %: el normal se ve ancho en mono. */}
              <span className={styles.number}>
                {format.number(acceptance.rate!, { style: 'percent' }).replace(/\s/u, ' ')}
              </span>
              <span>{t('acceptanceDetail', { accepted: acceptance.accepted, proposed: acceptance.proposed })}</span>
            </p>
            <div
              className={styles.bar}
              role="img"
              aria-label={t('acceptanceBar', { percent })}
              style={{ ['--share' as string]: `${percent}%` }}
            >
              <span />
            </div>
          </>
        )}
      </section>

      <section className={styles.metric} aria-labelledby="money-title">
        <h2 id="money-title" className={styles.metricTitle}>
          {t('moneyTitle')}
        </h2>
        <p className={styles.figure}>
          <span className={styles.number}>{money(data.acceptedNotDoneCents)}</span>
          <span>{t('moneyDetail', { paid: money(data.paidNotDoneCents) })}</span>
        </p>
      </section>

      <section className={styles.metric} aria-labelledby="reminders-title">
        <h2 id="reminders-title" className={styles.metricTitle}>
          {t('remindersTitle', { days: REMINDER_AFTER_DAYS })}
        </h2>
        {data.reminders.length === 0 ? (
          <p className={styles.muted}>{t('remindersEmpty')}</p>
        ) : (
          <ul className={styles.reminders}>
            {data.reminders.map((reminder) => {
              const firstName = reminder.fullName.split(' ')[0] ?? reminder.fullName;
              const text = t('whatsappText', { name: firstName, clinic });
              return (
                <li key={reminder.patientId}>
                  <div>
                    <Link href={`/app/patients/${reminder.patientId}`} className={styles.patient}>
                      {reminder.fullName}
                    </Link>
                    <p className={styles.muted}>
                      {t('reminderDetail', {
                        date: when(reminder.lastVisitOn),
                        days: reminder.daysSince,
                        count: reminder.pendingCount,
                      })}
                    </p>
                  </div>
                  <a
                    className={buttonClass({ variant: 'secondary' })}
                    href={`https://wa.me/?text=${encodeURIComponent(text)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t('remind')}
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
