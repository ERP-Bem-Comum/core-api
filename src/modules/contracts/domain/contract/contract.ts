import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { isValidDate } from '../../../../shared/utils/date.ts';
import { isBlank } from '../../../../shared/utils/string.ts';
import * as Money from '../../../../shared/kernel/money.ts';
import * as Period from '../../../../shared/kernel/period.ts';
import * as PlainDate from '../../../../shared/kernel/plain-date.ts';
import type {
  Contract as ContractEntity,
  ActiveContract,
  PendingContract,
  ExpiredContract,
  TerminatedContract,
  CancelledContract,
  ContractAdjustment,
  ContractClassification,
  ContractRegistrationMetaInput,
  CreateContractInput,
  CreatePendingContractInput,
} from './types.ts';
import { immutable } from '../../../../shared/primitives/immutable.ts';
import type { ContractEvent } from './events.ts';
import * as ContractError from './errors.ts';

const assertValidEventDate = (at: Date): Result<Date, ContractError.ContractInvalidEventDate> =>
  isValidDate(at) ? ok(at) : err(ContractError.contractInvalidEventDate());

const stateUpdatedEvent = (
  contract: ActiveContract,
  occurredAt: Date,
  amendmentId: ContractAdjustment['amendmentId'],
): ContractEvent => ({
  type: 'ContractStateUpdated',
  contractId: contract.id,
  occurredAt,
  amendmentId,
  newCurrentValue: contract.currentValue,
  newCurrentPeriod: contract.currentPeriod,
});

const SEQUENTIAL_NUMBER_FORMAT = /^\d{3,4}\/\d{4}$/;

/**
 * Validações de **cadastro** comuns a todo nascimento de contrato (`create` e `createPending`):
 * identificação textual.
 */
const validateRegistration = (
  input: Readonly<{ sequentialNumber: string; title: string; objective: string }>,
): Result<null, ContractError.ContractError> => {
  if (isBlank(input.sequentialNumber)) {
    return err(ContractError.contractSequentialNumberRequired());
  }
  if (!SEQUENTIAL_NUMBER_FORMAT.test(input.sequentialNumber)) {
    return err(ContractError.contractSequentialNumberInvalidFormat(input.sequentialNumber));
  }
  if (isBlank(input.title)) return err(ContractError.contractTitleRequired());
  if (isBlank(input.objective)) return err(ContractError.contractObjectiveRequired());
  return ok(null);
};

type ResolvedMeta = Readonly<{
  classification: ContractClassification;
  programId: string | null;
  budgetPlanId: string | null;
  categorizacao: string | null;
  centroDeCusto: string | null;
  costCenterRef: string | null;
  categoryRef: string | null;
  subcategoryRef: string | null;
}>;

const CONTRACT_CLASSIFICATIONS: readonly ContractClassification[] = ['CT', 'OS'];

const resolveMeta = (
  input: ContractRegistrationMetaInput,
): Result<ResolvedMeta, ContractError.ContractError> => {
  const classification = input.classification ?? 'CT';
  if (!CONTRACT_CLASSIFICATIONS.includes(classification)) {
    return err(ContractError.contractClassificationInvalid(String(input.classification)));
  }
  return ok({
    classification,
    programId: input.programId ?? null,
    budgetPlanId: input.budgetPlanId ?? null,
    categorizacao: input.categorizacao ?? null,
    centroDeCusto: input.centroDeCusto ?? null,
    costCenterRef: input.costCenterRef ?? null,
    categoryRef: input.categoryRef ?? null,
    subcategoryRef: input.subcategoryRef ?? null,
  });
};

/**
 * Cria um contrato no estado `Pending` — cadastrado sem documento assinado, sem
 * efetividade.
 */
const createPending = (
  input: CreatePendingContractInput,
): Result<{ contract: PendingContract; event: ContractEvent }, ContractError.ContractError> => {
  const reg = validateRegistration(input);
  if (!reg.ok) return reg;
  if (input.originalValue.cents === 0) return err(ContractError.contractOriginalValueZero());
  const meta = resolveMeta(input);
  if (!meta.ok) return meta;

  const contract: PendingContract = immutable({
    id: input.id,
    sequentialNumber: input.sequentialNumber,
    title: input.title,
    objective: input.objective,
    originalValue: input.originalValue,
    originalPeriod: input.originalPeriod,
    contractor: input.contractor,
    ...meta.value,
    observations: null,
    email: null,
    telephone: null,
    status: 'Pending' as const,
  });

  const event: ContractEvent = {
    type: 'ContractCreated',
    contractId: contract.id,
    occurredAt: input.createdAt,
  };

  return ok({ contract, event });
};

