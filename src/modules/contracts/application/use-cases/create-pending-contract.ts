import type { Result } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';
import * as ContractId from '../../domain/shared/contract-id.ts';
import * as ContractorRef from '../../domain/shared/contractor.ts';
import {
  parseOriginalValueAndPeriod,
  type ContractInputParseError,
} from './contract-input-parse.ts';
import { Contract } from '../../domain/contract/contract.ts';
import type { PendingContract, ContractClassification } from '../../domain/contract/types.ts';
import type { ContractEvent } from '../../domain/contract/events.ts';
import type { ContractError } from '../../domain/contract/errors.ts';
import type { ContractRepository } from '../../domain/contract/repository.ts';
import {
  createWithSequentialNumber,
  type SequentialNumberError,
} from './sequential-number-input.ts';

export type CreatePendingContractCommand = Readonly<{
  sequentialNumber?: string;
  title: string;
  objective: string;
  originalValueCents: number;
  periodStart: string;
  periodEnd: string | null;
  contractorType: string;
  contractorId: string;
  classification?: ContractClassification;
  programId?: string | null;
  budgetPlanId?: string | null;
  categorizacao?: string | null;
  centroDeCusto?: string | null;
  costCenterRef?: string | null;
  categoryRef?: string | null;
  subcategoryRef?: string | null;
}>;

export type CreatePendingContractError =
  | ContractInputParseError
  | ContractorRef.ContractorRefError
  | ContractError
  | SequentialNumberError;

export type CreatePendingContractOutput = Readonly<{
  contract: PendingContract;
  event: ContractEvent;
}>;

type Deps = Readonly<{
  contractRepo: ContractRepository;
  clock: Clock;
}>;

export const createPendingContract =
  (deps: Deps) =>
  async (
    cmd: CreatePendingContractCommand,
  ): Promise<Result<CreatePendingContractOutput, CreatePendingContractError>> => {
    const parsed = parseOriginalValueAndPeriod({
      originalValueCents: cmd.originalValueCents,
      periodStart: cmd.periodStart,
      periodEnd: cmd.periodEnd,
    });
    if (!parsed.ok) return parsed;

    const contractor = ContractorRef.make(cmd.contractorType, cmd.contractorId);
    if (!contractor.ok) return contractor;

    return createWithSequentialNumber(deps, cmd.sequentialNumber, (sequentialNumber) =>
      Contract.createPending({
        id: ContractId.generate(),
        sequentialNumber,
        title: cmd.title,
        objective: cmd.objective,
        originalValue: parsed.value.originalValue,
        originalPeriod: parsed.value.originalPeriod,
        contractor: contractor.value,
        createdAt: deps.clock.now(),
        ...(cmd.classification !== undefined ? { classification: cmd.classification } : {}),
        programId: cmd.programId ?? null,
        budgetPlanId: cmd.budgetPlanId ?? null,
        categorizacao: cmd.categorizacao ?? null,
        centroDeCusto: cmd.centroDeCusto ?? null,
        costCenterRef: cmd.costCenterRef ?? null,
        categoryRef: cmd.categoryRef ?? null,
        subcategoryRef: cmd.subcategoryRef ?? null,
      }),
    );
  };
