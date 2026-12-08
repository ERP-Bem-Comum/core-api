import type { Result } from '../../../../shared/primitives/result.ts';
import type { PayableId } from '../shared/payable-id.ts';
import type { DocumentEvent } from '../document/events.ts';
import type { FinancialTimelineEntry } from '../timeline/types.ts';

export type PayableRepositoryError =
  | 'payable-payment-conflict'
  | 'payable-reschedule-conflict'
  | 'payable-payment-undo-conflict'
  | 'payable-repository-failure';

export type UndoPaidInput = Readonly<{
  payableId: PayableId;
  restoreTo: 'Approved' | 'Transmitted';
  timelineEntries: readonly FinancialTimelineEntry[];
  events: readonly DocumentEvent[];
}>;

export type MarkPaidInput = Readonly<{
  payableId: PayableId;
  /** Data da saída bancária — pode ser retroativa; o domínio já rejeitou data futura. */
  paidAt: Date;
  timelineEntries: readonly FinancialTimelineEntry[];
  events: readonly DocumentEvent[];
}>;

export type RescheduleInput = Readonly<{
  payableId: PayableId;
  /** Novo vencimento do título alvo. */
  dueDate: Date;
  /** Vencimento que o cliente tinha na tela — a pré-condição do CAS. */
  expectedDueDate: Date;
  timelineEntries: readonly FinancialTimelineEntry[];
  events: readonly DocumentEvent[];
}>;

export type PayableRepository = Readonly<{
  /** Baixa manual de UM título: `Approved` → `Paid`. */
  markPaid: (input: MarkPaidInput) => Promise<Result<void, PayableRepositoryError>>;

  /** Reagendamento de UM título: novo `dueDate`, sem tocar o documento nem os irmãos. */
  reschedule: (input: RescheduleInput) => Promise<Result<void, PayableRepositoryError>>;

  /** Desfazer a baixa de UM título — TRANSIÇÃO, CAS por estado (`WHERE status = 'Paid'`). */
  undoPaid: (input: UndoPaidInput) => Promise<Result<void, PayableRepositoryError>>;
}>;
