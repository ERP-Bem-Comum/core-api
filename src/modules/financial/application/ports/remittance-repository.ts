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
  | 'remittance-payable-not-approved'
  | 'remittance-not-found';

export type RemittanceRepository = Readonly<{
  /**
   * Atualiza uma remessa já gravada, devolvendo os títulos a `Approved` quando ela está `Discarded`.
   *
   * @param remittance - a remessa no estado a gravar.
   * @param events - os eventos publicados na mesma transação.
   * @returns `remittance-not-found` quando o id nunca foi gravado, sem gravar nada.
   * @see tests/modules/financial/adapters/persistence/remittance-repository.in-memory.test.ts
   */
  save: (
    remittance: Remittance,
    events?: readonly RemittanceSaveEvent[],
  ) => Promise<Result<void, RemittanceSaveError>>;

  /**
   * Grava remessas novas, retendo os títulos delas, numa transação só.
   *
   * @param remittances - as remessas a criar, todas com id ainda não gravado.
   * @param events - os eventos publicados na mesma transação.
   * @param timeline - as entradas de trilha gravadas na mesma transação.
   * @returns `remittance-payables-already-held` ou `remittance-payable-not-approved` quando os títulos não estão livres.
   * @see tests/modules/financial/adapters/persistence/remittance-repository.in-memory.test.ts
   */
  createAll: (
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