/** Transição `Pending → Active` — ativação por assinatura. */
const activate = (
  contract: PendingContract,
  signedAt: Date,
): Result<{ contract: ActiveContract; event: ContractEvent }, ContractError.ContractError> => {
  if (!isValidDate(signedAt)) return err(ContractError.contractInvalidSignedAt());

  const next: ActiveContract = immutable({
    ...contract,
    signedAt,
    currentValue: contract.originalValue,
    currentPeriod: contract.originalPeriod,
    status: 'Active' as const,
    homologatedAmendmentIds: [] as readonly never[],
  });

  const event: ContractEvent = {
    type: 'ContractActivated',
    contractId: contract.id,
    occurredAt: signedAt,
  };

  return ok({ contract: next, event });
};

/** Cria um novo contrato no estado `Active`. */
const create = (
  input: CreateContractInput,
): Result<{ contract: ActiveContract; event: ContractEvent }, ContractError.ContractError> => {
  const reg = validateRegistration(input);
  if (!reg.ok) return reg;
  if (!isValidDate(input.signedAt)) return err(ContractError.contractInvalidSignedAt());
  if (input.originalValue.cents === 0) return err(ContractError.contractOriginalValueZero());
  const meta = resolveMeta(input);
  if (!meta.ok) return meta;

  const contract: ActiveContract = immutable({
    id: input.id,
    sequentialNumber: input.sequentialNumber,
    title: input.title,
    objective: input.objective,
    signedAt: input.signedAt,
    originalValue: input.originalValue,
    originalPeriod: input.originalPeriod,
    contractor: input.contractor,
    ...meta.value,
    observations: null,
    email: null,
    telephone: null,
    currentValue: input.originalValue,
    currentPeriod: input.originalPeriod,
    status: 'Active' as const,
    homologatedAmendmentIds: [] as readonly never[],
  });

  const event: ContractEvent = {
    type: 'ContractCreated',
    contractId: contract.id,
    occurredAt: input.signedAt,
  };

  return ok({ contract, event });
};

/** Refinement constructor — substitui `assertActive` (DON'T D§19 + DON'T D§23). */
const parseActive = (
  contract: ContractEntity,
): Result<ActiveContract, ContractError.ContractNotActive> =>
  contract.status === 'Active'
    ? ok(contract)
    : err(ContractError.contractNotActive(contract.status));

/** Transição `Active → Expired` (DO D§20 — transição total sobre tipo refinado). */
const expire = (
  contract: ActiveContract,
  at: Date,
): Result<{ contract: ExpiredContract; event: ContractEvent }, ContractError.ContractError> => {
  const atDate = PlainDate.fromDate(at);
  if (!atDate.ok) return err(ContractError.contractInvalidEventDate());

  if (contract.currentPeriod.kind === 'Indefinite') {
    return err(ContractError.contractCannotExpireIndefinitePeriod());
  }

  if (!PlainDate.isAfter(atDate.value, contract.currentPeriod.end)) {
    return err(ContractError.contractCannotExpireYet(contract.currentPeriod.end, atDate.value));
  }

  const next: ExpiredContract = immutable({
    ...contract,
    status: 'Expired' as const,
    endedAt: at,
  });

  const event: ContractEvent = {
    type: 'ContractEnded',
    contractId: contract.id,
    occurredAt: at,
    kind: 'Expired',
    terminationReason: null,
  };

  return ok({ contract: next, event });
};

/** Transição `Active → Terminated` (DO D§20 — transição total sobre tipo refinado). */
const terminate = (
  contract: ActiveContract,
  at: Date,
  reason?: string,
): Result<{ contract: TerminatedContract; event: ContractEvent }, ContractError.ContractError> => {
  const atCheck = assertValidEventDate(at);
  if (!atCheck.ok) return atCheck;

  const terminationReason = reason !== undefined && reason.trim().length > 0 ? reason.trim() : null;

  const next: TerminatedContract = immutable({
    ...contract,
    status: 'Terminated' as const,
    endedAt: at,
    terminationReason,
  });

  const event: ContractEvent = {
    type: 'ContractEnded',
    contractId: contract.id,
    occurredAt: at,
    kind: 'Terminated',
    terminationReason,
  };

  return ok({ contract: next, event });
};

