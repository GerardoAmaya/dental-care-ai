import type { SVGProps } from 'react';

// Íconos propios, trazo de 1.75 sobre 24 px, color del texto (currentColor).
// Siempre decorativos: el texto o el aria-label del control dicen qué hace.
const PATHS = {
  sun: 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66 1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14-1.41-1.41M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  moon: 'M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z',
  chevronRight: 'm9 6 6 6-6 6',
  chevronLeft: 'm15 6-6 6 6 6',
  chevronUp: 'm6 15 6-6 6 6',
  chevronDown: 'm6 9 6 6 6-6',
  trendUp: 'm3.5 16.5 6-6 4 4 7-7M15 7.5h5.5V13',
  trendDown: 'm3.5 7.5 6 6 4-4 7 7M15 16.5h5.5V11',
  search: 'm20 20-4.2-4.2M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z',
  logIn: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l4 4-4 4M14 12H4',
  play: 'M8 5.5v13l10-6.5-10-6.5Z',
  arrowRight: 'M5 12h14M13 6l6 6-6 6',
  logOut: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10',
  replay: 'M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
  stop: 'M7 7h10v10H7Z',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  translate:
    'M3 5.5h9M7.5 3.5v2M5 8.5c1.2 2.6 3.2 4.6 6 5.8M10.5 5.5c-.9 3.8-3.3 7-6.5 8.8M12.5 20.5 16.5 11l4 9.5M13.8 17.5h5.4',
  external: 'M14 4h6v6M20 4l-9 9M18 13.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5.5',
  lock: 'M7.5 10.5V8a4.5 4.5 0 0 1 9 0v2.5M6 10.5h12v9.5H6Z',
  tooth:
    'M7.5 3.5c-2.5 0-4 2-4 4.6 0 2.3 1 3.8 1.6 6.2.6 2.5.8 6.2 2.7 6.2 1.6 0 1.6-4.3 4.2-4.3s2.6 4.3 4.2 4.3c1.9 0 2.1-3.7 2.7-6.2.6-2.4 1.6-3.9 1.6-6.2 0-2.6-1.5-4.6-4-4.6-1.9 0-2.9 1-4.5 1s-2.6-1-4.5-1Z',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 20,
  ...rest
}: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, 'name'>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
