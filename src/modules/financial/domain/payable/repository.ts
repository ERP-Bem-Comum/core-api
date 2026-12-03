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
  /** Data da saída bancária (#232) — pode ser retroativa; o domínio já rejeitou data futura. */
  paidAt: Date;
  timelineEntries: readonly FinancialTimelineEntry[];
  events: readonly DocumentEvent[];
}>;

export type RescheduleInput = Readonly<{
  payableId: PayableId;
  /** Novo vencimento do título alvo. */
  dueDate: Date;
  /**
   * Vencimento que o cliente tinha na tela — a pré-condição do CAS.
   *
   * ⚠️ NÃO é o valor recém-lido pelo use case. Ancorar o CAS na leitura do próprio use case
   * protegeria só os milissegundos entre o `findById` e o `UPDATE`; ancorá-lo no que o CLIENTE viu
   * cobre a janela inteira — desde a tela até a gravação. É a diferença entre detectar duas
   * requisições simultâneas e detectar que alguém reagendou enquanto o operador decidia.
   */
  expectedDueDate: Date;
  timelineEntries: readonly FinancialTimelineEntry[];
  events: readonly DocumentEvent[];
}>;

export type PayableRepository = Readonly<{
  /**
   * Baixa manual de UM título: `Approved` → `Paid` (#223).
   *
   * Pré-condição verificada NO BANCO, não em memória: o `UPDATE` só casa enquanto o título
   * estiver `Approved`. Os irmãos seguem intocados, e `fin_documents` não é escrito.
   */
  markPaid: (input: MarkPaidInput) => Promise<Result<void, PayableRepositoryError>>;

  /**
   * Reagendamento de UM título (#270): novo `dueDate`, sem tocar o documento nem os irmãos.
   *
   * ⚠️ A pré-condição é OUTRA, e a diferença é de natureza, não de campo. A baixa é uma TRANSIÇÃO
   * — `Approved → Paid` acontece uma vez só, e o próprio estado de destino serve de guarda. O
   * reagendamento é uma ATRIBUIÇÃO: reagendar duas vezes é legítimo, e nenhum estado nomeado
   * distingue "já reagendei" de "ainda não". Por isso o CAS aqui compara o VALOR anterior.
   *
   * Traduzir o molde do `markPaid` campo a campo daria um `WHERE status IN (…)` que aceita a
   * escrita sempre — last-write-wins mudo, justo onde hoje existe detecção.
   */
  reschedule: (input: RescheduleInput) => Promise<Result<void, PayableRepositoryError>>;

  /** #61: desfazer a baixa de UM título — TRANSIÇÃO, CAS por estado (`WHERE status = 'Paid'`). */
  undoPaid: (input: UndoPaidInput) => Promise<Result<void, PayableRepositoryError>>;
}>;
