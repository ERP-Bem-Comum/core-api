import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type { NonZeroMoney } from '#src/shared/kernel/non-zero-money.ts';
import * as NonZeroMoneyNS from '#src/shared/kernel/non-zero-money.ts';
import * as PlainDate from '#src/shared/kernel/plain-date.ts';
import type {
  Amendment,
  AmendmentKind,
  AmendmentStatus,
  PendingWithoutDocumentAmendment,
  PendingWithDocumentAmendment,
  HomologatedAmendment,
} from '../../../domain/amendment/types.ts';
import * as AmendmentId from '../../../domain/shared/amendment-id.ts';
import type { AmendmentId as AmendmentIdType } from '../../../domain/shared/amendment-id.ts';
import * as ContractId from '../../../domain/shared/contract-id.ts';
import type { ContractId as ContractIdType } from '../../../domain/shared/contract-id.ts';
import * as DocumentId from '../../../domain/shared/document-id.ts';
import * as UserRef from '#src/shared/kernel/user-ref.ts';
import { moneyFromCents } from './money.mapper.ts';
import type { amendments as amendmentsTable } from '../schemas/mysql.ts';

export type AmendmentRow = typeof amendmentsTable.$inferSelect;
export type AmendmentInsert = typeof amendmentsTable.$inferInsert;

export type AmendmentMapperInvalidId = Readonly<{
  tag: 'AmendmentMapperInvalidId';
  attemptedValue: string;
}>;

export type AmendmentMapperInvalidContractId = Readonly<{
  tag: 'AmendmentMapperInvalidContractId';
  attemptedValue: string;
}>;

export type AmendmentMapperInvalidStatus = Readonly<{
  tag: 'AmendmentMapperInvalidStatus';
  attemptedValue: string;
}>;

export type AmendmentMapperInvalidKind = Readonly<{
  tag: 'AmendmentMapperInvalidKind';
  attemptedValue: string;
}>;

export type AmendmentMapperInvalidMoney = Readonly<{
  tag: 'AmendmentMapperInvalidMoney';
  attemptedCents: number;
}>;

export type AmendmentMapperInvalidDate = Readonly<{
  tag: 'AmendmentMapperInvalidDate';
  field: string;
  reason: PlainDate.PlainDateFromDateError;
}>;

export type AmendmentMapperInvalidDocumentId = Readonly<{
  tag: 'AmendmentMapperInvalidDocumentId';
  attemptedValue: string;
}>;

export type AmendmentMapperInvalidUserRef = Readonly<{
  tag: 'AmendmentMapperInvalidUserRef';
  attemptedValue: string;
}>;

export type AmendmentMapperImpossibleShape = Readonly<{
  tag: 'AmendmentMapperImpossibleShape';
  reason: string;
}>;

export type AmendmentMapperError =
  | AmendmentMapperInvalidId
  | AmendmentMapperInvalidContractId
  | AmendmentMapperInvalidStatus
  | AmendmentMapperInvalidKind
  | AmendmentMapperInvalidMoney
  | AmendmentMapperInvalidDate
  | AmendmentMapperInvalidDocumentId
  | AmendmentMapperInvalidUserRef
  | AmendmentMapperImpossibleShape;

export const amendmentMapperInvalidId = (attemptedValue: string): AmendmentMapperInvalidId => ({
  tag: 'AmendmentMapperInvalidId',
  attemptedValue,
});

export const amendmentMapperInvalidContractId = (
  attemptedValue: string,
): AmendmentMapperInvalidContractId => ({
  tag: 'AmendmentMapperInvalidContractId',
  attemptedValue,
});

export const amendmentMapperInvalidStatus = (
  attemptedValue: string,
): AmendmentMapperInvalidStatus => ({
  tag: 'AmendmentMapperInvalidStatus',
  attemptedValue,
});

export const amendmentMapperInvalidKind = (attemptedValue: string): AmendmentMapperInvalidKind => ({
  tag: 'AmendmentMapperInvalidKind',
  attemptedValue,
});

