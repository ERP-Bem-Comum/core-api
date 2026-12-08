import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';
import * as AmendmentId from '../../domain/shared/amendment-id.ts';
import * as ContractId from '../../domain/shared/contract-id.ts';
import type { ContractIdError } from '../../domain/shared/contract-id.ts';
import * as Money from '#src/shared/kernel/money.ts';
import type { MoneyError } from '#src/shared/kernel/money.ts';
import * as NonZeroMoney from '#src/shared/kernel/non-zero-money.ts';
import * as PlainDate from '#src/shared/kernel/plain-date.ts';
import { Amendment } from '../../domain/amendment/amendment.ts';
import { Contract } from '../../domain/contract/contract.ts';
import type { ContractNotActive } from '../../domain/contract/errors.ts';
import type {
  PendingWithoutDocumentAmendment,
  CreateAmendmentInput,
} from '../../domain/amendment/types.ts';
import type { AmendmentEvent } from '../../domain/amendment/events.ts';
import * as AmendmentErrors from '../../domain/amendment/errors.ts';
import type { AmendmentError } from '../../domain/amendment/errors.ts';
import type {
  ContractRepository,
  ContractRepositoryError,
} from '../../domain/contract/repository.ts';
import type {
  AmendmentRepository,
  AmendmentRepositoryError,
} from '../../domain/amendment/repository.ts';

type CommonFields = Readonly<{
  contractId: string;
  description: string;
}>;

export type CreateAmendmentCommand = CommonFields &
  Readonly<
    | { kind: 'Addition'; impactValueCents: number }
    | { kind: 'Suppression'; impactValueCents: number }
    | { kind: 'TermChange'; newEndDate: string }
    | { kind: 'Misc' }
  >;

export type CreateAmendmentError =
  | ContractIdError
  | 'contract-not-found'
  | 'create-amendment-invalid-new-end-date'
  | 'create-amendment-term-change-not-extending'
  | 'create-amendment-cannot-extend-indefinite'
  | 'amendment-suppression-exceeds-current-value'
  | MoneyError
  | AmendmentError
  | ContractNotActive
  | ContractRepositoryError
  | AmendmentRepositoryError;

export type CreateAmendmentOutput = Readonly<{
  amendment: PendingWithoutDocumentAmendment;
  event: AmendmentEvent;
}>;

type Deps = Readonly<{
  contractRepo: ContractRepository;
  amendmentRepo: AmendmentRepository;
  clock: Clock;
}>;

const buildDomainInput = (
  cmd: CreateAmendmentCommand,
  contractId: ContractId.ContractId,
  amendmentNumber: string,
  createdAt: Date,
): Result<CreateAmendmentInput, CreateAmendmentError> => {
  const baseFields = {
    id: AmendmentId.generate(),
    contractId,
    amendmentNumber,
    description: cmd.description,
    createdAt,
  };

  switch (cmd.kind) {
    case 'Addition':
    case 'Suppression': {
      const money = Money.fromCents(cmd.impactValueCents);
      if (!money.ok) return money;
      const nonZero = NonZeroMoney.from(money.value);
      if (!nonZero.ok) return err(AmendmentErrors.amendmentImpactValueZero());
      return ok({ ...baseFields, kind: cmd.kind, impactValue: nonZero.value });
    }
    case 'TermChange': {
      const newEnd = PlainDate.from(cmd.newEndDate);
      if (!newEnd.ok) {
        return err('create-amendment-invalid-new-end-date');
      }
      return ok({ ...baseFields, kind: 'TermChange', newEndDate: newEnd.value });
    }
    case 'Misc':
      return ok({ ...baseFields, kind: 'Misc' });
  }
};

export const createAmendment =
  (deps: Deps) =>
  async (
    cmd: CreateAmendmentCommand,
  ): Promise<Result<CreateAmendmentOutput, CreateAmendmentError>> => {
    const contractIdResult = ContractId.rehydrate(cmd.contractId);
    if (!contractIdResult.ok) return contractIdResult;

    const contractLoad = await deps.contractRepo.findById(contractIdResult.value);
    if (!contractLoad.ok) return contractLoad;
    if (contractLoad.value === null) return err('contract-not-found');

    const active = Contract.parseActive(contractLoad.value);
    if (!active.ok) return active;

    const now = deps.clock.now();
    const number = await deps.amendmentRepo.nextAmendmentNumber(
      contractIdResult.value,
      now.getFullYear(),
    );
    if (!number.ok) return number;

    const domainInput = buildDomainInput(cmd, contractIdResult.value, number.value, now);
    if (!domainInput.ok) return domainInput;

    if (domainInput.value.kind === 'TermChange') {
      const currentPeriod = active.value.currentPeriod;
      if (currentPeriod.kind === 'Indefinite') {
        return err('create-amendment-cannot-extend-indefinite');
      }
      if (PlainDate.compare(domainInput.value.newEndDate, currentPeriod.end) <= 0) {
        return err('create-amendment-term-change-not-extending');
      }
    }

    if (
      domainInput.value.kind === 'Suppression' &&
      domainInput.value.impactValue.cents > active.value.currentValue.cents
    ) {
      return err('amendment-suppression-exceeds-current-value');
    }

    const created = Amendment.create(domainInput.value);
    if (!created.ok) return created;

    const saveResult = await deps.amendmentRepo.create(created.value.amendment, [
      created.value.event,
    ]);
    if (!saveResult.ok) return saveResult;

    return ok({
      amendment: created.value.amendment,
      event: created.value.event,
    });
  };