/** Refinement constructor para o estado `Pending` — espelha `parseActive`. */
const parsePending = (
  contract: ContractEntity,
): Result<PendingContract, ContractError.ContractNotPending> =>
  contract.status === 'Pending'
    ? ok(contract)
    : err(ContractError.contractNotPending(contract.status));

/** Transição `Pending → Cancelled`. */
const cancel = (
  contract: PendingContract,
  at: Date,
): Result<{ contract: CancelledContract; event: ContractEvent }, ContractError.ContractError> => {
  const atCheck = assertValidEventDate(at);
  if (!atCheck.ok) return atCheck;

  const next: CancelledContract = immutable({
    ...contract,
    status: 'Cancelled' as const,
    endedAt: at,
  });

  const event: ContractEvent = {
    type: 'ContractCancelled',
    contractId: contract.id,
    occurredAt: at,
  };

  return ok({ contract: next, event });
};

/** Aplica um ajuste homologado ao contrato — mantém o contrato `Active`. */
const applyHomologatedAdjustment = (
  contract: ActiveContract,
  adjustment: ContractAdjustment,
  at: Date,
): Result<{ contract: ActiveContract; event: ContractEvent }, ContractError.ContractError> => {
  const atCheck = assertValidEventDate(at);
  if (!atCheck.ok) return atCheck;

  if (contract.homologatedAmendmentIds.includes(adjustment.amendmentId)) {
    return err(ContractError.contractAmendmentAlreadyApplied(adjustment.amendmentId));
  }

  const nextIds = [...contract.homologatedAmendmentIds, adjustment.amendmentId] as const;

  switch (adjustment.kind) {
    case 'ValueIncrease': {
      const added = Money.add(contract.currentValue, adjustment.amount);
      if (!added.ok) {
        return err(
          ContractError.contractValueWouldExceedSafeInteger(
            contract.currentValue,
            adjustment.amount,
          ),
        );
      }
      const next: ActiveContract = immutable({
        ...contract,
        currentValue: added.value,
        homologatedAmendmentIds: nextIds,
      });
      return ok({ contract: next, event: stateUpdatedEvent(next, at, adjustment.amendmentId) });
    }
    case 'ValueDecrease': {
      const subtracted = Money.subtract(contract.currentValue, adjustment.amount);
      if (!subtracted.ok) {
        return err(
          ContractError.contractValueWouldGoNegative(contract.currentValue, adjustment.amount),
        );
      }
      const next: ActiveContract = immutable({
        ...contract,
        currentValue: subtracted.value,
        homologatedAmendmentIds: nextIds,
      });
      return ok({ contract: next, event: stateUpdatedEvent(next, at, adjustment.amendmentId) });
    }
    case 'PeriodExtension': {
      if (contract.currentPeriod.kind === 'Indefinite') {
        return err(ContractError.contractCannotExtendIndefinitePeriod());
      }
      if (PlainDate.compare(adjustment.newEnd, contract.currentPeriod.end) <= 0) {
        return err(
          ContractError.contractPeriodExtensionNotAfterCurrentEnd(
            contract.currentPeriod.end,
            adjustment.newEnd,
          ),
        );
      }
      const newPeriod = Period.create(contract.currentPeriod.start, adjustment.newEnd);
      if (!newPeriod.ok) {
        return err(
          ContractError.contractPeriodExtensionNotAfterCurrentEnd(
            contract.currentPeriod.end,
            adjustment.newEnd,
          ),
        );
      }
      const next: ActiveContract = immutable({
        ...contract,
        currentPeriod: newPeriod.value,
        homologatedAmendmentIds: nextIds,
      });
      return ok({ contract: next, event: stateUpdatedEvent(next, at, adjustment.amendmentId) });
    }
    case 'Acknowledgment': {
      const next: ActiveContract = immutable({
        ...contract,
        homologatedAmendmentIds: nextIds,
      });
      return ok({ contract: next, event: stateUpdatedEvent(next, at, adjustment.amendmentId) });
    }
  }
};

export const Contract = {
  create,
  createPending,
  activate,
  parseActive,
  parsePending,
  cancel,
  expire,
  terminate,
  applyHomologatedAdjustment,
};