export const amendmentMapperInvalidMoney = (
  attemptedCents: number,
): AmendmentMapperInvalidMoney => ({
  tag: 'AmendmentMapperInvalidMoney',
  attemptedCents,
});

export const amendmentMapperInvalidDate = (
  field: string,
  reason: PlainDate.PlainDateFromDateError,
): AmendmentMapperInvalidDate => ({
  tag: 'AmendmentMapperInvalidDate',
  field,
  reason,
});

export const amendmentMapperInvalidDocumentId = (
  attemptedValue: string,
): AmendmentMapperInvalidDocumentId => ({
  tag: 'AmendmentMapperInvalidDocumentId',
  attemptedValue,
});

export const amendmentMapperInvalidUserRef = (
  attemptedValue: string,
): AmendmentMapperInvalidUserRef => ({
  tag: 'AmendmentMapperInvalidUserRef',
  attemptedValue,
});

export const amendmentMapperImpossibleShape = (reason: string): AmendmentMapperImpossibleShape => ({
  tag: 'AmendmentMapperImpossibleShape',
  reason,
});

const KINDS: readonly AmendmentKind[] = ['Addition', 'Suppression', 'TermChange', 'Misc'];
const STATUSES: readonly AmendmentStatus[] = ['Pending', 'Homologated'];

const isKind = (v: string): v is AmendmentKind => (KINDS as readonly string[]).includes(v);
const isStatus = (v: string): v is AmendmentStatus => (STATUSES as readonly string[]).includes(v);

export const amendmentToInsert = (a: Amendment): AmendmentInsert => {
  const base = {
    id: a.id as unknown as string,
    contractId: a.contractId as unknown as string,
    amendmentNumber: a.amendmentNumber,
    description: a.description,
    createdAt: a.createdAt,
    kind: a.kind,
    status: a.status,
    signedDocumentRef:
      a.signedDocumentRef === null ? null : (a.signedDocumentRef as unknown as string),
    signedAt: a.signedDocumentRef === null ? null : a.signedAt,
    homologatedAt: a.homologatedAt,
    homologatedBy: a.homologatedBy === null ? null : (a.homologatedBy as unknown as string),
  };
  switch (a.kind) {
    case 'Addition':
    case 'Suppression':
      return { ...base, impactValueCents: a.impactValue.cents, newEndDate: null };
    case 'TermChange':
      return {
        ...base,
        impactValueCents: null,
        newEndDate: new Date(Date.UTC(a.newEndDate.year, a.newEndDate.month - 1, a.newEndDate.day)),
      };
    case 'Misc':
      return { ...base, impactValueCents: null, newEndDate: null };
    default: {
      const _exhaustive: never = a;
      return _exhaustive;
    }
  }
};

type VariantPart =
  | Readonly<{ kind: 'Addition'; impactValue: NonZeroMoney }>
  | Readonly<{ kind: 'Suppression'; impactValue: NonZeroMoney }>
  | Readonly<{ kind: 'TermChange'; newEndDate: PlainDate.PlainDate }>
  | Readonly<{ kind: 'Misc' }>;

type CoreBase = Readonly<{
  id: AmendmentIdType;
  contractId: ContractIdType;
  amendmentNumber: string;
  description: string;
  createdAt: Date;
}>;

/**
 * Lê a parte variant do row (eixo kind — independente do status, DON'T C§26).
 * Extrai como função helper para evitar `let variantPart` não-inicializado.
 * Recebe `kind: AmendmentKind` (já validado pelo caller via `isKind`) para que
 * o switch exhaustive funcione — `AmendmentRow.kind` é `string`, não `AmendmentKind`.
 */
