'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useId } from 'react';
import styles from './chart.module.css';

// Barras por mes de una sola serie (un solo color, sin leyenda: el título la
// nombra). HTML en vez de SVG: las barras se acomodan al ancho sin escalar el
// texto. Cada barra se enfoca y muestra su valor; la tabla da los mismos datos
// a quien no ve la gráfica.
export function MonthlyChart({
  title,
  months,
  values,
  formatValue,
}: {
  title: string;
  months: string[];
  values: number[];
  formatValue: (value: number) => string;
}) {
  const t = useTranslations('Dashboard');
  const format = useFormatter();
  const id = useId();
  const top = niceMax(Math.max(...values, 0));
  const ticks = [top, top / 2, 0];
  const label = (month: string, style: 'short' | 'long') =>
    format.dateTime(new Date(`${month}-15T12:00:00Z`), {
      month: style,
      ...(style === 'long' ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    });

  return (
    <figure className={styles.figure} aria-labelledby={`${id}-title`}>
      <figcaption id={`${id}-title`} className={styles.title}>
        {title}
      </figcaption>
      <div className={styles.plot}>
        {/* Rejilla tenue con tres marcas: cero, mitad y tope. */}
        <ol className={styles.ticks} aria-hidden="true">
          {ticks.map((tick) => (
            <li key={tick}>
              <span>{formatValue(tick)}</span>
            </li>
          ))}
        </ol>
        <ol className={styles.bars} aria-label={title}>
          {months.map((month, index) => {
            const value = values[index] ?? 0;
            const text = t('barValue', { month: label(month, 'long'), value: formatValue(value) });
            return (
              <li
                key={month}
                className={styles.column}
                tabIndex={0}
                aria-label={text}
                data-current={index === months.length - 1}
              >
                <span
                  className={styles.bar}
                  style={{ ['--height' as string]: `${top === 0 ? 0 : (value / top) * 100}%` }}
                />
                <span className={styles.tooltip} aria-hidden="true">
                  {text}
                </span>
                <span className={styles.month} aria-hidden="true">
                  {label(month, 'short')}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      <details className={styles.table}>
        <summary>{t('asTable')}</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">{t('month')}</th>
              <th scope="col">{title}</th>
            </tr>
          </thead>
          <tbody>
            {months.map((month, index) => (
              <tr key={month}>
                <th scope="row">{label(month, 'long')}</th>
                <td>{formatValue(values[index] ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

// Tope "redondo" del eje: 1, 2 o 5 por la potencia de diez que alcance.
function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 5, 10].find((factor) => factor * power >= value)!;
  return step * power;
}
