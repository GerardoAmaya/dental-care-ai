'use client';

import { useSyncExternalStore } from 'react';

// ¿Hay WebGL? Se pregunta una vez en el navegador; en el servidor, null.
let webglSupport: boolean | null = null;
function hasWebGL(): boolean {
  if (webglSupport === null) {
    try {
      const canvas = document.createElement('canvas');
      webglSupport = Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
    } catch {
      webglSupport = false;
    }
  }
  return webglSupport;
}
const noSubscribe = () => () => undefined;

export function useWebGL(): boolean | null {
  return useSyncExternalStore(noSubscribe, hasWebGL, () => null);
}

// ¿Pidió el sistema menos movimiento? En el servidor, null.
const motionQuery = '(prefers-reduced-motion: reduce)';
function subscribeMotion(onChange: () => void) {
  const query = window.matchMedia(motionQuery);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
export function useReducedMotion(): boolean | null {
  return useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(motionQuery).matches,
    () => null,
  );
}
