import { HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  ClinicalNote,
  ClinicalNoteList,
  DictationCapabilities,
  DictationEvent,
  Locale,
  NoteEvent,
  Proposal,
  SaveNote,
} from '@dental/shared';
import { ChartService } from '../clinical/chart.service.js';
import { ClinicDb, type ClinicTx } from '../common/clinic-db.service.js';
import type { SessionContext } from '../common/session.js';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';
import { AiError, LANGUAGE_MODEL, type LanguageModel } from './language-model.js';
import {
  FindingsScanner,
  finalProposals,
  keyOfProposal,
  modelItemSchema,
  modelOutputSchema,
  toProposal,
} from './model-output.js';
import { INTERPRET_SYSTEM, interpretMessage, noteMessage, noteSystem } from './prompts.js';
import { SpeechService } from './speech.service.js';

// Tope de llamadas al modelo (OWASP API4 y costo): por persona en una ventana
// corta y por clínica al día. En memoria, por instancia, como el resto de los
// límites (SECURITY.md).
// La cuota diaria por persona es menor que la de la clínica: una sola cuenta no
// agota la de todos (revisión de seguridad del 30 de noviembre de 2026).
const DAY_MS = 24 * 60 * 60_000;
const PER_USER = { limit: 30, windowMs: 10 * 60_000 };
const PER_USER_DAY = { limit: 100, windowMs: DAY_MS };
const PER_CLINIC = { limit: 300, windowMs: DAY_MS };

class Budget {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  take(key: string, { limit, windowMs }: { limit: number; windowMs: number }): boolean {
    const now = Date.now();
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      if (this.hits.size > 10_000) this.hits.clear();
      this.hits.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= limit;
  }
}

// Dictado y nota clínica. La IA propone y el doctor confirma: este servicio
// nunca escribe hallazgos. Las propuestas vuelven a la web, que las manda como
// un lote normal solo con lo que el doctor dejó marcado. La nota se guarda
// solo cuando el doctor la guarda.
@Injectable()
export class DictationService {
  private readonly budget = new Budget();

