import { and, eq, or, type SQL } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import { describeDriverError } from '../../../../../shared/persistence/driver-error.ts';
import { SupplierRef } from '#src/modules/partners/public-api/refs.ts';
import * as DocumentId from '../../../domain/shared/document-id.ts';
import type {
  DocumentIdentity,
  DocumentIdentityInput,
} from '../../../domain/document/document-identity.ts';
import type {
  DocumentIdentityReader,
  DocumentIdentityReadError,
} from '../../../application/ports/document-identity-reader.ts';
import type { FinancialMysqlHandle } from '../drivers/mysql-driver.ts';
import { isDocumentType, isStatus } from '../mappers/document.mapper.ts';

type IdentityRow = Readonly<{
  id: string;
  status: string;
  type: string | null;
  supplierRef: string | null;
  documentNumber: string | null;
  series: string | null;
  accessKey: string | null;
}>;

const toIdentityInput = (row: IdentityRow): Result<DocumentIdentityInput, string> => {
  const id = DocumentId.rehydrate(row.id);
  if (!id.ok) return err(id.error);
  if (!isStatus(row.status)) return err('mapper-invalid-status');
  if (row.type !== null && !isDocumentType(row.type)) return err('mapper-invalid-document-type');
  const supplier = row.supplierRef === null ? ok(null) : SupplierRef.rehydrate(row.supplierRef);
  if (!supplier.ok) return err(supplier.error);

  return ok({
    id: id.value,
    status: row.status,
    type: row.type,
    supplier: supplier.value,
    documentNumber: row.documentNumber,
    series: row.series,
    accessKey: row.accessKey,
  });
};

/**
 * Leitor de identidade fiscal sobre `fin_documents`: busca pela chave de acesso ou pelo par
 * fornecedor e tipo, sem comparar número nem série.
 *
 * @param handle - conexão MySQL do módulo financeiro
 * @returns o leitor
 * @see tests/modules/financial/adapters/persistence/document-identity-reader.drizzle-mysql.test.ts
 */
export const createDrizzleDocumentIdentityReader = (
  handle: FinancialMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): DocumentIdentityReader => {
  const { db, schema } = handle;
  const t = schema.finDocuments;

  const whereFor = (identity: DocumentIdentity): SQL | undefined =>
    identity.kind === 'access-key'
      ? eq(t.accessKey, identity.accessKey)
      : and(eq(t.supplierRef, identity.supplier), eq(t.type, identity.type));

  return {
    findByIdentities: async (
      identities,
    ): Promise<Result<readonly DocumentIdentityInput[], DocumentIdentityReadError>> => {
      if (identities.length === 0) return ok([]);
      try {
        const rows = await db
          .select({
            id: t.id,
            status: t.status,
            type: t.type,
            supplierRef: t.supplierRef,
            documentNumber: t.documentNumber,
            series: t.series,
            accessKey: t.accessKey,
          })
          .from(t)
          .where(or(...identities.map(whereFor)));

        const docs: DocumentIdentityInput[] = [];
        for (const row of rows) {
          const doc = toIdentityInput(row);
          if (!doc.ok) {
            process.stderr.write(`[document-identity-reader:mapper] ${doc.error}\n`);
            return err('document-identity-read-failure');
          }
          docs.push(doc.value);
        }
        return ok(docs);
      } catch (cause) {
        process.stderr.write(`[document-identity-reader] ${describeDriverError(cause)}\n`);
        return err('document-identity-read-failure');
      }
    },
  };
};
