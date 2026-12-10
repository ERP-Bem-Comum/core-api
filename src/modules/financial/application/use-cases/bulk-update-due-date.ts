import { type Result, ok } from '../../../../shared/primitives/result.ts';
import {
  adjustDocument,
  type AdjustDocumentDeps,
  type AdjustDocumentFailure,
} from './adjust-document.ts';

export type BulkUpdateDueDateDeps = AdjustDocumentDeps;

export type BulkDueDateItem = Readonly<{ documentId: string; expectedVersion: number }>;

export type BulkUpdateDueDateCommand = Readonly<{
  items: readonly BulkDueDateItem[];
  dueDate: Date;
  actor: string;
}>;

export type BulkDueDateOutcome =
  | 'ok'
  | 'not-found'
  | 'version-conflict'
  | 'invalid-state'
  | 'error';

export type BulkDueDateResult = Readonly<{
  documentId: string;
  outcome: BulkDueDateOutcome;
}>;

const toOutcome = (r: Result<void, AdjustDocumentFailure>): BulkDueDateOutcome => {
  if (r.ok) return 'ok';
  if (r.error.kind !== 'plain') return 'error';
  if (r.error.error === 'document-not-found') return 'not-found';
  if (r.error.error === 'document-version-conflict') return 'version-conflict';
  if (r.error.error === 'invalid-state-transition') return 'invalid-state';
  return 'error';
};

export const bulkUpdateDueDate =
  (deps: BulkUpdateDueDateDeps) =>
  async (cmd: BulkUpdateDueDateCommand): Promise<Result<readonly BulkDueDateResult[], never>> => {
    const adjust = adjustDocument(deps);
    const results: BulkDueDateResult[] = [];
    for (const item of cmd.items) {
      const r = await adjust({
        documentId: item.documentId,
        actor: cmd.actor,
        expectedVersion: item.expectedVersion,
        dueDate: cmd.dueDate,
      });
      results.push({ documentId: item.documentId, outcome: toOutcome(r) });
    }
    return ok(results);
  };
