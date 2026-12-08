import type { Cnpj } from '#src/shared/kernel/cnpj.ts';
import type { ActId } from './act-id.ts';

export type ActEvent = Readonly<
  | { type: 'ActRegistered'; actId: ActId; cnpj: Cnpj; occurredAt: Date }
  | { type: 'ActEdited'; actId: ActId; occurredAt: Date }
  | { type: 'ActDeactivated'; actId: ActId; occurredAt: Date }
  | { type: 'ActReactivated'; actId: ActId; occurredAt: Date }
>;
