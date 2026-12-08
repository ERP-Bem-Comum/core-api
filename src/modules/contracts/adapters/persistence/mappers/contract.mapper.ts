import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type {
  Contract,
  PendingContract,
  ActiveContract,
  ExpiredContract,
  TerminatedContract,
  CancelledContract,
  ContractStatus,
} from '../../../domain/contract/types.ts';
import * as AmendmentId from '../../../domain/shared/amendment-id.ts';
import * as ContractId from '../../../domain/shared/contract-id.ts';
import * as ContractorRef from '../../../domain/shared/contractor.ts';
import type { AmendmentId as AmendmentIdType } from '../../../domain/shared/amendment-id.ts';
import { moneyFromCents } from './money.mapper.ts';
import {
  periodFromColumns,
  periodToColumns,
  type PeriodKindRaw,
  type PeriodMapperError,
} from './period.mapper.ts';
import type { PlainDateFromDateError } from '../../../../../shared/kernel/plain-date.ts';
import type { contracts as contractsTable } from '../schemas/mysql.ts';

export type ContractRow = typeof contractsTable.$inferSelect;
export type ContractInsert = typeof contractsTable.$inferInsert;

export type ContractMapperInvalidId = Readonly<{
  tag: 'ContractMapperInvalidId';
  attemptedValue: string;
}>;

export type ContractMapperInvalidStatus = Readonly<{
  tag: 'ContractMapperInvalidStatus';
  attemptedValue: string;
}>;

export type ContractMapperInvalidClassification = Readonly<{
  tag: 'ContractMapperInvalidClassification';
  attemptedValue: string;
}>;

export type ContractMapperInvalidMoney = Readonly<{
  tag: 'ContractMapperInvalidMoney';
  field: 'originalValueCents' | 'currentValueCents';
  attemptedCents: number;
}>;

export type ContractMapperInvalidPeriod = Readonly<{
  tag: 'ContractMapperInvalidPeriod';
  field: 'originalPeriod' | 'currentPeriod';
  reason: string;
}>;

export type ContractMapperInvalidDate = Readonly<{
  tag: 'ContractMapperInvalidDate';
  column: 'originalPeriodStart' | 'originalPeriodEnd' | 'currentPeriodStart' | 'currentPeriodEnd';
  reason: PlainDateFromDateError;
}>;

export type ContractMapperInvalidAmendmentId = Readonly<{
  tag: 'ContractMapperInvalidAmendmentId';
  attemptedValue: string;
}>;

export type ContractMapperInvalidEndedAt = Readonly<{
  tag: 'ContractMapperInvalidEndedAt';
  status: ContractStatus;
  endedAtPresent: boolean;
}>;

export type ContractMapperInvalidPendingShape = Readonly<{
  tag: 'ContractMapperInvalidPendingShape';
  status: ContractStatus;
  effectiveFieldsPresent: boolean;
}>;

export type ContractMapperInvalidContractor = Readonly<{
  tag: 'ContractMapperInvalidContractor';
  attemptedType: string;
  attemptedId: string;
}>;

export type ContractMapperError =
  | ContractMapperInvalidId
  | ContractMapperInvalidStatus
  | ContractMapperInvalidClassification
  | ContractMapperInvalidMoney
  | ContractMapperInvalidPeriod
  | ContractMapperInvalidDate
  | ContractMapperInvalidAmendmentId
  | ContractMapperInvalidEndedAt
  | ContractMapperInvalidPendingShape
  | ContractMapperInvalidContractor;

export const contractMapperInvalidId = (attemptedValue: string): ContractMapperInvalidId => ({
  tag: 'ContractMapperInvalidId',
  attemptedValue,
});

export const contractMapperInvalidStatus = (
  attemptedValue: string,
): ContractMapperInvalidStatus => ({
  tag: 'ContractMapperInvalidStatus',
  attemptedValue,
});

export const contractMapperInvalidClassification = (
  attemptedValue: string,
): ContractMapperInvalidClassification => ({
  tag: 'ContractMapperInvalidClassification',
  attemptedValue,
});

export const contractMapperInvalidMoney = (
  field: 'originalValueCents' | 'currentValueCents',
  attemptedCents: number,
): ContractMapperInvalidMoney => ({
  tag: 'ContractMapperInvalidMoney',
  field,
  attemptedCents,
});

export const contractMapperInvalidPeriod = (
  field: 'originalPeriod' | 'currentPeriod',
  reason: string,
): ContractMapperInvalidPeriod => ({
  tag: 'ContractMapperInvalidPeriod',
  field,
  reason,
});

export const contractMapperInvalidAmendmentId = (
  attemptedValue: string,
): ContractMapperInvalidAmendmentId => ({
  tag: 'ContractMapperInvalidAmendmentId',
  attemptedValue,
});

