import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import * as ContractId from '../../domain/shared/contract-id.ts';
import type { ContractIdError } from '../../domain/shared/contract-id.ts';
import * as DocumentId from '../../domain/shared/document-id.ts';
import type { DocumentIdError } from '../../domain/shared/document-id.ts';
import type {
  DocumentRepository,
  DocumentRepositoryError,
} from '../../domain/document/repository.ts';
import type {
  AmendmentRepository,
  AmendmentRepositoryError,
} from '../../domain/amendment/repository.ts';
import type { DocumentStorage, DocumentStorageError } from '../ports/document-storage.ts';

export type GetDocumentContentCommand = Readonly<{
  contractId: string;
  documentId: string;
}>;

export type GetDocumentContentOutput = Readonly<{
  bytes: Uint8Array;
  fileName: string;
  contentType: string;
}>;

export type GetDocumentContentError =
  | ContractIdError
  | DocumentIdError
  | 'document-not-found'
  | 'document-not-owned'
  | DocumentRepositoryError
  | AmendmentRepositoryError
  | DocumentStorageError;

export type GetDocumentContentDeps = Readonly<{
  documentRepo: DocumentRepository;
  amendmentRepo: AmendmentRepository;
  storage: DocumentStorage;
}>;

export const getDocumentContent =
  (deps: GetDocumentContentDeps) =>
  async (
    cmd: GetDocumentContentCommand,
  ): Promise<Result<GetDocumentContentOutput, GetDocumentContentError>> => {
    const contractIdR = ContractId.rehydrate(cmd.contractId);
    if (!contractIdR.ok) return err(contractIdR.error);

    const docIdR = DocumentId.rehydrate(cmd.documentId);
    if (!docIdR.ok) return err(docIdR.error);

    const loadR = await deps.documentRepo.findById(docIdR.value);
    if (!loadR.ok) return err(loadR.error);
    if (loadR.value === null) return err('document-not-found');

    const doc = loadR.value;

    switch (doc.parentType) {
      case 'Contract':
        if (String(doc.parentId) !== String(contractIdR.value)) {
          return err('document-not-owned');
        }
        break;
      case 'Amendment': {
        const amendmentId = doc.parentId as Parameters<AmendmentRepository['findById']>[0];
        const amendmentR = await deps.amendmentRepo.findById(amendmentId);
        if (!amendmentR.ok) return err(amendmentR.error);
        if (amendmentR.value === null) return err('document-not-found');
        if (String(amendmentR.value.contractId) !== String(contractIdR.value)) {
          return err('document-not-owned');
        }
        break;
      }
    }

    const contentR = await deps.storage.getContent({ bucket: doc.bucket, key: doc.storageKey });
    if (!contentR.ok) return err(contentR.error);

    return ok({
      bytes: contentR.value.bytes,
      fileName: doc.fileName,
      contentType: doc.mimeType,
    });
  };
