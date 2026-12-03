import type { Result } from '../../../../shared/primitives/result.ts';
import type { DocumentId } from '../shared/document-id.ts';
import type { Document } from './types.ts';
import type { DocumentEvent } from './events.ts';
import type { DuplicateDocumentError } from './document-identity.ts';
import type { DocumentListFilter, DocumentListItem, Page } from './query.ts';
import type { Payables } from '../payable/types.ts';
import type { FinancialTimelineEntry } from '../timeline/types.ts';

export type StoredDocument = Readonly<{
  document: Document;
  payables: Payables | null;
}>;

export type LoadedDocument = StoredDocument & Readonly<{ version: number }>;

/**
 * Falhas do repositório de documentos. `document-duplicate-access-key` e
 * `document-duplicate-number`: o `save` recusou porque outro documento já reserva a mesma
 * identidade fiscal.
 */
export type DocumentRepositoryError =
  | 'document-not-found'
  | 'document-repository-failure'
  | 'document-version-conflict'
  | DuplicateDocumentError;

export type DocumentRepository = Readonly<{
  save: (
    aggregate: StoredDocument,
    timelineEntries: readonly FinancialTimelineEntry[],
    expectedVersion?: number,
    events?: readonly DocumentEvent[],
  ) => Promise<Result<void, DocumentRepositoryError>>;
  findById: (id: DocumentId) => Promise<Result<LoadedDocument, DocumentRepositoryError>>;
  delete: (
    id: DocumentId,
    expectedVersion: number,
    events?: readonly DocumentEvent[],
  ) => Promise<Result<void, DocumentRepositoryError>>;
  findPaged: (
    filter: DocumentListFilter,
    page: number,
    pageSize: number,
  ) => Promise<Result<Page<DocumentListItem>, DocumentRepositoryError>>;
}>;
