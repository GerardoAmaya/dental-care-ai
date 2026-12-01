'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useId } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';
import type { NameType, ValueType } from 'recharts/types/component/DefaultTooltipContent';
import { useReducedMotion } from '../mouth/webgl';
import styles from './charts.module.css';

// Gráficas del panel con Recharts (docs/adr/0019). Los colores salen de los
// tokens (var(--color-...)), así claro y oscuro funcionan sin repetir nada.
// Una sola serie por gráfica: sin leyenda, el título la nombra.

// Los ids de useId llevan dos puntos, que rompen url(#...) en SVG.
const svgId = (id: string) => id.replace(/[^a-zA-Z0-9-]/g, '');

const monthDate = (month: string) => new Date(`${month}-15T12:00:00Z`);

interface Point {
  month: string;
  value: number;
}

// Área con degradado y curva suave: la actividad por mes del indicador elegido.
export function TrendChart({
  title,
  points,
  formatValue,
  formatAxis,
}: {
  title: string;
  points: Point[];
  formatValue: (value: number) => string;
  formatAxis: (value: number) => string;
}) {
  const t = useTranslations('Dashboard');
  const format = useFormatter();
  const reduced = useReducedMotion();
  const gradient = svgId(useId());
  const short = (month: string) => format.dateTime(monthDate(month), { month: 'short', timeZone: 'UTC' });
  const long = (month: string) =>
    format.dateTime(monthDate(month), { month: 'long', year: 'numeric', timeZone: 'UTC' });

  return (
    <figure className={styles.figure} aria-label={title}>
      <div className={styles.trend} aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={points} margin={{ top: 12, right: 8, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-brand)" stopOpacity={0.32} />
                <stop offset="100%" stopColor="var(--color-brand)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 4" />
            <XAxis
              dataKey="month"
              tickFormatter={short}
              tickLine={false}
              axisLine={false}
              tickMargin={10}
              tick={{ fill: 'var(--color-text-muted)', fontSize: 12 }}
            />
            <YAxis
              tickFormatter={formatAxis}
              tickLine={false}
              axisLine={false}
              width={56}
              tickCount={4}
              allowDecimals={false}
              tick={{ fill: 'var(--color-text-muted)', fontSize: 12 }}
            />
            <Tooltip
              cursor={{ stroke: 'var(--color-border-strong)', strokeDasharray: '4 4' }}
              content={(props: TooltipContentProps<ValueType, NameType>) => (
                <TooltipCard
                  active={props.active}
                  label={props.label ? long(String(props.label)) : ''}
                  value={typeof props.payload?.[0]?.value === 'number' ? props.payload[0].value : undefined}
                  title={title}
                  formatValue={formatValue}
                />
              )}
            />
            <Area
              type="monotone"
              dataKey="value"
              stroke="var(--color-brand)"
              strokeWidth={2.25}
              fill={`url(#${gradient})`}
              isAnimationActive={reduced === false}
              animationDuration={700}
              dot={false}
              activeDot={{ r: 5, fill: 'var(--color-brand)', stroke: 'var(--color-background)', strokeWidth: 2 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {/* Los mismos datos para quien no ve la gráfica. */}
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
            {points.map((point) => (
              <tr key={point.month}>
                <th scope="row">{long(point.month)}</th>
                <td>{formatValue(point.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function TooltipCard({
  active,
  label,
  value,
  title,
  formatValue,
}: {
  active?: boolean;
  label: string;
  value: number | undefined;
  title: string;
  formatValue: (value: number) => string;
}) {
  if (!active || value === undefined) return null;
  return (
    <div className={styles.tooltip}>
      <span className={styles.tooltipLabel}>{label}</span>
      <span className={styles.tooltipRow}>
        <span className={styles.swatch} />
        {title}
        <strong>{formatValue(value)}</strong>
      </span>
    </div>
  );
}

// Línea mínima dentro de cada indicador: la tendencia de los últimos meses.
export function Sparkline({ values }: { values: number[] }) {
  const gradient = svgId(useId());
  const data = values.map((value, index) => ({ index, value }));
  return (
    <div className={styles.spark} aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-brand)" stopOpacity={0.25} />
              <stop offset="100%" stopColor="var(--color-brand)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="value"
            stroke="var(--color-brand)"
            strokeWidth={1.75}
            fill={`url(#${gradient})`}
            isAnimationActive={false}
            dot={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

// Medidor radial de aceptación, sobre la placa oscura.
export function AcceptanceGauge({ rate, label }: { rate: number; label: string }) {
  const format = useFormatter();
  const reduced = useReducedMotion();
  return (
    <div className={styles.gauge} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <RadialBarChart
          data={[{ value: rate * 100 }]}
          innerRadius="78%"
          outerRadius="100%"
          startAngle={90}
          endAngle={-270}
          barSize={12}
        >
          <PolarAngleAxis type="number" domain={[0, 100]} tick={false} axisLine={false} />
          <RadialBar
            dataKey="value"
            cornerRadius={8}
            fill="var(--color-film-accent)"
            background={{ fill: 'var(--color-film-raised)' }}
            isAnimationActive={reduced === false}
            animationDuration={900}
          />
        </RadialBarChart>
      </ResponsiveContainer>
      <span className={styles.gaugeValue} aria-hidden="true">
        {format.number(rate, { style: 'percent' })}
      </span>
    </div>
  );
}
