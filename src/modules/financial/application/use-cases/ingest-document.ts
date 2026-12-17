import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { DocumentReaderPort } from '../ports/document-reader.ts';
import type { DocumentReaderError } from '../../domain/document-reader/errors.ts';
import type {
  SourceFileStoragePort,
  SourceFileStorageError,
} from '../ports/source-file-storage.ts';
import type { SourceFileRef } from '../../domain/document/source-file-ref.ts';
import type { DocumentId } from '../../domain/shared/document-id.ts';
import type { DuplicateFinding } from '../../domain/document/document-identity.ts';
import { readerResultToDraft } from '../document-reader-to-draft.ts';
import {
  duplicateQueryOf,
  type DocumentIdentityFields,
  type FindDuplicateDocumentError,
  type FindDuplicateDocumentQuery,
} from './find-duplicate-document.ts';
import type { SaveDraftCommand, SaveDraftOutput, SaveDraftError } from './save-draft.ts';

export type ResolveSupplierByCnpjError = 'supplier-resolve-unavailable';
export type ResolveSupplierByCnpj = (
  taxId: string,
) => Promise<Result<string | null, ResolveSupplierByCnpjError>>;

export type IngestDocumentDeps = Readonly<{
  reader: DocumentReaderPort;
  storage: SourceFileStoragePort;
  saveDraft: (cmd: SaveDraftCommand) => Promise<Result<SaveDraftOutput, SaveDraftError>>;
  idGen: () => DocumentId;
  findDuplicateDocument: (
    query: FindDuplicateDocumentQuery,
  ) => Promise<Result<DuplicateFinding | null, FindDuplicateDocumentError>>;
  resolveSupplierByCnpj?: ResolveSupplierByCnpj;
}>;

export type IngestDocumentCommand = Readonly<{
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
  uploadedBy: string;
}>;

export type IngestDocumentOutput = Readonly<{
  documentId: DocumentId;
  resolvedVia: 'xml' | 'native-text' | 'unpdf' | null;
  sourceFile: SourceFileRef;
  /** Documento já lançado da mesma nota; `null` quando não há ou quando não deu para conferir. */
  duplicate: DuplicateFinding | null;
}>;

export type IngestDocumentError = DocumentReaderError | SourceFileStorageError | SaveDraftError;

export const READER_ERROR_CLASS: Record<DocumentReaderError, 'resource' | 'read'> = {
  'decompression-limit-exceeded': 'resource',
  'source-too-large': 'resource',
  'empty-input': 'resource',
  'scanned-unsupported': 'read',
  'unsupported-pdf-structure': 'read',
  'malformed-document': 'read',
};

const launchedDuplicateOf = async (
  deps: IngestDocumentDeps,
  documentId: DocumentId,
  fields: DocumentIdentityFields,
): Promise<DuplicateFinding | null> => {
  const query = duplicateQueryOf(fields, String(documentId));
  if (query === null) return null;
  const found = await deps.findDuplicateDocument(query);
  return found.ok ? found.value : null;
};

/**
 * Lê o arquivo, guarda o comprovante e cria o rascunho com o que foi lido.
 *
 * @param deps - leitor, armazenamento, criação de rascunho e consulta de duplicidade
 * @returns o rascunho criado, com a duplicidade encontrada como aviso; ou o erro de leitura, de
 * armazenamento ou de gravação
 * @see tests/modules/financial/application/use-cases/ingest-document.test.ts
 */
export const ingestDocument =
  (deps: IngestDocumentDeps) =>
  async (
    cmd: IngestDocumentCommand,
  ): Promise<Result<IngestDocumentOutput, IngestDocumentError>> => {
    const documentId = deps.idGen();

    const read = await deps.reader.read({ bytes: cmd.bytes, declaredMime: cmd.mimeType });
    if (!read.ok && READER_ERROR_CLASS[read.error] === 'resource') return err(read.error);
    const readResult = read.ok ? read.value : null;

    const stored = await deps.storage.upload({
      documentId,
      bytes: cmd.bytes,
      mimeType: cmd.mimeType,
      fileName: cmd.fileName,
    });
    if (!stored.ok) return err(stored.error);

    const draftFields = readResult !== null ? readerResultToDraft(readResult) : {};

    let supplierRef: string | undefined = undefined;
    const taxId = readResult?.supplier?.taxId;
    if (taxId !== undefined && deps.resolveSupplierByCnpj !== undefined) {
      const resolved = await deps.resolveSupplierByCnpj(taxId);
      if (resolved.ok && resolved.value !== null) supplierRef = resolved.value;
    }

    const saved = await deps.saveDraft({
      id: documentId,
      ...draftFields,
      ...(supplierRef !== undefined ? { supplierRef } : {}),
      sourceFile: {
        bucket: stored.value.bucket,
        key: stored.value.key,
        hashSha256: stored.value.hashSha256,
        sizeBytes: stored.value.sizeBytes,
        mimeType: stored.value.mimeType,
      },
    });
    if (!saved.ok) {
      await deps.storage.remove(stored.value);
      return err(saved.error);
    }

    return ok({
      documentId,
      resolvedVia: readResult?.resolvedVia ?? null,
      sourceFile: stored.value,
      duplicate: await launchedDuplicateOf(deps, documentId, { ...draftFields, supplierRef }),
    });
  };
