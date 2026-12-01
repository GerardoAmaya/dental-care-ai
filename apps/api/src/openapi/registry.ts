import {
  analyzeRadiographSchema,
  apiErrorSchema,
  checkoutRequestSchema,
  checkoutSchema,
  chartSchema,
  clinicalNoteListSchema,
  clinicalNoteSchema,
  createdShareLinkSchema,
  createPatientSchema,
  createStageSchema,
  dashboardSchema,
  dictationCapabilitiesSchema,
  dictationEventSchema,
  healthResponseSchema,
  interpretRequestSchema,
  loginRequestSchema,
  noteDraftRequestSchema,
  noteEventSchema,
  patientListSchema,
  patientPlanSchema,
  patientSummarySchema,
  patientViewSchema,
  priceListSchema,
  quoteSchema,
  radiographResultSchema,
  radiographSampleSchema,
  recordFindingsSchema,
  saveNoteSchema,
  sessionUserSchema,
  shareLinkListSchema,
  signConsentSchema,
  timelineSchema,
  transcriptSchema,
  treatmentPlanSchema,
  updatePricesSchema,
  verifyShareLinkSchema,
  visitSchema,
} from '@dental/shared';
import { z } from 'zod';

// Inventario de la API (OWASP API9): cada ruta con su método, su acceso y los
// esquemas Zod que ya valida. La prueba de inventario falla si una ruta de la
// app no está aquí o si aquí hay una que no existe.

export type Access =
  | 'public' // sin sesión
  | 'session' // sesión de la clínica, cualquier rol
  | 'patient' // cookie del link del paciente (dc_patient)
  | 'stripe'; // firma del webhook

export interface Route {
  method: 'get' | 'post' | 'put';
  // Ruta como la escribe Express, sin /v1 (salvo /health, que no lo lleva).
  path: string;
  summary: string;
  tag: string;
  access: Access;
  roles?: ('owner' | 'dentist' | 'assistant')[];
  body?: z.ZodType;
  // Cuerpo que no es JSON.
  bodyType?: 'audio' | 'stripe-event';
  query?: Record<string, string>;
  response?: z.ZodType;
  // Respuestas que no son un JSON único.
  responseType?: 'ndjson' | 'pdf' | 'empty';
  ndjsonEvent?: z.ZodType;
  status?: number;
}

const ok = { received: z.literal(true) };

