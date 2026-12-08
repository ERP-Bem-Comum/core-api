import { toCsv } from '#src/shared/utils/csv.ts';
import type { Contract } from '../../domain/contract/types.ts';
import { contractToListItem } from './contract-dto.ts';
import type { ContractListItemDto } from './schemas.ts';

const HEADER: readonly string[] = [
  'id',
  'sequentialNumber',
  'title',
  'objective',
  'status',
  'originalValueCents',
  'originalPeriodStart',
  'originalPeriodEnd',
  'signedAt',
  'currentValueCents',
  'currentPeriodStart',
  'currentPeriodEnd',
  'endedAt',
  'classification',
  'programId',
  'budgetPlanId',
  'categorizacao',
  'centroDeCusto',
];

type PeriodDto = ContractListItemDto['originalPeriod'];
const periodEnd = (p: PeriodDto): string => (p.kind === 'Fixed' ? p.end : '');

const effectiveCells = (dto: ContractListItemDto): readonly string[] => {
  switch (dto.status) {
    case 'Pending':
      return ['', '', '', '', ''];
    case 'Cancelled':
      return ['', '', '', '', dto.endedAt];
    case 'Active':
      return [
        dto.signedAt,
        String(dto.currentValue.cents),
        dto.currentPeriod.start,
        periodEnd(dto.currentPeriod),
        '',
      ];
    case 'Expired':
    case 'Terminated':
      return [
        dto.signedAt,
        String(dto.currentValue.cents),
        dto.currentPeriod.start,
        periodEnd(dto.currentPeriod),
        dto.endedAt,
      ];
  }
};

const cellsFor = (dto: ContractListItemDto): readonly string[] => [
  dto.id,
  dto.sequentialNumber,
  dto.title,
  dto.objective,
  dto.status,
  String(dto.originalValue.cents),
  dto.originalPeriod.start,
  periodEnd(dto.originalPeriod),
  ...effectiveCells(dto),
  dto.classification,
  dto.programId ?? '',
  dto.budgetPlanId ?? '',
  dto.categorizacao ?? '',
  dto.centroDeCusto ?? '',
];

export const contractsToCsv = (contracts: readonly Contract[]): string =>
  toCsv(
    HEADER,
    contracts.map((c) => cellsFor(contractToListItem(c))),
  );
