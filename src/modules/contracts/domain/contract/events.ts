import type { AmendmentId, ContractId } from '../shared/ids.ts';
import type { Money } from '../../../../shared/kernel/money.ts';
import type { Period } from '../../../../shared/kernel/period.ts';

export type ContractEvent = Readonly<
  | { type: 'ContractCreated'; contractId: ContractId; occurredAt: Date }
  | { type: 'ContractActivated'; contractId: ContractId; occurredAt: Date }
  | { type: 'ContractCancelled'; contractId: ContractId; occurredAt: Date }
  | {
      type: 'ContractStateUpdated';
      contractId: ContractId;
      occurredAt: Date;
      amendmentId: AmendmentId;
      newCurrentValue: Money;
      newCurrentPeriod: Period;
    }
  | {
      type: 'ContractEnded';
      contractId: ContractId;
      occurredAt: Date;
      kind: 'Expired' | 'Terminated';
      terminationReason: string | null;
    }
>;