const variantFromRow = (
  kind: AmendmentKind,
  impactValueCents: number | null,
  newEndDate: Date | null,
): Result<VariantPart, AmendmentMapperError> => {
  switch (kind) {
    case 'Addition':
    case 'Suppression': {
      if (impactValueCents === null)
        return err(amendmentMapperImpossibleShape('missing-impact-value-for-addition-suppression'));
      const m = moneyFromCents(impactValueCents);
      if (!m.ok) return err(amendmentMapperInvalidMoney(impactValueCents));
      const nonZero = NonZeroMoneyNS.from(m.value);
      if (!nonZero.ok)
        return err(amendmentMapperImpossibleShape('impact-value-zero-for-addition-suppression'));
      return ok({ kind, impactValue: nonZero.value });
    }
    case 'TermChange': {
      if (newEndDate === null)
        return err(amendmentMapperImpossibleShape('missing-new-end-date-for-term-change'));
      const parsed = PlainDate.fromDate(newEndDate);
      if (!parsed.ok) return err(amendmentMapperInvalidDate('newEndDate', parsed.error));
      return ok({ kind: 'TermChange' as const, newEndDate: parsed.value });
    }
    case 'Misc':
      return ok({ kind: 'Misc' as const });
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
};

export const amendmentFromRow = (
  row: Readonly<AmendmentRow>,
): Result<Amendment, AmendmentMapperError> => {
  const idR = AmendmentId.rehydrate(row.id);
  if (!idR.ok) return err(amendmentMapperInvalidId(row.id));
  const contractIdR = ContractId.rehydrate(row.contractId);
  if (!contractIdR.ok) return err(amendmentMapperInvalidContractId(row.contractId));
  if (!isKind(row.kind)) return err(amendmentMapperInvalidKind(row.kind));
  if (!isStatus(row.status)) return err(amendmentMapperInvalidStatus(row.status));

  const coreBase: CoreBase = {
    id: idR.value,
    contractId: contractIdR.value,
    amendmentNumber: row.amendmentNumber,
    description: row.description,
    createdAt: row.createdAt,
  };

  const variantR = variantFromRow(row.kind as AmendmentKind, row.impactValueCents, row.newEndDate);
  if (!variantR.ok) return variantR;
  const variantPart = variantR.value;

  switch (row.status) {
    case 'Pending': {
      if (row.homologatedAt !== null || row.homologatedBy !== null) {
        return err(amendmentMapperImpossibleShape('pending-with-homologated-fields-populated'));
      }
      if (row.signedDocumentRef === null) {
        if (row.signedAt !== null) {
          return err(amendmentMapperImpossibleShape('pending-without-document-with-signed-at'));
        }
        return ok({
          ...coreBase,
          ...variantPart,
          status: 'Pending' as const,
          signedDocumentRef: null,
          homologatedAt: null,
          homologatedBy: null,
        } as unknown as PendingWithoutDocumentAmendment);
      }
      const docR = DocumentId.rehydrate(row.signedDocumentRef);
      if (!docR.ok) return err(amendmentMapperInvalidDocumentId(row.signedDocumentRef));
      if (row.signedAt === null) {
        return err(amendmentMapperImpossibleShape('pending-with-document-missing-signed-at'));
      }
      return ok({
        ...coreBase,
        ...variantPart,
        status: 'Pending' as const,
        signedDocumentRef: docR.value,
        signedAt: row.signedAt,
        homologatedAt: null,
        homologatedBy: null,
      } as unknown as PendingWithDocumentAmendment);
    }
    case 'Homologated': {
      if (
        row.signedDocumentRef === null ||
        row.homologatedAt === null ||
        row.homologatedBy === null ||
        row.signedAt === null
      ) {
        return err(amendmentMapperImpossibleShape('homologated-with-terminal-fields-missing'));
      }
      const docR = DocumentId.rehydrate(row.signedDocumentRef);
      if (!docR.ok) return err(amendmentMapperInvalidDocumentId(row.signedDocumentRef));
      const userR = UserRef.rehydrate(row.homologatedBy);
      if (!userR.ok) return err(amendmentMapperInvalidUserRef(row.homologatedBy));
      return ok({
        ...coreBase,
        ...variantPart,
        status: 'Homologated' as const,
        signedDocumentRef: docR.value,
        signedAt: row.signedAt,
        homologatedAt: row.homologatedAt,
        homologatedBy: userR.value,
      } as unknown as HomologatedAmendment);
    }
    default: {
      const _exhaustive: never = row.status;
      return _exhaustive;
    }
  }
};
