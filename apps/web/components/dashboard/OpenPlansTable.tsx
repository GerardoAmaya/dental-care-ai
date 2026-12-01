'use client';

import { REMINDER_AFTER_DAYS, type OpenPlan } from '@dental/shared';
import { buttonClass, Icon } from '@dental/ui';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { formatCents } from '@/lib/format';
import styles from './table.module.css';

type Column = 'name' | 'lastVisit' | 'pending' | 'toSign' | 'toPay';
type Sort = { column: Column; direction: 'ascending' | 'descending' };

const VALUE: Record<Column, (row: OpenPlan) => number | string> = {
  name: (row) => row.fullName,
  // Sin consultas cuenta como lo más antiguo.
  lastVisit: (row) => row.daysSince ?? Number.MAX_SAFE_INTEGER,
  pending: (row) => row.pendingCount,
  toSign: (row) => row.toSignCents,
  toPay: (row) => row.toPayCents,
};

// Planes abiertos: quién tiene algo pendiente y cuánto falta por firmar o por
// cobrar. Se ordena por cualquier columna; a quien lleva más de 30 días sin
// venir se le puede recordar por WhatsApp (sin datos clínicos en el mensaje).
export function OpenPlansTable({ rows, clinic }: { rows: OpenPlan[]; clinic: string }) {
  const t = useTranslations('Dashboard');
  const format = useFormatter();
  const locale = useLocale();
  const [sort, setSort] = useState<Sort>({ column: 'toSign', direction: 'descending' });

  const sorted = useMemo(() => {
    const value = VALUE[sort.column];
    const factor = sort.direction === 'ascending' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const left = value(a);
      const right = value(b);
      const order = typeof left === 'string' ? left.localeCompare(String(right), locale) : left - (right as number);
      return order * factor || a.fullName.localeCompare(b.fullName, locale);
    });
  }, [rows, sort, locale]);

  const money = (cents: number) => (cents === 0 ? '' : formatCents(cents, locale));
  const when = (iso: string) => format.dateTime(new Date(`${iso}T12:00:00Z`), { dateStyle: 'medium', timeZone: 'UTC' });

  function header(column: Column, numeric = false) {
    const active = sort.column === column;
    return (
      <th scope="col" aria-sort={active ? sort.direction : undefined} data-numeric={numeric}>
        <button
          type="button"
          className={styles.sort}
          onClick={() =>
            setSort({
              column,
              direction: active && sort.direction === 'descending' ? 'ascending' : 'descending',
            })
          }
        >
          {t(`columns.${column}`)}
          <Icon
            name={active && sort.direction === 'ascending' ? 'chevronUp' : 'chevronDown'}
            size={14}
            className={styles.sortIcon}
            data-active={active}
          />
        </button>
      </th>
    );
  }

  if (rows.length === 0) return <p className={styles.empty}>{t('openPlansEmpty')}</p>;

  return (
    <table className={styles.table}>
      <thead>
        <tr>
          {header('name')}
          {header('lastVisit')}
          {header('pending', true)}
          {header('toSign', true)}
          {header('toPay', true)}
          <th scope="col">
            <span className={styles.srOnly}>{t('columns.actions')}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((row) => {
          const away = row.pendingCount > 0 && row.daysSince !== null && row.daysSince >= REMINDER_AFTER_DAYS;
          const firstName = row.fullName.split(' ')[0] ?? row.fullName;
          return (
            <tr key={row.patientId}>
              <th scope="row" data-label={t('columns.name')}>
                <Link href={`/app/patients/${row.patientId}`} className={styles.patient}>
                  {row.fullName}
                </Link>
              </th>
              <td data-label={t('columns.lastVisit')}>
                {row.lastVisitOn === null ? (
                  <span className={styles.muted}>{t('noVisits')}</span>
                ) : (
                  <span className={styles.visit} data-away={away}>
                    <span>{when(row.lastVisitOn)}</span>
                    <span className={styles.muted}>{t('daysAgo', { days: row.daysSince ?? 0 })}</span>
                  </span>
                )}
              </td>
              <td data-label={t('columns.pending')} data-numeric="true">
                {row.pendingCount === 0 ? '' : row.pendingCount}
              </td>
              <td data-label={t('columns.toSign')} data-numeric="true">
                {money(row.toSignCents)}
              </td>
              <td data-label={t('columns.toPay')} data-numeric="true">
                {money(row.toPayCents)}
              </td>
              <td className={styles.action}>
                {away ? (
                  <a
                    className={buttonClass({ variant: 'secondary' })}
                    href={`https://wa.me/?text=${encodeURIComponent(t('whatsappText', { name: firstName, clinic }))}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t('remind')}
                  </a>
                ) : null}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
