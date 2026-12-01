'use client';

import { dashboardSchema, sessionUserSchema, type Dashboard } from '@dental/shared';
import { buttonClass, Icon } from '@dental/ui';
import * as ToggleGroup from '@radix-ui/react-toggle-group';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { ApiRequestError, apiFetch } from '@/lib/api';
import { formatCents } from '@/lib/format';
import { MonthlyChart } from './MonthlyChart';
import { OpenPlansTable } from './OpenPlansTable';
import styles from './dashboard.module.css';

type State =
  { kind: 'loading' } | { kind: 'forbidden' } | { kind: 'error' } | { kind: 'ready'; data: Dashboard; clinic: string };

// Indicadores del mes: los dos de actividad y los dos de dinero.
const METRICS = ['visits', 'treatmentsDone', 'signedCents', 'collectedCents'] as const;
type Metric = (typeof METRICS)[number];
const isMoney = (metric: Metric) => metric === 'signedCents' || metric === 'collectedCents';

const PERIODS = ['6', '12'] as const;

// Panel de la clínica: el mes contra el anterior, la actividad por mes, los
// planes abiertos y la aceptación. Las tarjetas eligen qué muestra la gráfica.
export function ClinicDashboard() {
  const t = useTranslations('Dashboard');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [metric, setMetric] = useState<Metric>('collectedCents');
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>('6');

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
  const show = (which: Metric, value: number) => (isMoney(which) ? money(value) : format.number(value));
  const current = data.months.at(-1)!;
  const previous = data.months.at(-2)!;
  const monthName = (month: string) =>
    format.dateTime(new Date(`${month}-15T12:00:00Z`), { month: 'long', timeZone: 'UTC' });
  const percent = acceptance.rate === null ? null : Math.round(acceptance.rate * 100);
  const shown = data.months.slice(-Number(period));

  return (
    <div className={styles.page}>
      {back}
      <header className={styles.header}>
        <p className={styles.clinic}>{clinic}</p>
        <h1 className={styles.heading}>{t('title')}</h1>
        <p className={styles.muted}>{t('lead', { month: monthName(current.month) })}</p>
      </header>

      {/* Tarjetas de indicadores: una sola elegida, la que pinta la gráfica. */}
      <ToggleGroup.Root
        type="single"
        value={metric}
        onValueChange={(value) => value && setMetric(value as Metric)}
        className={styles.kpis}
        aria-label={t('metricsLabel')}
      >
        {METRICS.map((which) => (
          <ToggleGroup.Item key={which} value={which} className={styles.kpi}>
            <span className={styles.kpiLabel}>{t(`metrics.${which}`)}</span>
            <span className={styles.kpiValue}>{show(which, current[which])}</span>
            <Delta current={current[which]} previous={previous[which]} against={monthName(previous.month)} />
          </ToggleGroup.Item>
        ))}
      </ToggleGroup.Root>

      <div className={styles.split}>
        <section className={styles.card} aria-labelledby="chart-title">
          <div className={styles.cardHead}>
            <h2 id="chart-title" className={styles.cardTitle}>
              {t('chartTitle')}
            </h2>
            <ToggleGroup.Root
              type="single"
              value={period}
              onValueChange={(value) => value && setPeriod(value as (typeof PERIODS)[number])}
              className={styles.segmented}
              aria-label={t('periodLabel')}
            >
              {PERIODS.map((months) => (
                <ToggleGroup.Item key={months} value={months} className={styles.segment}>
                  {t('period', { months: Number(months) })}
                </ToggleGroup.Item>
              ))}
            </ToggleGroup.Root>
          </div>
          <MonthlyChart
            title={t(`metrics.${metric}`)}
            months={shown.map((month) => month.month)}
            values={shown.map((month) => month[metric])}
            formatValue={(value) => show(metric, value)}
          />
        </section>

        <aside className={styles.film}>
          <section aria-labelledby="acceptance-title" className={styles.filmBlock}>
            <h2 id="acceptance-title" className={styles.filmTitle}>
              {t('acceptanceTitle')}
            </h2>
            {percent === null ? (
              <p className={styles.filmMuted}>{t('acceptanceEmpty')}</p>
            ) : (
              <>
                <p className={styles.filmFigure}>{format.number(acceptance.rate!, { style: 'percent' })}</p>
                <div
                  className={styles.bar}
                  role="img"
                  aria-label={t('acceptanceBar', { percent })}
                  style={{ ['--share' as string]: `${percent}%` }}
                >
                  <span />
                </div>
                <p className={styles.filmMuted}>
                  {t('acceptanceDetail', { accepted: acceptance.accepted, proposed: acceptance.proposed })}
                </p>
              </>
            )}
          </section>
          <section aria-labelledby="money-title" className={styles.filmBlock}>
            <h2 id="money-title" className={styles.filmTitle}>
              {t('moneyTitle')}
            </h2>
            <p className={styles.filmFigure}>{money(data.acceptedNotDoneCents)}</p>
            <p className={styles.filmMuted}>{t('moneyDetail', { paid: money(data.paidNotDoneCents) })}</p>
          </section>
        </aside>
      </div>

      <section className={styles.card} aria-labelledby="plans-title">
        <div className={styles.cardHead}>
          <h2 id="plans-title" className={styles.cardTitle}>
            {t('openPlansTitle')}
          </h2>
          <p className={styles.muted}>{t('openPlansLead', { count: data.openPlans.length })}</p>
        </div>
        <OpenPlansTable rows={data.openPlans} clinic={clinic} />
      </section>
    </div>
  );
}

// Variación contra el mes anterior: signo, porcentaje y contra qué mes. El
// sentido lo dicen el signo y el ícono, no el color.
function Delta({ current, previous, against }: { current: number; previous: number; against: string }) {
  const t = useTranslations('Dashboard');
  const format = useFormatter();
  if (previous === 0) {
    return <span className={styles.delta}>{current === 0 ? t('deltaNone') : t('deltaNew', { month: against })}</span>;
  }
  const change = (current - previous) / previous;
  const direction = change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
  return (
    <span className={styles.delta} data-direction={direction}>
      {direction === 'flat' ? null : <Icon name={direction === 'up' ? 'trendUp' : 'trendDown'} size={16} />}
      {t('delta', {
        change: format.number(change, { style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 0 }),
        month: against,
      })}
    </span>
  );
}
