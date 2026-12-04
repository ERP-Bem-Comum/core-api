import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { SupplierRef, type PartnerRefError } from '#src/modules/partners/public-api/refs.ts';
import * as DocumentId from '../../domain/shared/document-id.ts';
import type { DocumentType } from '../../domain/document/types.ts';
import type { DuplicateFinding } from '../../domain/document/document-identity.ts';
import type {
  DocumentIdentityReader,
  DocumentIdentityReadError,
} from '../ports/document-identity-reader.ts';
import { lookupDuplicate } from '../duplicate-document-guard.ts';

export type FindDuplicateDocumentDeps = Readonly<{
  documentIdentityReader: DocumentIdentityReader;
}>;

/** Os dados de identidade de um lançamento ainda não gravado, como chegam do formulário. */
export type FindDuplicateDocumentQuery = Readonly<{
  documentId?: string;
  type: DocumentType;
  supplierRef?: string;
  documentNumber?: string;
  series?: string;
  accessKey?: string;
}>;

export type FindDuplicateDocumentError =
  | PartnerRefError
  | DocumentId.DocumentIdError
  | DocumentIdentityReadError;

/**
 * Diz se os dados informados já pertencem a um documento lançado, e qual. O documento em edição,
 * informado em `documentId`, não conta.
 *
 * @param deps - leitura dos documentos já lançados
 * @returns a duplicidade com o id do documento existente, `null` quando não há, ou
 * `partner-ref-invalid`, `document-id-invalid`, `document-identity-read-failure`
 * @see tests/modules/financial/application/use-cases/find-duplicate-document.test.ts
 */
export const findDuplicateDocument =
  (deps: FindDuplicateDocumentDeps) =>
  async (
    query: FindDuplicateDocumentQuery,
  ): Promise<Result<DuplicateFinding | null, FindDuplicateDocumentError>> => {
    const supplier =
      query.supplierRef === undefined ? ok(null) : SupplierRef.rehydrate(query.supplierRef);
    if (!supplier.ok) return err(supplier.error);

    const id =
      query.documentId === undefined
        ? ok(DocumentId.generate())
        : DocumentId.rehydrate(query.documentId);
    if (!id.ok) return err(id.error);

    return lookupDuplicate(deps.documentIdentityReader, {
      id: id.value,
      status: 'Draft',
      type: query.type,
      supplier: supplier.value,
      documentNumber: query.documentNumber ?? null,
      series: query.series ?? null,
      accessKey: query.accessKey ?? null,
    });
  };
