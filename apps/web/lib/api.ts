'use client';

import { apiErrorSchema, type ApiError } from '@dental/shared';
import type { z } from 'zod';

// Cliente de la API para el navegador. Habla con /api/v1 (mismo origen) y
// las cookies de sesión viajan solas. Si el access token venció (401), pide
// uno nuevo una sola vez y repite la petición. El refresco es único aunque
// varias peticiones fallen a la vez: dos refrescos con el mismo token
// contarían como reuso y cerrarían la sesión (docs/adr/0005).

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiError['code'],
  ) {
    super(code);
  }
}

// Rutas que emiten o cierran la sesión: un 401 ahí no se arregla refrescando.
const NO_REFRESH = new Set(['/auth/login', '/auth/demo', '/auth/refresh', '/auth/logout']);

let refreshing: Promise<boolean> | null = null;

function refreshSession(): Promise<boolean> {
  refreshing ??= fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'same-origin' })
    .then((response) => response.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function toError(response: Response): Promise<ApiRequestError> {
  const body: unknown = await response.json().catch(() => null);
  const parsed = apiErrorSchema.safeParse(body);
  return new ApiRequestError(response.status, parsed.success ? parsed.data.code : 'internal_error');
}

export async function apiFetch<T extends z.ZodType>(
  path: string,
  schema: T,
  init: RequestInit = {},
): Promise<z.infer<T>> {
  const request = () =>
    fetch(`/api/v1${path}`, {
      ...init,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    });

  let response = await request();
  // Las rutas públicas del paciente no usan la sesión de clínica.
  if (response.status === 401 && !NO_REFRESH.has(path) && !path.startsWith('/public/')) {
    if (await refreshSession()) response = await request();
  }
  if (!response.ok) throw await toError(response);
  return schema.parse(await response.json());
}

// Peticiones sin cuerpo de respuesta (logout).
export async function apiSend(path: string, init: RequestInit = {}): Promise<void> {
  const response = await fetch(`/api/v1${path}`, { ...init, credentials: 'same-origin' });
  if (!response.ok) throw await toError(response);
}

// Respuesta en líneas JSON (dictado y nota): la misma sesión y el mismo
// refresco que apiFetch, pero devuelve el cuerpo para leerlo mientras llega.
export async function apiStream(path: string, body: unknown, signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
  const request = () =>
    fetch(`/api/v1${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/x-ndjson', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  let response = await request();
  if (response.status === 401 && (await refreshSession())) response = await request();
  if (!response.ok || !response.body) throw await toError(response);
  return response.body;
}

// Audio crudo (dictado por voz).
export async function apiUpload<T extends z.ZodType>(path: string, schema: T, blob: Blob): Promise<z.infer<T>> {
  const request = () =>
    fetch(`/api/v1${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': blob.type.split(';')[0]! },
      body: blob,
    });
  let response = await request();
  if (response.status === 401 && (await refreshSession())) response = await request();
  if (!response.ok) throw await toError(response);
  return schema.parse(await response.json());
}
