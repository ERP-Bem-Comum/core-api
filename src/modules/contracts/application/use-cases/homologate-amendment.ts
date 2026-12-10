import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';
import * as AmendmentId from '../../domain/shared/amendment-id.ts';
import type { AmendmentIdError } from '../../domain/shared/amendment-id.ts';
import * as ContractId from '../../domain/shared/contract-id.ts';
import type { ContractIdError } from '../../domain/shared/contract-id.ts';
import * as UserRef from '#src/shared/kernel/user-ref.ts';
import type { UserRefError } from '#src/shared/kernel/user-ref.ts';
import { Contract } from '../../domain/contract/contract.ts';
import type { ActiveContract, ContractAdjustment } from '../../domain/contract/types.ts';
import type { ContractError } from '../../domain/contract/errors.ts';
import { Amendment } from '../../domain/amendment/amendment.ts';
import type { Amendment as AmendmentEntity } from '../../domain/amendment/types.ts';
import type { AmendmentError } from '../../domain/amendment/errors.ts';
import type {
  ContractRepository,
  ContractRepositoryError,
} from '../../domain/contract/repository.ts';
import type {
  AmendmentRepository,
  AmendmentRepositoryError,
} from '../../domain/amendment/repository.ts';
import type { ContractsModuleEvent } from '../ports/event-bus.ts';

export type HomologateAmendmentCommand = Readonly<{
  amendmentId: string;
  contractId: string;
  homologatedBy: string;
}>;

export type HomologateAmendmentError =
  | AmendmentIdError
  | ContractIdError
  | UserRefError
  | AmendmentRepositoryError
  | ContractRepositoryError
  | AmendmentError
  | ContractError
  | 'amendment-not-found'
  | 'contract-not-found'
  | 'amendment-contract-mismatch'
  | 'amendment-retroactive-to-contract-start';

export type HomologateAmendmentOutput = Readonly<{
  contract: ActiveContract;
  amendment: AmendmentEntity;
  events: readonly ContractsModuleEvent[];
}>;

type Deps = Readonly<{
  contractRepo: ContractRepository;
  amendmentRepo: AmendmentRepository;
  clock: Clock;
}>;

export const toContractAdjustment = (amendment: AmendmentEntity): ContractAdjustment => {
  const amendmentId: AmendmentId.AmendmentId = amendment.id;
  switch (amendment.kind) {
    case 'Addition':
      return { kind: 'ValueIncrease', amount: amendment.impactValue, amendmentId };
    case 'Suppression':
      return { kind: 'ValueDecrease', amount: amendment.impactValue, amendmentId };
    case 'TermChange':
      return { kind: 'PeriodExtension', newEnd: amendment.newEndDate, amendmentId };
    case 'Misc':
      return { kind: 'Acknowledgment', amendmentId };
    default: {
      const _exhaustive: never = amendment;
      return _exhaustive;
    }
  }
};

export const homologateAmendment =
  (deps: Deps) =>
  async (
    cmd: HomologateAmendmentCommand,
  ): Promise<Result<HomologateAmendmentOutput, HomologateAmendmentError>> => {
    const amendmentIdResult = AmendmentId.rehydrate(cmd.amendmentId);
    if (!amendmentIdResult.ok) return amendmentIdResult;

    const contractIdResult = ContractId.rehydrate(cmd.contractId);
    if (!contractIdResult.ok) return contractIdResult;

    const userRefResult = UserRef.rehydrate(cmd.homologatedBy);
    if (!userRefResult.ok) return userRefResult;

    const amendmentLoad = await deps.amendmentRepo.findById(amendmentIdResult.value);
    if (!amendmentLoad.ok) return amendmentLoad;
    if (amendmentLoad.value === null) return err('amendment-not-found');
    const amendment = amendmentLoad.value;

    const contractLoad = await deps.contractRepo.findById(contractIdResult.value);
    if (!contractLoad.ok) return contractLoad;
    if (contractLoad.value === null) return err('contract-not-found');

    const activeContract = Contract.parseActive(contractLoad.value);
    if (!activeContract.ok) return activeContract;
    const contract = activeContract.value;

    if (amendment.contractId !== contract.id) {
      return err('amendment-contract-mismatch');
    }

    if (amendment.createdAt.getTime() < contract.signedAt.getTime()) {
      return err('amendment-retroactive-to-contract-start');
    }

    const pendingWithDoc = Amendment.parsePendingWithDocument(amendment);
    if (!pendingWithDoc.ok) return pendingWithDoc;

    const at = deps.clock.now();
    const homologated = Amendment.homologate(pendingWithDoc.value, userRefResult.value, at);
    if (!homologated.ok) return homologated;

    const adjustment = toContractAdjustment(homologated.value.amendment);
    const contractUpdated = Contract.applyHomologatedAdjustment(
      activeContract.value,
      adjustment,
      at,
    );
    if (!contractUpdated.ok) return contractUpdated;

    const saveAmendment = await deps.amendmentRepo.save(homologated.value.amendment, [
      homologated.value.event,
    ]);
    if (!saveAmendment.ok) return saveAmendment;

    const saveContract = await deps.contractRepo.save(contractUpdated.value.contract, [
      contractUpdated.value.event,
    ]);
    if (!saveContract.ok) return saveContract;

    const events: readonly ContractsModuleEvent[] = [
      homologated.value.event,
      contractUpdated.value.event,
    ];

    return ok({
      contract: contractUpdated.value.contract,
      amendment: homologated.value.amendment,
      events,
    });
  };
