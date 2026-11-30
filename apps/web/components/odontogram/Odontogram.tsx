import { isPending, type Finding } from '@dental/shared';
import { CELL, COMPACT, labelY, type Layout, points, surfacePolygon, toothOrigin, WIDE } from './geometry';
import styles from './odontogram.module.css';

const SURFACES = ['buccal', 'lingual', 'mesial', 'distal', 'occlusal'] as const;

// Una marca por hallazgo, encima de la pieza vacía. Rojo si está pendiente
// (diagnóstico o plan), azul si está hecho (realizado o existente).
function Mark({ layout, finding, animate }: { layout: Layout; finding: Finding; animate: boolean }) {
  const origin = toothOrigin(layout, finding.tooth);
  const tone = isPending(finding.status) ? styles.pending : styles.done;
  const enter = animate ? styles.enter : '';
  const cx = origin.x + CELL / 2;
  const cy = origin.y + CELL / 2;
  const cross = (inset: number) =>
    `M${origin.x + inset},${origin.y + inset} L${origin.x + CELL - inset},${origin.y + CELL - inset} M${origin.x + CELL - inset},${origin.y + inset} L${origin.x + inset},${origin.y + CELL - inset}`;

  if (finding.scope === 'surface') {
    return (
      <polygon
        className={`${styles.fill} ${tone} ${enter}`}
        points={points(origin, surfacePolygon(finding.tooth, finding.surface))}
      />
    );
  }
  switch (finding.condition) {
    case 'crown':
      return <circle className={`${styles.line} ${tone} ${enter}`} cx={cx} cy={cy} r={CELL / 2 + 2.5} />;
    case 'root_canal':
      return (
        <line
          className={`${styles.line} ${tone} ${enter}`}
          x1={cx}
          y1={origin.y - 4}
          x2={cx}
          y2={origin.y + CELL + 4}
        />
      );
    case 'implant':
      return (
        <rect
          className={`${styles.line} ${tone} ${enter}`}
          x={origin.x - 2.5}
          y={origin.y - 2.5}
          width={CELL + 5}
          height={CELL + 5}
          rx={3}
        />
      );
    case 'extraction':
      return <path className={`${styles.line} ${tone} ${enter}`} d={cross(4)} />;
    case 'missing':
      return <path className={`${styles.missing} ${enter}`} d={cross(6)} />;
  }
}

function Chart({
  layout,
  findings,
  animate,
  label,
  className,
}: {
  layout: Layout;
  findings: readonly Finding[];
  animate: boolean;
  label: string;
  className?: string;
}) {
  return (
    <svg
      className={`${styles.chart} ${className ?? ''}`}
      viewBox={`-6 -2 ${layout.width + 12} ${layout.height + 4}`}
      role="img"
      aria-label={label}
    >
      {layout.midlineX !== null ? (
        <line className={styles.midline} x1={layout.midlineX} y1={0} x2={layout.midlineX} y2={layout.height} />
      ) : null}
      {layout.rows.flatMap((row) =>
        row.teeth.map((tooth) => {
          const origin = toothOrigin(layout, tooth);
          return (
            <g key={tooth}>
              {SURFACES.map((surface) => (
                <polygon
                  key={surface}
                  className={styles.surface}
                  points={points(origin, surfacePolygon(tooth, surface))}
                />
              ))}
              <text className={styles.number} x={origin.x + CELL / 2} y={labelY(layout, tooth)}>
                {tooth}
              </text>
            </g>
          );
        }),
      )}
      {findings.map((finding, index) => (
        <Mark
          key={`${finding.tooth}-${finding.scope === 'surface' ? finding.surface : finding.condition}-${index}`}
          layout={layout}
          finding={finding}
          animate={animate}
        />
      ))}
    </svg>
  );
}

// Odontograma completo en SVG. Solo presenta: quien lo usa decide qué hallazgos
// se ven y si los nuevos entran con animación. Se dibuja en dos disposiciones y
// el CSS muestra una sola según el ancho (la oculta sale del árbol de
// accesibilidad con display: none).
export function Odontogram({
  findings,
  label,
  animate = false,
}: {
  findings: readonly Finding[];
  label: string;
  animate?: boolean;
}) {
  return (
    <>
      <Chart layout={WIDE} findings={findings} animate={animate} label={label} className={styles.wide} />
      <Chart layout={COMPACT} findings={findings} animate={animate} label={label} className={styles.compact} />
    </>
  );
}
