import type { AmendmentId, ContractId } from '../shared/ids.ts';
import type { ContractorRef } from '../shared/contractor.ts';
import type { Money } from '../../../../shared/kernel/money.ts';
import type { Period } from '../../../../shared/kernel/period.ts';
import type { PlainDate } from '../../../../shared/kernel/plain-date.ts';
import { immutable } from '../../../../shared/primitives/immutable.ts';

/** Classificação do contrato: Contrato (CT) × Ordem de Serviço (OS). */
export type ContractClassification = 'CT' | 'OS';

type ContractRegistration = Readonly<{
  id: ContractId;
  sequentialNumber: string;
  title: string;
  objective: string;
  originalValue: Money;
  originalPeriod: Period;
  contractor: ContractorRef;
  classification: ContractClassification;
  programId: string | null;
  budgetPlanId: string | null;
  categorizacao: string | null;
  centroDeCusto: string | null;
  costCenterRef: string | null;
  categoryRef: string | null;
  subcategoryRef: string | null;
  observations: string | null;
  email: string | null;
  telephone: string | null;
}>;

/** Núcleo dos estados COM vigência efetiva (`Active`/`Expired`/`Terminated`). */
type EffectiveContractCore = ContractRegistration &
  Readonly<{
    signedAt: Date;
    currentValue: Money;
    currentPeriod: Period;
    homologatedAmendmentIds: readonly AmendmentId[];
  }>;

/** Tipo refinado: contrato `Pendente` (estado inicial sem documento assinado). */
export type PendingContract = ContractRegistration & Readonly<{ status: 'Pending' }>;

/** Tipo refinado: contrato em vigor. */
export type ActiveContract = EffectiveContractCore & Readonly<{ status: 'Active' }>;

/** Tipo refinado: contrato expirado (estado terminal). */
export type ExpiredContract = EffectiveContractCore &
  Readonly<{ status: 'Expired'; endedAt: Date }>;

/** Tipo refinado: contrato terminado por motivo de negócio (estado terminal). */
export type TerminatedContract = EffectiveContractCore &
  Readonly<{
    status: 'Terminated';
    endedAt: Date;
    terminationReason: string | null;
  }>;

/** Tipo refinado: contrato `Cancelado`. */
export type CancelledContract = ContractRegistration &
  Readonly<{ status: 'Cancelled'; endedAt: Date }>;

/** Union discriminada do agregado `Contract` (o tipo público). */
export type Contract =
  | PendingContract
  | ActiveContract
  | ExpiredContract
  | TerminatedContract
  | CancelledContract;

/** Estados COM vigência efetiva — todos exceto `Pending`. */
export type EffectiveContract = ActiveContract | ExpiredContract | TerminatedContract;

/**
 * Status do agregado — derivado da union para compatibilidade com `errors.ts` (payload de
 * `ContractNotActive`) e formatters CLI.
 */
export type ContractStatus = Contract['status'];

/** Campos imutáveis após a criação do contrato. */
type ContractImmutableField =
  | 'id'
  | 'sequentialNumber'
  | 'signedAt'
  | 'originalValue'
  | 'originalPeriod'
  | 'contractor';

/** Patch parcial aceito por `updateContract`. */
export type ContractUpdate = Partial<Omit<EffectiveContractCore, ContractImmutableField>>;

/** Helper canônico de transição intra-variante (DO A§4 do master doc). */
export const updateContract = <T extends Contract>(prev: T, patch: ContractUpdate): T =>
  immutable({ ...prev, ...patch });

export type ContractAdjustment = Readonly<
  | { kind: 'ValueIncrease'; amount: Money; amendmentId: AmendmentId }
  | { kind: 'ValueDecrease'; amount: Money; amendmentId: AmendmentId }
  | { kind: 'PeriodExtension'; newEnd: PlainDate; amendmentId: AmendmentId }
  | { kind: 'Acknowledgment'; amendmentId: AmendmentId }
>;

/** Metadados de cadastro opcionais — comuns a `create` e `createPending`. */
export type ContractRegistrationMetaInput = Readonly<{
  classification?: ContractClassification;
  programId?: string | null;
  budgetPlanId?: string | null;
  categorizacao?: string | null;
  centroDeCusto?: string | null;
  costCenterRef?: string | null;
  categoryRef?: string | null;
  subcategoryRef?: string | null;
}>;

export type CreateContractInput = Readonly<{
  id: ContractId;
  sequentialNumber: string;
  title: string;
  objective: string;
  signedAt: Date;
  originalValue: Money;
  originalPeriod: Period;
  contractor: ContractorRef;
}> &
  ContractRegistrationMetaInput;

/** Input de criação de contrato `Pendente` — SEM `signedAt`. */
export type CreatePendingContractInput = Readonly<{
  id: ContractId;
  sequentialNumber: string;
  title: string;
  objective: string;
  originalValue: Money;
  originalPeriod: Period;
  contractor: ContractorRef;
  createdAt: Date;
}> &
  ContractRegistrationMetaInput;
