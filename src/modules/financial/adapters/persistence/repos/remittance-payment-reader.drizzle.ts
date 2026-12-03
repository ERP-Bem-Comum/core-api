import { eq, inArray } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type {
  RemittancePaymentData,
  RemittancePaymentReader,
  RemittancePaymentReaderError,
} from '#src/modules/financial/application/ports/remittance-payment-reader.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import type {
  DocumentStatus,
  PayeeKind,
  PaymentMethod,
} from '#src/modules/financial/domain/document/types.ts';
import { isApprovedForRemittance } from '#src/modules/financial/domain/document/remittance-approval.ts';
import { decomposePayeeAccount } from '#src/modules/financial/domain/payout/payee-account.ts';
import { resolveBarcode } from '#src/modules/financial/domain/payout/digitable-line.ts';
import { checkPayoutReadiness } from '#src/modules/financial/domain/payout/payout-readiness.ts';
import {
  normalizeInscription,
  inscriptionType,
} from '#src/modules/financial/domain/payout/inscription.ts';
import type { PayeeContractor } from '../../http/payee-bank-composition.ts';
import { finDocuments, finPayables } from '../schemas/mysql.ts';

const logStore = (op: string, cause: unknown): void => {
  process.stderr.write(`[fin-remittance-payment-reader] ${op} failed: ${String(cause)}\n`);
};

export type PayeeContractorLookup = (
  ref: Readonly<{ kind: PayeeKind | null; id: string | null }>,
) => Promise<Result<PayeeContractor | null, 'contractor-read-unavailable'>>;

type PayableRow = Readonly<{
  payableId: string;
  documentId: string;
  status: string | null;
  paymentMethod: string | null;
  paymentDetail: string | null;
  valueCents: number | null;
  dueDate: Date | null;
  payeeKind: string | null;
  payeeId: string | null;
}>;

const toPaymentData = (
  row: PayableRow,
  contractor: PayeeContractor | null,
): Result<RemittancePaymentData, RemittancePaymentReaderError> => {
  if (row.status === null || !isApprovedForRemittance(row.status as DocumentStatus)) {
    return err('document-not-approved');
  }

  if (row.paymentMethod === null || row.dueDate === null || row.valueCents === null) {
    return err('remittance-payment-incomplete');
  }

  const paymentDate = row.dueDate;
  const valueCents = row.valueCents;

  const readiness = checkPayoutReadiness({
    paymentMethod: row.paymentMethod as PaymentMethod,
    paymentDetail: row.paymentDetail,
    payee:
      contractor === null
        ? null
        : {
            bank: contractor.bankAccount?.bank ?? null,
            agency: contractor.bankAccount?.agency ?? null,
            accountNumber: contractor.bankAccount?.accountNumber ?? null,
            checkDigit: contractor.bankAccount?.checkDigit ?? null,
            pixKey: contractor.pixKey,
            document: contractor.document,
          },
  });
  if (readiness.status !== 'ready' && readiness.status !== 'no-issuer') {
    return err('remittance-payment-incomplete');
  }

  switch (readiness.route) {
    case 'transfer': {
      const parts = decomposePayeeAccount({
        bank: contractor?.bankAccount?.bank ?? null,
        agency: contractor?.bankAccount?.agency ?? null,
        accountNumber: contractor?.bankAccount?.accountNumber ?? null,
        checkDigit: contractor?.bankAccount?.checkDigit ?? null,
        pixKey: null,
        document: null,
      });
      if (!parts.ok || contractor === null) return err('remittance-payment-incomplete');

      const document = normalizeInscription(contractor.document);
      return ok({
        payableId: row.payableId,
        documentId: row.documentId,
        route: 'transfer',
        payee: {
          name: contractor.name,
          documentType: inscriptionType(document),
          document,
          bankCode: parts.value.bankCode,
          agency: parts.value.agency,
          agencyDigit: parts.value.agencyDigit,
          accountNumber: parts.value.accountNumber,
          accountDigit: parts.value.accountDigit,
        },
        valueCents,
        paymentDate,
      });
    }

    case 'billet': {
      const barcode = resolveBarcode((row.paymentDetail ?? '').replace(/\D/g, ''));
      if (!barcode.ok) return err('remittance-payment-incomplete');

      if (contractor === null) return err('remittance-payment-incomplete');
      const beneficiaryDocument = normalizeInscription(contractor.document);
      if (beneficiaryDocument === '') return err('remittance-payment-incomplete');

      return ok({
        payableId: row.payableId,
        documentId: row.documentId,
        route: 'billet',
        barcode: barcode.value,
        beneficiaryName: contractor.name,
        beneficiaryDocumentType: inscriptionType(beneficiaryDocument),
        beneficiaryDocument,
        dueDate: paymentDate,
        valueCents,
        paymentDate,
      });
    }

    case 'pix': {
      if (contractor === null) return err('remittance-payment-incomplete');

      const pixKey = contractor.pixKey?.key ?? '';
      const pixKeyType = contractor.pixKey?.keyType ?? '';
      if (pixKey === '' || pixKeyType === '') return err('remittance-payment-incomplete');

      const document = normalizeInscription(contractor.document);
      if (document === '') return err('remittance-payment-incomplete');

      return ok({
        payableId: row.payableId,
        documentId: row.documentId,
        route: 'pix',
        payee: {
          name: contractor.name,
          documentType: inscriptionType(document),
          document,
        },
        pixKey,
        pixKeyType,
        valueCents,
        paymentDate,
      });
    }

    case 'tax-guide':
      return ok({
        payableId: row.payableId,
        documentId: row.documentId,
        route: readiness.route,
        valueCents,
        paymentDate,
      });
  }
};

export const createDrizzleRemittancePaymentReader = (
  handle: FinancialMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
  lookupPayeeContractor: PayeeContractorLookup,
): RemittancePaymentReader => {
  const { db } = handle;

  return {
    loadPayments: async (
      payableIds: readonly string[],
    ): Promise<Result<readonly RemittancePaymentData[], RemittancePaymentReaderError>> => {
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
            dueDate: finPayables.dueDate,
            payeeKind: finDocuments.payeeKind,
            payeeId: finDocuments.supplierRef,
          })
          .from(finPayables)
          .innerJoin(finDocuments, eq(finPayables.documentId, finDocuments.id))
          .where(inArray(finPayables.id, [...payableIds]));

        const cache = new Map<string, PayeeContractor | null>();
        const items: RemittancePaymentData[] = [];

        for (const row of rows) {
          const key = `${row.payeeKind ?? ''}:${row.payeeId ?? ''}`;
          if (!cache.has(key)) {
            const contractor = await lookupPayeeContractor({
              kind: (row.payeeKind as PayeeKind | null) ?? null,
              id: row.payeeId ?? null,
            });
            if (!contractor.ok) {
              logStore('loadPayments:payee', contractor.error);
              return err('remittance-payment-reader-unavailable');
            }
            cache.set(key, contractor.value);
          }

          const mapped = toPaymentData(row, cache.get(key) ?? null);
          if (!mapped.ok) return err(mapped.error);
          items.push(mapped.value);
        }

        return ok(items);
      } catch (cause) {
        logStore('loadPayments', cause);
        return err('remittance-payment-reader-unavailable');
      }
    },
  };
};
