import * as Competencia from '../domain/document/competencia.ts';
import type { DocumentReaderResult } from '../domain/document-reader/types.ts';
import type { SaveDraftCommand } from './use-cases/save-draft.ts';

export const readerResultToDraft = (result: DocumentReaderResult): Partial<SaveDraftCommand> => ({
  ...(result.type !== undefined ? { type: result.type } : {}),
  ...(result.documentNumber !== undefined ? { documentNumber: result.documentNumber } : {}),
  ...(result.competence !== undefined
    ? { competencia: Competencia.toString(result.competence) }
    : {}),
  ...(result.issueDate !== undefined ? { issueDate: result.issueDate } : {}),
  ...(result.grossValue !== undefined ? { grossValueCents: result.grossValue.cents } : {}),
  ...(result.retentions !== undefined
    ? {
        retentions: result.retentions.map((r) => ({
          type: r.type,
          baseCents: r.base.cents,
          rateBps: r.rateBps,
          valueCents: r.value.cents,
        })),
      }
    : {}),
  ...(result.description !== undefined ? { description: result.description } : {}),
});