export const contractMapperInvalidEndedAt = (
  status: ContractStatus,
  endedAtPresent: boolean,
): ContractMapperInvalidEndedAt => ({
  tag: 'ContractMapperInvalidEndedAt',
  status,
  endedAtPresent,
});

export const contractMapperInvalidPendingShape = (
  status: ContractStatus,
  effectiveFieldsPresent: boolean,
): ContractMapperInvalidPendingShape => ({
  tag: 'ContractMapperInvalidPendingShape',
  status,
  effectiveFieldsPresent,
});

export const contractMapperInvalidContractor = (
  attemptedType: string,
  attemptedId: string,
): ContractMapperInvalidContractor => ({
  tag: 'ContractMapperInvalidContractor',
  attemptedType,
  attemptedId,
});

const KNOWN_STATUSES = ['Pending', 'Active', 'Expired', 'Terminated', 'Cancelled'] as const;
const isStatus = (v: string): v is (typeof KNOWN_STATUSES)[number] =>
  (KNOWN_STATUSES as readonly string[]).includes(v);

const isPeriodKind = (v: string): v is PeriodKindRaw => v === 'Fixed' || v === 'Indefinite';

const periodMapperErrorToContract = (
  field: 'originalPeriod' | 'currentPeriod',
  e: PeriodMapperError,
): ContractMapperInvalidPeriod | ContractMapperInvalidDate => {
  if (typeof e === 'string') return contractMapperInvalidPeriod(field, e);
  if (e.tag === 'PeriodMapperInvalidDate') {
    return {
      tag: 'ContractMapperInvalidDate',
      column: `${field}${e.column === 'start' ? 'Start' : 'End'}`,
      reason: e.reason,
    };
  }
  return contractMapperInvalidPeriod(field, e.tag);
};

export const contractToInsert = (
  c: Contract,
): { row: ContractInsert; homologatedAmendmentIds: readonly string[] } => {
  const orig = periodToColumns(c.originalPeriod);

  if (c.status === 'Pending' || c.status === 'Cancelled') {
    return {
      row: {
        id: c.id as unknown as string,
        sequentialNumber: c.sequentialNumber,
        title: c.title,
        objective: c.objective,
        signedAt: null,
        originalValueCents: c.originalValue.cents,
        originalPeriodKind: orig.kind,
        originalPeriodStart: orig.start,
        originalPeriodEnd: orig.end,
        currentValueCents: null,
        currentPeriodKind: null,
        currentPeriodStart: null,
        currentPeriodEnd: null,
        status: c.status,
        endedAt: c.status === 'Cancelled' ? c.endedAt : null,
        contractorType: c.contractor.type,
        contractorId: c.contractor.id as unknown as string,
        classification: c.classification,
        programId: c.programId,
        budgetPlanId: c.budgetPlanId,
        categorizacao: c.categorizacao,
        centroDeCusto: c.centroDeCusto,
        costCenterRef: c.costCenterRef,
        categoryRef: c.categoryRef,
        subcategoryRef: c.subcategoryRef,
        observations: c.observations,
        email: c.email,
        telephone: c.telephone,
      },
      homologatedAmendmentIds: [],
    };
  }

  const curr = periodToColumns(c.currentPeriod);
  return {
    row: {
      id: c.id as unknown as string,
      sequentialNumber: c.sequentialNumber,
      title: c.title,
      objective: c.objective,
      signedAt: c.signedAt,
      originalValueCents: c.originalValue.cents,
      originalPeriodKind: orig.kind,
      originalPeriodStart: orig.start,
      originalPeriodEnd: orig.end,
      currentValueCents: c.currentValue.cents,
      currentPeriodKind: curr.kind,
      currentPeriodStart: curr.start,
      currentPeriodEnd: curr.end,
      status: c.status,
      endedAt: c.status === 'Active' ? null : c.endedAt,
      terminationReason: c.status === 'Terminated' ? c.terminationReason : null,
      contractorType: c.contractor.type,
      contractorId: c.contractor.id as unknown as string,
      classification: c.classification,
      programId: c.programId,
      budgetPlanId: c.budgetPlanId,
      categorizacao: c.categorizacao,
      centroDeCusto: c.centroDeCusto,
      costCenterRef: c.costCenterRef,
      categoryRef: c.categoryRef,
      subcategoryRef: c.subcategoryRef,
      observations: c.observations,
      email: c.email,
      telephone: c.telephone,
    },
    homologatedAmendmentIds: c.homologatedAmendmentIds.map((id) => id as unknown as string),
  };
};