  constructor(
    private readonly clinicDb: ClinicDb,
    private readonly charts: ChartService,
    private readonly speech: SpeechService,
    @Inject(LANGUAGE_MODEL) private readonly model: LanguageModel | null,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  capabilities(): DictationCapabilities {
    return { interpret: this.model !== null, speech: this.speech.enabled };
  }

  // Prepara y devuelve el streaming. Lo que puede fallar antes de empezar
  // (paciente ajeno, sin IA, límite) falla aquí como respuesta HTTP normal.
  async interpret(
    session: SessionContext,
    patientId: string,
    transcript: string,
    signal: AbortSignal,
  ): Promise<AsyncGenerator<DictationEvent>> {
    const model = this.requireModel();
    const chart = await this.charts.chart(session, patientId);
    // La cuota se cobra después de validar al paciente: un id ajeno no la gasta.
    this.spend(session, 'ai');
    await this.audit(session, 'dictation.interpret', patientId);
    const current = chart.findings;

    return (async function* (): AsyncGenerator<DictationEvent> {
      const scanner = new FindingsScanner();
      const shown = new Set<string>();
      let text = '';
      try {
        for await (const chunk of model.interpret({
          system: INTERPRET_SYSTEM,
          message: interpretMessage(transcript, current),
          signal,
        })) {
          text += chunk;
          for (const raw of scanner.push(chunk)) {
            const item = modelItemSchema.safeParse(raw);
            if (!item.success) continue;
            const proposal = toProposal(item.data, current);
            if (typeof proposal === 'string') continue;
            const key = keyOfProposal(proposal);
            if (shown.has(key)) continue;
            shown.add(key);
            yield { type: 'proposal', proposal } satisfies DictationEvent;
          }
        }
        const output = modelOutputSchema.safeParse(JSON.parse(text));
        if (!output.success) throw new AiError('ai_failed');
        const { proposals, unrecognized } = finalProposals(output.data, current);
        yield { type: 'done', proposals, unrecognized };
      } catch (error) {
        yield { type: 'error', code: error instanceof AiError ? error.code : 'ai_failed' };
      }
    })();
  }

  async draftNote(
    session: SessionContext,
    patientId: string,
    visitId: string,
    locale: Locale,
    signal: AbortSignal,
  ): Promise<AsyncGenerator<NoteEvent>> {
    const model = this.requireModel();
    const chart = await this.charts.chart(session, patientId);
    const visit = chart.visits.find((candidate) => candidate.id === visitId);
    if (!visit) throw new NotFoundException();
    this.spend(session, 'ai');
    await this.audit(session, 'note.draft', patientId);
    // Al modelo va solo el odontograma: sin nombre, documento ni fecha de
    // nacimiento del paciente.
    const message = noteMessage({
      visitedOn: visit.visitedOn,
      findings: chart.findings,
      today: chart.events.filter((event) => event.visitId === visitId).reverse(),
    });

    return (async function* (): AsyncGenerator<NoteEvent> {
      try {
        for await (const text of model.draftNote({ system: noteSystem(locale), message, signal })) {
          yield { type: 'text', text };
        }
        yield { type: 'done' };
      } catch (error) {
        yield { type: 'error', code: error instanceof AiError ? error.code : 'ai_failed' };
      }
    })();
  }

  saveNote(session: SessionContext, patientId: string, input: SaveNote): Promise<ClinicalNote> {
    return this.clinicDb.run(session, async (tx) => {
      await this.charts.requirePatient(tx, session, patientId);
      const visit = await tx.visit.findFirst({
        where: { id: input.visitId, patientId, clinicId: session.clinicId },
        select: { id: true, visitedOn: true },
      });
      if (!visit) throw new NotFoundException();
      const note = await tx.clinicalNote.create({
        data: {
          clinicId: session.clinicId,
          patientId,
          visitId: visit.id,
          authorId: session.userId,
          body: input.body,
          fromDraft: input.fromDraft,
        },
      });
      await tx.auditLog.create({
        data: {
          clinicId: session.clinicId,
          actorId: session.userId,
          action: 'note.create',
          entityType: 'patient',
          entityId: patientId,
        },
      });
      const names = await this.charts.memberNames(tx);
      return {
        id: note.id,
        visitId: note.visitId,
        visitedOn: visit.visitedOn.toISOString().slice(0, 10),
        body: note.body,
        authorName: names.get(note.authorId) ?? '',
        fromDraft: note.fromDraft,
        createdAt: note.createdAt.toISOString(),
      };
    });
  }

  // La nota vigente de cada consulta (la versión más reciente).
  listNotes(session: SessionContext, patientId: string): Promise<ClinicalNoteList> {
    return this.clinicDb.run(session, async (tx) => {
      await this.charts.requirePatient(tx, session, patientId);
      const [rows, names] = await Promise.all([
        tx.clinicalNote.findMany({
          where: { patientId, clinicId: session.clinicId },
          orderBy: { createdAt: 'desc' },
          take: 200,
          include: { visit: { select: { visitedOn: true } } },
        }),
        this.charts.memberNames(tx),
      ]);
      const seen = new Set<string>();
      const items: ClinicalNote[] = [];
      for (const row of rows) {
        if (seen.has(row.visitId)) continue;
        seen.add(row.visitId);
        items.push({
          id: row.id,
          visitId: row.visitId,
          visitedOn: row.visit.visitedOn.toISOString().slice(0, 10),
          body: row.body,
          authorName: names.get(row.authorId) ?? '',
          fromDraft: row.fromDraft,
          createdAt: row.createdAt.toISOString(),
        });
      }
      return { items };
    });
  }

  private requireModel(): LanguageModel {
    if (!this.model) throw new HttpException({ code: 'service_unavailable' }, HttpStatus.SERVICE_UNAVAILABLE);
    return this.model;
  }

  // Cuota de llamadas pagadas (modelo o voz a texto): por persona en una
  // ventana corta, por persona al día y por clínica al día.
  spend(session: SessionContext, kind: 'ai' | 'speech'): void {
    const scale = this.config.rateLimitScale;
    const take = (key: string, rule: { limit: number; windowMs: number }) =>
      this.budget.take(`${kind}:${key}`, { ...rule, limit: rule.limit * scale });
    const allowed =
      take(`user:${session.userId}`, PER_USER) &&
      take(`user-day:${session.userId}`, PER_USER_DAY) &&
      take(`clinic:${session.clinicId}`, PER_CLINIC);
    if (!allowed) throw new HttpException({ code: 'rate_limited' }, HttpStatus.TOO_MANY_REQUESTS);
  }

  private audit(session: SessionContext, action: string, patientId: string): Promise<unknown> {
    return this.clinicDb.run(session, (tx: ClinicTx) =>
      tx.auditLog.create({
        data: {
          clinicId: session.clinicId,
          actorId: session.userId,
          action,
          entityType: 'patient',
          entityId: patientId,
        },
      }),
    );
  }
}
