import type { Result } from '../../../../shared/primitives/result.ts';
import type { Remittance } from '../../domain/remittance/types.ts';
import type { RemittanceEvent } from '../../domain/remittance/events.ts';
import type {
  PayableTransmitted,
  PayableTransmissionDiscarded,
} from '../../domain/document/events.ts';
import type { RemittanceId } from '../../domain/remittance/remittance-id.ts';
import type { FinancialTimelineEntry } from '../../domain/timeline/types.ts';

export type RemittanceRepositoryError = 'remittance-repository-unavailable';

export type RemittanceSaveEvent =
  | RemittanceEvent
  | PayableTransmitted
  | PayableTransmissionDiscarded;

export type HeldPayable = Readonly<{
  payableId: string;
  remittanceId: string;
  nsa: number;
}>;

export type RemittanceSaveError =
  | RemittanceRepositoryError
  | 'remittance-payables-already-held'
  | 'remittance-payable-not-approved';

export type RemittanceRepository = Readonly<{
  save: (
    remittance: Remittance,
    events?: readonly RemittanceSaveEvent[],
  ) => Promise<Result<void, RemittanceSaveError>>;

  saveAll: (
    remittances: readonly Remittance[],
    events?: readonly RemittanceSaveEvent[],
    timeline?: readonly FinancialTimelineEntry[],
  ) => Promise<Result<void, RemittanceSaveError>>;
  findById: (id: RemittanceId) => Promise<Result<Remittance | null, RemittanceRepositoryError>>;
  findByFileName: (
    fileName: string,
  ) => Promise<Result<Remittance | null, RemittanceRepositoryError>>;

  findHeldPayables: (
    payableIds: readonly string[],
  ) => Promise<Result<readonly HeldPayable[], RemittanceRepositoryError>>;

  listByStatus: (
    status: Remittance['status'],
  ) => Promise<Result<readonly Remittance[], RemittanceRepositoryError>>;

  listPaged: (
    pagination: Readonly<{ limit: number; offset: number }>,
  ) => Promise<
    Result<Readonly<{ items: readonly Remittance[]; total: number }>, RemittanceRepositoryError>
  >;
}>;