export const contractFromRow = (
  row: Readonly<ContractRow>,
  homologatedAmendmentIdsRaw: readonly string[],
): Result<Contract, ContractMapperError> => {
  const idR = ContractId.rehydrate(row.id);
  if (!idR.ok) return err(contractMapperInvalidId(row.id));

  if (!isStatus(row.status)) return err(contractMapperInvalidStatus(row.status));
  if (!isPeriodKind(row.originalPeriodKind))
    return err(contractMapperInvalidPeriod('originalPeriod', 'invalid-kind'));

  const origValue = moneyFromCents(row.originalValueCents);
  if (!origValue.ok)
    return err(contractMapperInvalidMoney('originalValueCents', row.originalValueCents));

  const origPeriod = periodFromColumns({
    kind: row.originalPeriodKind,
    start: row.originalPeriodStart,
    end: row.originalPeriodEnd,
  });
  if (!origPeriod.ok) return err(periodMapperErrorToContract('originalPeriod', origPeriod.error));

  const contractorR = ContractorRef.make(row.contractorType, row.contractorId);
  if (!contractorR.ok)
    return err(contractMapperInvalidContractor(row.contractorType, row.contractorId));

  if (row.classification !== 'CT' && row.classification !== 'OS') {
    return err(contractMapperInvalidClassification(row.classification));
  }

  const registration = {
    id: idR.value,
    sequentialNumber: row.sequentialNumber,
    title: row.title,
    objective: row.objective,
    originalValue: origValue.value,
    originalPeriod: origPeriod.value,
    contractor: contractorR.value,
    classification: row.classification,
    programId: row.programId,
    budgetPlanId: row.budgetPlanId,
    categorizacao: row.categorizacao,
    centroDeCusto: row.centroDeCusto,
    costCenterRef: row.costCenterRef,
    categoryRef: row.categoryRef,
    subcategoryRef: row.subcategoryRef,
    observations: row.observations,
    email: row.email,
    telephone: row.telephone,
  } as const;

  if (row.status === 'Pending') {
    if (row.signedAt !== null || row.currentValueCents !== null || row.currentPeriodKind !== null) {
      return err(contractMapperInvalidPendingShape('Pending', true));
    }
    const pending: PendingContract = { ...registration, status: 'Pending' };
    return ok(pending);
  }

  if (row.status === 'Cancelled') {
    if (row.signedAt !== null || row.currentValueCents !== null || row.currentPeriodKind !== null) {
      return err(contractMapperInvalidPendingShape('Cancelled', true));
    }
    if (row.endedAt === null) return err(contractMapperInvalidEndedAt('Cancelled', false));
    const cancelled: CancelledContract = {
      ...registration,
      status: 'Cancelled',
      endedAt: row.endedAt,
    };
    return ok(cancelled);
  }

  if (
    row.signedAt === null ||
    row.currentValueCents === null ||
    row.currentPeriodKind === null ||
    row.currentPeriodStart === null
  ) {
    return err(contractMapperInvalidPendingShape(row.status, false));
  }
  if (!isPeriodKind(row.currentPeriodKind))
    return err(contractMapperInvalidPeriod('currentPeriod', 'invalid-kind'));
  const currValue = moneyFromCents(row.currentValueCents);
  if (!currValue.ok)
    return err(contractMapperInvalidMoney('currentValueCents', row.currentValueCents));
  const currPeriod = periodFromColumns({
    kind: row.currentPeriodKind,
    start: row.currentPeriodStart,
    end: row.currentPeriodEnd,
  });
  if (!currPeriod.ok) return err(periodMapperErrorToContract('currentPeriod', currPeriod.error));

  const homologatedIds: AmendmentIdType[] = [];
  for (const raw of homologatedAmendmentIdsRaw) {
    const r = AmendmentId.rehydrate(raw);
    if (!r.ok) return err(contractMapperInvalidAmendmentId(raw));
    homologatedIds.push(r.value);
  }

  const core = {
    ...registration,
    signedAt: row.signedAt,
    currentValue: currValue.value,
    currentPeriod: currPeriod.value,
    homologatedAmendmentIds: homologatedIds,
  } as const;

  switch (row.status) {
    case 'Active': {
      if (row.endedAt !== null) return err(contractMapperInvalidEndedAt('Active', true));
      const contract: ActiveContract = { ...core, status: 'Active' };
      return ok(contract);
    }
    case 'Expired': {
      if (row.endedAt === null) return err(contractMapperInvalidEndedAt('Expired', false));
      const contract: ExpiredContract = { ...core, status: 'Expired', endedAt: row.endedAt };
      return ok(contract);
    }
    case 'Terminated': {
      if (row.endedAt === null) return err(contractMapperInvalidEndedAt('Terminated', false));
      const contract: TerminatedContract = {
        ...core,
        status: 'Terminated',
        endedAt: row.endedAt,
        terminationReason: row.terminationReason ?? null,
      };
      return ok(contract);
    }
  }
};
