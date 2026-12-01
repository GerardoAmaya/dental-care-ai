'use client';

import { useEffect } from 'react';

// Despierta la API y la base al abrir la portada o el login (ADR 0020). En
// Cloud Run la API se apaga sin visitas; así enciende mientras el visitante
// lee y no cuando toca "Probar la demo". Si falla no pasa nada: es solo un
// adelanto.
export function WakeApi() {
  useEffect(() => {
    fetch('/api/v1/wake', { cache: 'no-store' }).catch(() => {});
  }, []);
  return null;
}