export const ROUTES: Route[] = [
  {
    method: 'get',
    path: '/health',
    summary: 'Estado de la API y de la base',
    tag: 'health',
    access: 'public',
    response: healthResponseSchema,
  },
  {
    method: 'get',
    path: '/wake',
    summary: 'Despierta la API y la base antes de entrar (sin respuesta)',
    tag: 'health',
    access: 'public',
    responseType: 'empty',
    status: 204,
  },

  {
    method: 'post',
    path: '/auth/login',
    summary: 'Entrar con correo y contraseña',
    tag: 'auth',
    access: 'public',
    body: loginRequestSchema,
    response: sessionUserSchema,
  },
  {
    method: 'post',
    path: '/auth/demo',
    summary: 'Entrar con la cuenta demo',
    tag: 'auth',
    access: 'public',
    response: sessionUserSchema,
  },
  {
    method: 'post',
    path: '/auth/refresh',
    summary: 'Rotar el refresh token (cookie)',
    tag: 'auth',
    access: 'public',
    responseType: 'empty',
    status: 204,
  },
  {
    method: 'post',
    path: '/auth/logout',
    summary: 'Salir y revocar la familia de tokens',
    tag: 'auth',
    access: 'public',
    responseType: 'empty',
    status: 204,
  },
  {
    method: 'get',
    path: '/auth/me',
    summary: 'Usuario de la sesión',
    tag: 'auth',
    access: 'session',
    response: sessionUserSchema,
  },

  {
    method: 'get',
    path: '/patients',
    summary: 'Pacientes de la clínica',
    tag: 'patients',
    access: 'session',
    response: patientListSchema,
  },
  {
    method: 'post',
    path: '/patients',
    summary: 'Registrar un paciente',
    tag: 'patients',
    access: 'session',
    body: createPatientSchema,
    response: patientSummarySchema,
    status: 201,
  },
  {
    method: 'get',
    path: '/patients/:id',
    summary: 'Un paciente',
    tag: 'patients',
    access: 'session',
    response: patientSummarySchema,
  },

  {
    method: 'get',
    path: '/patients/:id/chart',
    summary: 'Odontograma, historial y consultas',
    tag: 'clinical',
    access: 'session',
    response: chartSchema,
  },
  {
    method: 'post',
    path: '/patients/:id/visits',
    summary: 'Empezar la consulta de hoy',
    tag: 'clinical',
    access: 'session',
    response: visitSchema,
    status: 201,
  },
  {
    method: 'post',
    path: '/patients/:id/findings',
    summary: 'Registrar un lote de hallazgos (idempotente)',
    tag: 'clinical',
    access: 'session',
    body: recordFindingsSchema,
    response: chartSchema,
    status: 201,
  },
  {
    method: 'get',
    path: '/patients/:id/quote',
    summary: 'Presupuesto de lo pendiente',
    tag: 'clinical',
    access: 'session',
    response: quoteSchema,
  },
  {
    method: 'get',
    path: '/prices',
    summary: 'Lista de precios',
    tag: 'clinical',
    access: 'session',
    response: priceListSchema,
  },
  {
    method: 'put',
    path: '/prices',
    summary: 'Cambiar precios',
    tag: 'clinical',
    access: 'session',
    roles: ['owner'],
    body: updatePricesSchema,
    response: priceListSchema,
  },

  {
    method: 'get',
    path: '/dictation/capabilities',
    summary: 'Qué ofrece el dictado en este entorno',
    tag: 'dictation',
    access: 'session',
    response: dictationCapabilitiesSchema,
  },
  {
    method: 'post',
    path: '/dictation/transcribe',
    summary: 'Voz a texto (WebM u Ogg con Opus, hasta 1 MB)',
    tag: 'dictation',
    access: 'session',
    bodyType: 'audio',
    query: { locale: 'es | en' },
    response: transcriptSchema,
  },
  {
    method: 'post',
    path: '/patients/:id/dictation',
    summary: 'Proponer hallazgos desde un dictado (NDJSON en vivo; no guarda nada)',
    tag: 'dictation',
    access: 'session',
    body: interpretRequestSchema,
    responseType: 'ndjson',
    ndjsonEvent: dictationEventSchema,
  },
  {
    method: 'post',
    path: '/patients/:id/notes/draft',
    summary: 'Borrador de la nota clínica (NDJSON en vivo; no guarda nada)',
    tag: 'dictation',
    access: 'session',
    roles: ['owner', 'dentist'],
    body: noteDraftRequestSchema,
    query: { locale: 'es | en' },
    responseType: 'ndjson',
    ndjsonEvent: noteEventSchema,
  },
  {
    method: 'post',
    path: '/patients/:id/notes',
    summary: 'Guardar una versión de la nota clínica',
    tag: 'dictation',
    access: 'session',
    roles: ['owner', 'dentist'],
    body: saveNoteSchema,
    response: clinicalNoteSchema,
    status: 201,
  },
  {
    method: 'get',
    path: '/patients/:id/notes',
    summary: 'Nota vigente de cada consulta',
    tag: 'dictation',
    access: 'session',
    response: clinicalNoteListSchema,
  },

  {
    method: 'post',
    path: '/patients/:id/share-links',
    summary: 'Crear el link del paciente (el token se muestra una vez)',
    tag: 'share',
    access: 'session',
    roles: ['owner', 'dentist'],
    response: createdShareLinkSchema,
    status: 201,
  },
  {
    method: 'get',
    path: '/patients/:id/share-links',
    summary: 'Links del paciente',
    tag: 'share',
    access: 'session',
    response: shareLinkListSchema,
  },
  {
    method: 'post',
    path: '/share-links/:id/revoke',
    summary: 'Revocar un link',
    tag: 'share',
    access: 'session',
    roles: ['owner', 'dentist'],
    responseType: 'empty',
    status: 204,
  },
  {
    method: 'post',
    path: '/public/links/verify',
    summary: 'Abrir el link con la fecha de nacimiento (crea la sesión del paciente)',
    tag: 'patient',
    access: 'public',
    body: verifyShareLinkSchema,
    response: patientViewSchema,
  },
  {
    method: 'get',
    path: '/public/view',
    summary: 'Lo que ve el paciente',
    tag: 'patient',
    access: 'patient',
    response: patientViewSchema,
  },

  {
    method: 'get',
    path: '/patients/:id/plan',
    summary: 'Etapas del plan y lo pendiente sin etapa',
    tag: 'plan',
    access: 'session',
    response: treatmentPlanSchema,
  },
  {
    method: 'post',
    path: '/patients/:id/plan/stages',
    summary: 'Armar una etapa con el precio de hoy',
    tag: 'plan',
    access: 'session',
    roles: ['owner', 'dentist'],
    body: createStageSchema,
    response: treatmentPlanSchema,
    status: 201,
  },
  {
    method: 'post',
    path: '/plan-stages/:id/withdraw',
    summary: 'Retirar una etapa sin firmar',
    tag: 'plan',
    access: 'session',
    roles: ['owner', 'dentist'],
    response: treatmentPlanSchema,
  },
  {
    method: 'get',
    path: '/plan-stages/:id/consent',
    summary: 'PDF firmado del consentimiento',
    tag: 'plan',
    access: 'session',
    responseType: 'pdf',
  },
  {
    method: 'get',
    path: '/public/plan',
    summary: 'Etapas del paciente',
    tag: 'patient',
    access: 'patient',
    query: { pago: 'ok (al volver de pagar: consulta el estado a Stripe)' },
    response: patientPlanSchema,
  },
  {
    method: 'post',
    path: '/public/plan-stages/:id/consent',
    summary: 'Firmar una etapa (sella el PDF con PAdES)',
    tag: 'patient',
    access: 'patient',
    body: signConsentSchema,
    response: patientPlanSchema,
  },
  {
    method: 'get',
    path: '/public/plan-stages/:id/consent',
    summary: 'PDF firmado, para el paciente',
    tag: 'patient',
    access: 'patient',
    responseType: 'pdf',
  },
  {
    method: 'post',
    path: '/public/plan-stages/:id/checkout',
    summary: 'Pagar una etapa firmada (idempotente por intento)',
    tag: 'patient',
    access: 'patient',
    body: checkoutRequestSchema,
    response: checkoutSchema,
  },
  {
    method: 'post',
    path: '/webhooks/stripe',
    summary: 'Avisos de Stripe (firma sobre el cuerpo crudo)',
    tag: 'payments',
    access: 'stripe',
    bodyType: 'stripe-event',
    response: z.object(ok),
  },

  {
    method: 'get',
    path: '/patients/:id/timeline',
    summary: 'La boca después de cada consulta',
    tag: 'insights',
    access: 'session',
    response: timelineSchema,
  },
  {
    method: 'get',
    path: '/clinic/dashboard',
    summary: 'Aceptación, dinero pendiente y recordatorios',
    tag: 'insights',
    access: 'session',
    roles: ['owner', 'dentist'],
    response: dashboardSchema,
  },

  {
    method: 'post',
    path: '/patients/:id/radiograph/sample',
    summary: 'Panorámica sintética del paciente con caries ocultas (demo)',
    tag: 'radiograph',
    access: 'session',
    response: radiographSampleSchema,
  },
  {
    method: 'post',
    path: '/patients/:id/radiograph/analyze',
    summary: 'Lectura de una radiografía con IA (sugerencia; no registra ni guarda la imagen)',
    tag: 'radiograph',
    access: 'session',
    body: analyzeRadiographSchema,
    response: radiographResultSchema,
  },
  { method: 'get', path: '/openapi.json', summary: 'Esta especificación', tag: 'meta', access: 'public' },
];

