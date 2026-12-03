import type { RemittanceId } from './remittance-id.ts';
import { exhaustiveStringUnion } from '../../../../shared/primitives/exhaustive.ts';

export type RemittanceTransmitted = Readonly<{
  type: 'RemittanceTransmitted';
  remittanceId: RemittanceId;
  nsa: number;
  fileName: string;
  payableIds: readonly string[];
  settledAt: string;
  detail: string;
}>;

export type RemittanceFailed = Readonly<{
  type: 'RemittanceFailed';
  remittanceId: RemittanceId;
  nsa: number;
  fileName: string;
  payableIds: readonly string[];
  settledAt: string;
  detail: string;
}>;

export type RemittanceDiscarded = Readonly<{
  type: 'RemittanceDiscarded';
  remittanceId: RemittanceId;
  nsa: number;
  fileName: string;
  payableIds: readonly string[];
  settledAt: string;
  detail: string;
}>;

export type RemittanceEvent = RemittanceTransmitted | RemittanceFailed | RemittanceDiscarded;

/**
 * Fonte única dos literais de `RemittanceEvent['type']` (anti-drift), no mesmo molde de
 * `DOCUMENT_EVENT_TYPES`. `exhaustiveStringUnion` força cobertura EXATA em tempo de compilação:
 * acrescentar um membro à union sem listá-lo aqui QUEBRA `pnpm run typecheck`.
 */
export const REMITTANCE_EVENT_TYPES = exhaustiveStringUnion<RemittanceEvent['type']>()([
  'RemittanceTransmitted',
  'RemittanceFailed',
  'RemittanceDiscarded',
] as const);
