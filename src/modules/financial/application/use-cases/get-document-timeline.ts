import { type Result, err } from '../../../../shared/primitives/result.ts';
import * as DocumentId from '../../domain/shared/document-id.ts';
import type {
  FinancialTimelineRepository,
  TimelineRepositoryError,
} from '../../domain/timeline/repository.ts';
import type { FinancialTimelineEntry } from '../../domain/timeline/types.ts';

export type GetDocumentTimelineDeps = Readonly<{
  timelineRepo: FinancialTimelineRepository;
}>;

export type GetDocumentTimelineCommand = Readonly<{ documentId: string }>;

export type GetDocumentTimelineError = DocumentId.DocumentIdError | TimelineRepositoryError;

export const getDocumentTimeline =
  (deps: GetDocumentTimelineDeps) =>
  async (
    cmd: GetDocumentTimelineCommand,
  ): Promise<Result<readonly FinancialTimelineEntry[], GetDocumentTimelineError>> => {
    const id = DocumentId.rehydrate(cmd.documentId);
    if (!id.ok) return err(id.error);

    return deps.timelineRepo.findByDocument(id.value);
  };