const SECURITY: Record<Access, Record<string, string[]>[]> = {
  public: [],
  session: [{ session: [] }],
  patient: [{ patientLink: [] }],
  stripe: [{ stripeSignature: [] }],
};

function jsonSchema(schema: z.ZodType): unknown {
  // Las fechas y los ids salen con su formato; lo que Zod no sabe expresar
  // (transformaciones) se representa como lo que entra.
  return z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
}

function openApiPath(path: string): string {
  return path.replace(/:([a-zA-Z]+)/g, '{$1}');
}

// Especificación OpenAPI 3.1 armada desde el inventario.
export function buildOpenApi(version: string): unknown {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const route of ROUTES) {
    const key = route.path === '/health' ? '/health' : `/v1${openApiPath(route.path)}`;
    const parameters = [
      ...[...route.path.matchAll(/:([a-zA-Z]+)/g)].map(([, name]) => ({
        name,
        in: 'path',
        required: true,
        schema: { type: 'string', format: 'uuid' },
      })),
      ...Object.entries(route.query ?? {}).map(([name, description]) => ({
        name,
        in: 'query',
        required: false,
        description,
        schema: { type: 'string' },
      })),
    ];
    const status = String(route.status ?? 200);
    const content =
      route.responseType === 'ndjson'
        ? { 'application/x-ndjson': { schema: route.ndjsonEvent ? jsonSchema(route.ndjsonEvent) : {} } }
        : route.responseType === 'pdf'
          ? { 'application/pdf': { schema: { type: 'string', format: 'binary' } } }
          : route.responseType === 'empty' || !route.response
            ? undefined
            : { 'application/json': { schema: jsonSchema(route.response) } };
    const requestBody = route.body
      ? { required: true, content: { 'application/json': { schema: jsonSchema(route.body) } } }
      : route.bodyType === 'audio'
        ? { required: true, content: { 'audio/webm': {}, 'audio/ogg': {} } }
        : route.bodyType === 'stripe-event'
          ? { required: true, content: { 'application/json': { schema: { type: 'object' } } } }
          : undefined;
    paths[key] ??= {};
    paths[key][route.method] = {
      summary: route.summary,
      tags: [route.tag],
      security: SECURITY[route.access],
      ...(route.roles ? { 'x-roles': route.roles } : {}),
      ...(parameters.length ? { parameters } : {}),
      ...(requestBody ? { requestBody } : {}),
      responses: {
        [status]: { description: 'OK', ...(content ? { content } : {}) },
        default: { description: 'Error', content: { 'application/json': { schema: jsonSchema(apiErrorSchema) } } },
      },
    };
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Dental Care AI API',
      version,
      description:
        'API de Dental Care AI. Datos ficticios. La web la usa a través de /api/v1 en el mismo origen; las cookies de sesión son HttpOnly y SameSite=Strict.',
    },
    servers: [{ url: '/' }],
    components: {
      securitySchemes: {
        session: {
          type: 'apiKey',
          in: 'cookie',
          name: 'dc_access',
          description: 'Access token de la clínica (15 min).',
        },
        patientLink: {
          type: 'apiKey',
          in: 'cookie',
          name: 'dc_patient',
          description: 'Sesión del link del paciente (30 min).',
        },
        stripeSignature: { type: 'apiKey', in: 'header', name: 'Stripe-Signature' },
      },
    },
    paths,
  };
}
