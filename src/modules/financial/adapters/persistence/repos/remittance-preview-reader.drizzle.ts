import { eq, inArray } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type {
  RemittancePreviewReader,
  RemittancePreviewReaderError,
  RemittancePreviewRow,
} from '#src/modules/financial/application/ports/remittance-preview-reader.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import type {
  DocumentStatus,
  PayeeKind,
  PaymentMethod,
} from '#src/modules/financial/domain/document/types.ts';
import type { PayeePaymentTarget } from '#src/modules/financial/domain/payout/types.ts';
import type { PayeeBankBlock } from '../../http/payee-bank-composition.ts';
import { finDocuments, finPayables } from '../schemas/mysql.ts';

const logStore = (op: string, cause: unknown): void => {
  process.stderr.write(`[fin-remittance-preview-reader] ${op} failed: ${String(cause)}\n`);
};

export type PayeeBankLookup = (
  ref: Readonly<{ kind: PayeeKind | null; id: string | null }>,
) => Promise<Result<PayeeBankBlock | null, 'contractor-read-unavailable'>>;

const toPaymentTarget = (block: PayeeBankBlock | null): PayeePaymentTarget | null => {
  if (block === null) return null;

  return {
    bank: block.bankAccount?.bank ?? null,
    agency: block.bankAccount?.agency ?? null,
    accountNumber: block.bankAccount?.accountNumber ?? null,
    checkDigit: block.bankAccount?.checkDigit ?? null,
    pixKey: block.pixKey === null ? null : { keyType: block.pixKey.keyType, key: block.pixKey.key },
    document: block.document,
  };
};

const payeeCacheKey = (kind: string | null, id: string | null): string =>
  `${kind ?? ''}:${id ?? ''}`;

export const createDrizzleRemittancePreviewReader = (
  handle: FinancialMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
  lookupPayeeBank: PayeeBankLookup,
): RemittancePreviewReader => {
  const { db } = handle;

  return {
    loadPreviewRows: async (
      payableIds: readonly string[],
    ): Promise<Result<readonly RemittancePreviewRow[], RemittancePreviewReaderError>> => {
      if (payableIds.length === 0) return ok([]);

      try {
        const rows = await db
          .select({
            payableId: finPayables.id,
            documentId: finPayables.documentId,
            status: finPayables.status,
            paymentMethod: finPayables.paymentMethod,
            paymentDetail: finPayables.paymentDetail,
            valueCents: finPayables.value,
            payeeKind: finDocuments.payeeKind,
            payeeId: finDocuments.supplierRef,
          })
          .from(finPayables)
          .innerJoin(finDocuments, eq(finPayables.documentId, finDocuments.id))
          .where(inArray(finPayables.id, [...payableIds]));

        const cache = new Map<string, PayeeBankBlock | null>();
        const items: RemittancePreviewRow[] = [];

        for (const row of rows) {
          const key = payeeCacheKey(row.payeeKind, row.payeeId);
          if (!cache.has(key)) {
            const block = await lookupPayeeBank({
              kind: (row.payeeKind as PayeeKind | null) ?? null,
              id: row.payeeId ?? null,
            });
            if (!block.ok) {
              logStore('loadPreviewRows:payee', block.error);
              return err('remittance-preview-reader-unavailable');
            }
            cache.set(key, block.value);
          }

          items.push({
            payableId: row.payableId,
            documentId: row.documentId,
            status: row.status as DocumentStatus,
            paymentMethod: (row.paymentMethod as PaymentMethod | null) ?? null,
            paymentDetail: row.paymentDetail ?? null,
            valueCents: row.valueCents,
            payee: toPaymentTarget(cache.get(key) ?? null),
          });
        }

        return ok(items);
      } catch (cause) {
        logStore('loadPreviewRows', cause);
        return err('remittance-preview-reader-unavailable');
      }
    },
  };
};
