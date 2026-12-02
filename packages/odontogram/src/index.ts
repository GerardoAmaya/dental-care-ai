// Sin extensión: el paquete se publica sin compilar y lo resuelve el bundler de Next.
export { Odontogram, type ChartSelection } from './Odontogram';
export { COMPACT, WIDE, type Layout } from './geometry';
// Proyección de hallazgos por vista: datos puros, sin three.js.
export { findingsForView, type MouthView } from './three/arch';
