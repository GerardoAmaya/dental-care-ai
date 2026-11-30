import { z } from 'zod';
import { findingSchema, findingStatusSchema } from './findings.js';

// Dictado con IA (fase 3, docs/adr/0009 y 0015). La IA propone y el doctor
// confirma: nada de lo que sale de aquí se guarda sin que la web lo mande como
// un lote normal de hallazgos (POST /patients/:id/findings).

export const MAX_TRANSCRIPT_CHARS = 2000;
// Tope del audio que se manda a transcribir: unos 60 s en Opus.
export const MAX_AUDIO_BYTES = 1_000_000;
export const MAX_NOTE_CHARS = 4000;

export const dictationCapabilitiesSchema = z.object({
  // Hay modelo para interpretar el dictado y redactar la nota.
  interpret: z.boolean(),
  // Hay voz a texto en el servidor; si no, el doctor escribe o pega el texto.
  speech: z.boolean(),
});
export type DictationCapabilities = z.infer<typeof dictationCapabilitiesSchema>;

export const transcriptSchema = z.object({ transcript: z.string() });
export type Transcript = z.infer<typeof transcriptSchema>;

export const interpretRequestSchema = z.object({
  transcript: z.string().trim().min(1).max(MAX_TRANSCRIPT_CHARS),
});
export type InterpretRequest = z.infer<typeof interpretRequestSchema>;

// Una propuesta: el hallazgo, si es nuevo o cambia el estado de uno que ya
// estaba, y las palabras del dictado que la respaldan.
export const proposalSchema = z.object({
  finding: findingSchema,
  kind: z.enum(['new', 'change']),
  previous: findingStatusSchema.nullable(),
  quote: z.string().max(300),
});
export type Proposal = z.infer<typeof proposalSchema>;

// Eventos del streaming de interpretación (una línea JSON cada uno). `done`
// trae la lista definitiva: la web la usa en lugar de lo que fue llegando.
export const dictationEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('proposal'), proposal: proposalSchema }),
  z.object({
    type: z.literal('done'),
    proposals: z.array(proposalSchema),
    unrecognized: z.array(z.string()),
  }),
  z.object({ type: z.literal('error'), code: z.enum(['ai_failed', 'ai_refused', 'ai_unavailable']) }),
]);
export type DictationEvent = z.infer<typeof dictationEventSchema>;

export const noteDraftRequestSchema = z.object({ visitId: z.uuid() });
export type NoteDraftRequest = z.infer<typeof noteDraftRequestSchema>;

export const noteEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({ type: z.literal('done') }),
  z.object({ type: z.literal('error'), code: z.enum(['ai_failed', 'ai_refused', 'ai_unavailable']) }),
]);
export type NoteEvent = z.infer<typeof noteEventSchema>;

export const saveNoteSchema = z.object({
  visitId: z.uuid(),
  body: z.string().trim().min(1).max(MAX_NOTE_CHARS),
  // La nota partió de un borrador de la IA (y el doctor la revisó).
  fromDraft: z.boolean(),
});
export type SaveNote = z.infer<typeof saveNoteSchema>;

export const clinicalNoteSchema = z.object({
  id: z.uuid(),
  visitId: z.uuid(),
  visitedOn: z.iso.date(),
  body: z.string(),
  authorName: z.string(),
  fromDraft: z.boolean(),
  createdAt: z.iso.datetime({ offset: true }),
});
export type ClinicalNote = z.infer<typeof clinicalNoteSchema>;

export const clinicalNoteListSchema = z.object({ items: z.array(clinicalNoteSchema) });
export type ClinicalNoteList = z.infer<typeof clinicalNoteListSchema>;

// Lee una respuesta en líneas JSON (NDJSON) a medida que llega.
export async function* readNdjson(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) yield JSON.parse(line);
      newline = buffer.indexOf('\n');
    }
    if (done) break;
  }
  if (buffer.trim()) yield JSON.parse(buffer);
}
