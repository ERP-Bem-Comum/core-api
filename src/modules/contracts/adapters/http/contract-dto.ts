import * as PlainDate from '#src/shared/kernel/plain-date.ts';
import type { Period } from '#src/shared/kernel/period.ts';

import type { Contract } from '../../domain/contract/types.ts';
import type { ContractDetail } from '../../application/use-cases/get-contract-detail.ts';
import { amendmentToDto } from './amendment-dto.ts';
import { documentToDto } from './document-dto.ts';
import type { ContractorBlock } from './contractor-composition.ts';
import type { ProgramBlock } from './program-composition.ts';
import type { ContractDetailDto, ContractListItemDto } from './schemas.ts';

type PeriodDto =
  | Readonly<{ kind: 'Fixed'; start: string; end: string }>
  | Readonly<{ kind: 'Indefinite'; start: string }>;

const periodToDto = (p: Period): PeriodDto =>
  p.kind === 'Fixed'
    ? { kind: 'Fixed', start: PlainDate.toISOString(p.start), end: PlainDate.toISOString(p.end) }
    : { kind: 'Indefinite', start: PlainDate.toISOString(p.start) };

/**
 * `program` é o bloco composto na borda a partir de `programId` (espelha o
 * `contractor` do detalhe).
 */
export const contractToListItem = (
  c: Contract,
  program: ProgramBlock = null,
): ContractListItemDto => {
  const registration = {
    id: c.id,
    sequentialNumber: c.sequentialNumber,
    title: c.title,
    objective: c.objective,
    originalValue: { cents: c.originalValue.cents },
    originalPeriod: periodToDto(c.originalPeriod),
    classification: c.classification,
    programId: c.programId,
    budgetPlanId: c.budgetPlanId,
    categorizacao: c.categorizacao,
    centroDeCusto: c.centroDeCusto,
    costCenterRef: c.costCenterRef,
    categoryRef: c.categoryRef,
    subcategoryRef: c.subcategoryRef,
    program,
    contractorId: String(c.contractor.id),
    contractorType: c.contractor.type,
  };

  switch (c.status) {
    case 'Pending':
      return { ...registration, status: 'Pending' };
    case 'Cancelled':
      return { ...registration, status: 'Cancelled', endedAt: c.endedAt.toISOString() };
    case 'Active':
      return {
        ...registration,
        status: 'Active',
        signedAt: c.signedAt.toISOString(),
        currentValue: { cents: c.currentValue.cents },
        currentPeriod: periodToDto(c.currentPeriod),
      };
    case 'Expired':
      return {
        ...registration,
        status: 'Expired',
        signedAt: c.signedAt.toISOString(),
        currentValue: { cents: c.currentValue.cents },
        currentPeriod: periodToDto(c.currentPeriod),
        endedAt: c.endedAt.toISOString(),
      };
    case 'Terminated':
      return {
        ...registration,
        status: 'Terminated',
        signedAt: c.signedAt.toISOString(),
        currentValue: { cents: c.currentValue.cents },
        currentPeriod: periodToDto(c.currentPeriod),
        endedAt: c.endedAt.toISOString(),
        terminationReason: c.terminationReason,
      };
  }
};

/**
 * Mapper do read-model `ContractDetail` → DTO de detalhe enriquecido
 *.
 */
export const contractToDetailDto = (
  detail: ContractDetail,
  contractor: ContractorBlock,
  program: ProgramBlock = null,
): ContractDetailDto => {
  const amendments = [...detail.amendments]
    .sort((a, b) => a.amendmentNumber.localeCompare(b.amendmentNumber))
    .map(amendmentToDto);
  return {
    ...contractToListItem(detail.contract, program),
    contractor,
    observations: detail.contract.observations,
    email: detail.contract.email,
    telephone: detail.contract.telephone,
    amendments,
    documents: detail.documents.map(documentToDto),
  };
};
