import { ClockReal } from '#src/shared/adapters/clock-real.ts';
import type { Clock } from '#src/shared/ports/clock.ts';
import { ok, err } from '#src/shared/primitives/result.ts';

import {
  createInMemoryDocumentRepository,
  type DocumentStore,
} from '../persistence/repos/document-repository.in-memory.ts';
import { createInMemoryDocumentIdentityReader } from '../persistence/repos/document-identity-reader.in-memory.ts';
import { createDrizzleDocumentIdentityReader } from '../persistence/repos/document-identity-reader.drizzle.ts';
import type { DocumentIdentityReader } from '../../application/ports/document-identity-reader.ts';
import { createInMemoryPayableRepository } from '../persistence/repos/payable-repository.in-memory.ts';
import {
  createInMemoryPayableListView,
  derivePayableListItems,
} from '../persistence/repos/payable-list-view.in-memory.ts';
import { createDrizzlePayableListView } from '../persistence/repos/payable-list-view.drizzle.ts';
import type { PayableListView } from '../../application/ports/payable-list-view.ts';
import { createInMemorySupplierViewStore } from '../persistence/repos/supplier-view-store.in-memory.ts';
import { createDrizzleSupplierViewStore } from '../persistence/repos/supplier-view-store.drizzle.ts';
import { createInMemoryPayableViewStore } from '../persistence/repos/payable-view-store.in-memory.ts';
import { createDrizzlePayableViewStore } from '../persistence/repos/payable-view-store.drizzle.ts';
import { createInMemorySuppliersWithoutContractReader } from '../persistence/repos/suppliers-without-contract-reader.in-memory.ts';
import {
  openSuppliersWithoutContractReader,
  type SuppliersWithoutContractReader,
} from '../../public-api/suppliers-without-contract-projection.ts';
import { createInMemoryDashboardCostCentersReader } from '../persistence/repos/dashboard-cost-centers-reader.in-memory.ts';
import {
  openDashboardCostCentersReader,
  type DashboardCostCentersReader,
} from '../../public-api/dashboard-cost-centers-projection.ts';
import { comparisonWindows } from '../../domain/dashboard/variation.ts';
import { createInMemoryPayableDocumentView } from '../persistence/repos/payable-document-view.in-memory.ts';
import { createDrizzlePayableDocumentView } from '../persistence/repos/payable-document-view.drizzle.ts';
import {
  buildBudgetPlansReadPort,
  type BudgetPlansReadPort,
} from '#src/modules/budget-plans/public-api/read.ts';
import { createBudgetPlansTaxonomyPathRead } from '../persistence/repos/taxonomy-path-read.from-budget-plans.ts';
import { createInMemoryTaxonomyPathRead } from '../persistence/repos/taxonomy-path-read.in-memory.ts';
import type { TaxonomyPath, TaxonomyPathRead } from '../../application/ports/taxonomy-path-read.ts';

export type TitleTaxonomyDto = Readonly<{
  programRef: string | null;
  budgetPlanRef: string | null;
  costCenterRef: string | null;
  categoryRef: string | null;
  subcategoryRef: string | null;
}>;
import {
  createInMemoryPayableSummaryByIdsView,
  payableListItemToSummaryRow,
} from '../persistence/repos/payable-summary-by-ids-view.in-memory.ts';
import { createDrizzlePayableSummaryByIdsView } from '../persistence/repos/payable-summary-by-ids-view.drizzle.ts';
import type { PayableSummaryByIdsView } from '../../application/ports/payable-summary-by-ids-view.ts';
import {
  createInMemoryDocumentSummaryByIdsView,
  loadedDocumentToSummaryRow,
} from '../persistence/repos/document-summary-by-ids-view.in-memory.ts';
import { createDrizzleDocumentSummaryByIdsView } from '../persistence/repos/document-summary-by-ids-view.drizzle.ts';
import { createDrizzleRemittancePreviewReader } from '../persistence/repos/remittance-preview-reader.drizzle.ts';
import { createInMemoryRemittancePreviewReader } from '../persistence/repos/remittance-preview-reader.in-memory.ts';
import { createDrizzleRemittancePaymentReader } from '../persistence/repos/remittance-payment-reader.drizzle.ts';
import { createInMemoryRemittancePaymentReader } from '../persistence/repos/remittance-payment-reader.in-memory.ts';
import { createDrizzleRemittanceRepository } from '../persistence/repos/remittance-repository.drizzle.ts';
import { createInMemoryRemittanceRepository } from '../persistence/repos/remittance-repository.in-memory.ts';
import { createS3VanStorage } from '../van/van-storage.s3.ts';
import { createInMemoryVanStorage } from '../van/van-storage.in-memory.ts';
import { parseVanS3Env, describeVanS3ConfigError } from '../van/van-s3-config.ts';
import { createBradescoMultipagTranslator } from '../cnab/bradesco-multipag-translator.ts';
import { createRemittanceBatchPlanner } from '../cnab/batch-planner.ts';
import { generateRemittance } from '../../application/use-cases/generate-remittance.ts';
import { discardRemittance } from '../../application/use-cases/discard-remittance.ts';
import { listRemittances } from '../../application/use-cases/list-remittances.ts';
import { getRemittance } from '../../application/use-cases/get-remittance.ts';
import { downloadRemittanceFile } from '../../application/use-cases/download-remittance-file.ts';
import { listVanReturnQuarantine } from '../../application/use-cases/list-van-return-quarantine.ts';
import type { VanReturnQuarantineStore } from '../../application/ports/van-return-quarantine-store.ts';
import { createInMemoryVanReturnQuarantine } from '../persistence/repos/van-return-quarantine-store.in-memory.ts';
import { createDrizzleVanReturnQuarantineStore } from '../persistence/repos/van-return-quarantine-store.drizzle.ts';
import * as RemittanceIdVo from '../../domain/remittance/remittance-id.ts';
import { ContentHasherNode } from '#src/shared/adapters/content-hasher-node.ts';
import type { RemittancePaymentReader } from '../../application/ports/remittance-payment-reader.ts';
import type { RemittanceRepository } from '../../application/ports/remittance-repository.ts';
import type { VanStoragePort } from '../../application/ports/van-storage.ts';
import type { DocumentSummaryByIdsView } from '../../application/ports/document-summary-by-ids-view.ts';
import {
  createInMemoryTimelineRepository,
  type TimelineStore,
} from '../persistence/repos/timeline-repository.in-memory.ts';
import {
  createInMemoryBankStatementRepository,
  type BankStatementStore,
} from '../persistence/repos/bank-statement-repository.in-memory.ts';
import {
  createInMemoryPayableReconciliationView,
  type PayableStore,
} from '../persistence/repos/payable-reconciliation-view.in-memory.ts';
import { createInMemoryReconciliationRepository } from '../persistence/repos/reconciliation-repository.in-memory.ts';
import { createInMemoryExpectedCounterpartStore } from '../persistence/repos/expected-counterpart-store.in-memory.ts';
import { createInMemoryCedenteAccountStore } from '../persistence/repos/cedente-account-store.in-memory.ts';
import { createInMemorySuggestionView } from '../persistence/repos/suggestion-view.in-memory.ts';
import { createInMemoryRejectedSuggestionRepository } from '../persistence/repos/rejected-suggestion-repository.in-memory.ts';
import { createInMemoryReconciliationPeriodStore } from '../persistence/repos/reconciliation-period-store.in-memory.ts';
import {
  buildContractsReadPort,
  createInMemoryContractCategorizationReadStore,
  type ContractCategorizationReadPort,
} from '#src/modules/contracts/public-api/index.ts';
import {
  buildPartnersReadPort,
  type ContractorReadPort,
} from '#src/modules/partners/public-api/index.ts';
import {
  buildAuthUserReadPort,
  type AuthUserReadPort,
  type ApproverAuthorityReadPort,
} from '#src/modules/auth/public-api/read.ts';
import {
  composePayeeBank,
  readPayeeBank,
  readPayeeContractor,
  type PayeeBankBlock,
} from './payee-bank-composition.ts';
import { resolveUserName } from './user-name-composition.ts';
import { createAuthApproverAuthorityReader } from '../read/approver-authority-reader.auth.ts';
import type { ApproverAuthorityReader } from '../../application/ports/approver-authority-reader.ts';
import { createInMemoryCategoryReadStore } from '../persistence/repos/category-read.in-memory.ts';
import { createDrizzleCategoryReadStore } from '../persistence/repos/category-read.drizzle.ts';
import { REFERENCE_CATEGORY_SEED } from '../persistence/seed/reference-categories.ts';
import * as Category from '../../domain/category/category.ts';
import * as CategoryId from '../../domain/category/category-id.ts';
import type { CategoryReadPort } from '../../application/ports/category-read.ts';
import { createInMemoryCostCenterReadStore } from '../persistence/repos/cost-center-read.in-memory.ts';
import { createDrizzleCostCenterReadStore } from '../persistence/repos/cost-center-read.drizzle.ts';
import { REFERENCE_COST_CENTER_SEED } from '../persistence/seed/reference-cost-centers.ts';
import * as CostCenter from '../../domain/cost-center/cost-center.ts';
import * as CostCenterId from '../../domain/cost-center/cost-center-id.ts';
import * as Competencia from '../../domain/document/competencia.ts';
import type { CostCenterReadPort } from '../../application/ports/cost-center-read.ts';
import { createInMemoryProgramReadStore } from '../persistence/repos/program-read.in-memory.ts';
import { createProgramsApiReadStore } from '../persistence/repos/program-read.from-programs.ts';
import { buildProgramsReadPort } from '#src/modules/programs/public-api/index.ts';
import type { ProgramReadPort, ProgramView } from '../../application/ports/program-read.ts';
import { createDrizzleDocumentRepository } from '../persistence/repos/document-repository.drizzle.ts';
import { createDrizzlePayableRepository } from '../persistence/repos/payable-repository.drizzle.ts';
import { createDrizzleTimelineRepository } from '../persistence/repos/timeline-repository.drizzle.ts';
import { createDrizzleBankStatementRepository } from '../persistence/repos/bank-statement-repository.drizzle.ts';
import { createDrizzlePayableReconciliationView } from '../persistence/repos/payable-reconciliation-view.drizzle.ts';
import { createDrizzleReconciliationRepository } from '../persistence/repos/reconciliation-repository.drizzle.ts';
import { createDrizzleExpectedCounterpartStore } from '../persistence/repos/expected-counterpart-store.drizzle.ts';
import { createDrizzleCedenteAccountStore } from '../persistence/repos/cedente-account-store.drizzle.ts';
import { createDrizzleSuggestionView } from '../persistence/repos/suggestion-view.drizzle.ts';
import { createDrizzleRejectedSuggestionRepository } from '../persistence/repos/rejected-suggestion-repository.drizzle.ts';
import { createDrizzleReconciliationPeriodStore } from '../persistence/repos/reconciliation-period-store.drizzle.ts';
import { reconciliationExporter } from '../export/reconciliation-exporter.ts';
import { bankStatementParser } from '../statement-parsers/bank-statement-parser.ts';
import {
  openMysqlFinancial,
  type FinancialMysqlHandle,
} from '../persistence/drivers/mysql-driver.ts';

import { saveDocument } from '../../application/use-cases/save-document.ts';
import { saveDraft } from '../../application/use-cases/save-draft.ts';
import { findDuplicateDocument } from '../../application/use-cases/find-duplicate-document.ts';
import { ingestDocument } from '../../application/use-cases/ingest-document.ts';
import { parseDocument } from '../../application/use-cases/parse-document.ts';
import { previewRemittance } from '../../application/use-cases/preview-remittance.ts';
import type { RemittancePreviewReader } from '../../application/ports/remittance-preview-reader.ts';
import type { SourceFileStoragePort } from '../../application/ports/source-file-storage.ts';
import { createInMemorySourceFileStorage } from '../storage/source-file-storage.in-memory.ts';
import { createS3SourceFileStorage } from '../storage/source-file-storage.s3.ts';
import { createDocumentReader } from '../document-reader/create-document-reader.ts';
import * as DocumentIdVo from '../../domain/shared/document-id.ts';
import { parseAwsS3Env, describeAwsS3EnvError } from '#src/modules/contracts/public-api/index.ts';
import { adjustDocument } from '../../application/use-cases/adjust-document.ts';
import { bulkUpdateDueDate } from '../../application/use-cases/bulk-update-due-date.ts';
import { approveDocument } from '../../application/use-cases/approve-document.ts';
import { registerManualPayment } from '../../application/use-cases/register-manual-payment.ts';
import { updatePayableDueDate } from '../../application/use-cases/update-payable-due-date.ts';
import { undoApproval } from '../../application/use-cases/undo-approval.ts';
import { undoManualPayment } from '../../application/use-cases/undo-manual-payment.ts';
import { cancelDocument } from '../../application/use-cases/cancel-document.ts';
import { submitDraft } from '../../application/use-cases/submit-draft.ts';
import { updateDraft } from '../../application/use-cases/update-draft.ts';
import { getDocumentTimeline } from '../../application/use-cases/get-document-timeline.ts';
import { importBankStatement } from '../../application/use-cases/import-bank-statement.ts';
import { deleteBankStatement } from '../../application/use-cases/delete-bank-statement.ts';
import { confirmReconciliation } from '../../application/use-cases/confirm-reconciliation.ts';
import { undoReconciliation } from '../../application/use-cases/undo-reconciliation.ts';
import { searchPaidPayables } from '../../application/use-cases/search-paid-payables.ts';
import { suggestMatches } from '../../application/use-cases/suggest-matches.ts';
import { suggestCounterpartMatches } from '../../application/use-cases/suggest-counterpart-matches.ts';
import { confirmCounterpartMatch } from '../../application/use-cases/confirm-counterpart-match.ts';
import { rejectSuggestion } from '../../application/use-cases/reject-suggestion.ts';
import { recordManualEntry } from '../../application/use-cases/record-manual-entry.ts';
import { confirmBatch } from '../../application/use-cases/confirm-batch.ts';
import { closeReconciliationPeriod } from '../../application/use-cases/close-reconciliation-period.ts';
import { reopenReconciliationPeriod } from '../../application/use-cases/reopen-reconciliation-period.ts';
import { exportReconciliation } from '../../application/use-cases/export-reconciliation.ts';
import { exportReconciliationNibo } from '../../application/use-cases/export-reconciliation-nibo.ts';
import { niboExporter } from '../export/nibo-csv.ts';
import { createCedenteAccount } from '../../application/use-cases/create-cedente-account.ts';
import { listCedenteAccounts } from '../../application/use-cases/list-cedente-accounts.ts';
import { listCedenteAccountsWithBalance } from '../../application/use-cases/list-cedente-accounts-with-balance.ts';
import { closeCedenteAccount } from '../../application/use-cases/close-cedente-account.ts';
import { reopenCedenteAccount } from '../../application/use-cases/reopen-cedente-account.ts';
import { deleteCedenteAccount } from '../../application/use-cases/delete-cedente-account.ts';
import { editCedenteAccount } from '../../application/use-cases/edit-cedente-account.ts';
import { getAccountStatement } from '../../application/use-cases/get-account-statement.ts';
import { getStatementReconciledTitles } from '../../application/use-cases/get-statement-reconciled-titles.ts';
import { getTransactionReconciliation } from '../../application/use-cases/get-transaction-reconciliation.ts';
import { listReconciliationPeriods } from '../../application/use-cases/list-reconciliation-periods.ts';
import { getStatementSuggestions } from '../../application/use-cases/get-statement-suggestions.ts';
import { createStatementBackedAccountHistory } from '../persistence/repos/cedente-account-history.from-statements.ts';
import type { DocumentRepository, LoadedDocument } from '../../domain/document/repository.ts';
import type { PayableRepository } from '../../domain/payable/repository.ts';
import type { PayeeKind } from '../../domain/document/types.ts';
import type { FinancialTimelineRepository } from '../../domain/timeline/repository.ts';
import type { FinancialTimelineEntry } from '../../domain/timeline/types.ts';
import type { BankStatementRepository } from '../../application/ports/bank-statement-repository.ts';
import type { PayableReconciliationView } from '../../application/ports/payable-reconciliation-view.ts';
import type { ReconciliationRepository } from '../../application/ports/reconciliation-repository.ts';
import type { CedenteAccountStore } from '../../application/ports/cedente-account-store.ts';
import type { ExpectedCounterpartStore } from '../../application/ports/expected-counterpart-store.ts';
import type { ExpectedCounterpart } from '../../domain/expected-counterpart/types.ts';
import type { SuggestionView } from '../../application/ports/suggestion-view.ts';
import type { RejectedSuggestionRepository } from '../../application/ports/rejected-suggestion-repository.ts';
import type { ReconciliationPeriodStore } from '../../application/ports/reconciliation-period-store.ts';
import type { SupplierViewStore } from '../../application/ports/supplier-view-store.ts';
import type { PayableDocumentView } from '../../application/ports/payable-document-view.ts';
import type { PayableViewStore } from '../../application/ports/payable-view-store.ts';

export type FinancialDriver = 'memory' | 'mysql';

/** Proxy sobre o leitor de alçada do aprovador. */
export type ApproverAuthorityProxy = (reader: ApproverAuthorityReader) => ApproverAuthorityReader;

export type FinancialCompositionConfig = Readonly<{
  driver: FinancialDriver;
  /** URL de conexão MySQL (obrigatório para driver mysql). */
  writerUrl?: string;
  /** Port de leitura de parceiros. */
  contractorReadPort?: ContractorReadPort;
  /** Port de leitura do NOME de usuário + alçada do aprovador. */
  authUserReadPort?: AuthUserReadPort & ApproverAuthorityReadPort;
  /** Proxy que o composition root aplica ao leitor de alçada só na aprovação; sem ele, vale a alçada lida. */
  approverAuthorityProxy?: ApproverAuthorityProxy;
  /** Read-port do `budget-plans` que valida o CAMINHO da taxonomia no confirm da conciliação. */
  budgetPlansReadPort?: BudgetPlansReadPort;
  /** Atalho para os testes (memory): os caminhos de taxonomia aceitos como válidos. */
  taxonomyPaths?: readonly TaxonomyPath[];
  /** Read-model de payables. */
  payableViewStore?: PayableViewStore;
  /**
   * Reader da agregação "Fornecedores sem Contrato", reusado para o
   * Top-5 do Dashboard.
   */
  suppliersWithoutContractReader?: SuppliersWithoutContractReader;
  /** Reader do KPI "Despesas por Centro de Custo". */
  dashboardCostCentersReader?: DashboardCostCentersReader;
  /** Fonte da referência de "agora". */
  clock?: Clock;
  /** Pré-voo da remessa — leitura crua do documento + destino de pagamento. */
  remittancePreviewReader?: RemittancePreviewReader;
  /** Títulos prontos para emitir. */
  remittancePaymentReader?: RemittancePaymentReader;
  /** Registro de remessa (acompanhamento — GET /financial/remittances[/:id]). */
  remittanceRepo?: RemittanceRepository;
  /** Quarentena do retorno da VAN. */
  vanReturnQuarantine?: VanReturnQuarantineStore;
}>;

export type FinancialHttpDeps = Readonly<{
  saveDocument: ReturnType<typeof saveDocument>;
  saveDraft: ReturnType<typeof saveDraft>;
  findDuplicateDocument: ReturnType<typeof findDuplicateDocument>;
  ingestDocument: ReturnType<typeof ingestDocument>;
  parseDocument: ReturnType<typeof parseDocument>;
  adjustDocument: ReturnType<typeof adjustDocument>;
  bulkUpdateDueDate: ReturnType<typeof bulkUpdateDueDate>;
  approveDocument: ReturnType<typeof approveDocument>;
  /** Baixa manual de título — POST /documents/:id/payables/:payableId/manual-payment. */
  registerManualPayment: ReturnType<typeof registerManualPayment>;
  /** Vencimento de título isolado — PATCH /documents/:id/payables/:payableId. */
  updatePayableDueDate: ReturnType<typeof updatePayableDueDate>;
  undoApproval: ReturnType<typeof undoApproval>;
  /** POST /documents/:id/payables/:payableId/undo-manual-payment (Pago → status anterior). */
  undoManualPayment: ReturnType<typeof undoManualPayment>;
  cancelDocument: ReturnType<typeof cancelDocument>;
  /** Salva de novo um rascunho — PUT /documents/:id/draft. */
  updateDraft: ReturnType<typeof updateDraft>;
  submitDraft: ReturnType<typeof submitDraft>;
  /** Leitura direta do repositório — usado pelo GET /documents/:id. */
  findDocumentById: DocumentRepository['findById'];
  /** Serve os bytes do comprovante-fonte INLINE — GET /documents/:id/source-file. */
  downloadSourceFile: SourceFileStoragePort['download'];
  /** Sobe o comprovante no create atômico — POST /documents/with-source-file. */
  uploadSourceFile: SourceFileStoragePort['upload'];
  /** Compensação (F4) — remove o comprovante órfão se o save falhar após o upload. */
  removeSourceFile: SourceFileStoragePort['remove'];
  /** Listagem paginada. */
  listDocuments: DocumentRepository['findPaged'];
  /** Listagem payable-centric — GET /financial/payable-titles (pai+filhos como linhas). */
  listPayables: PayableListView['findPaged'];
  countPayableTitles: PayableListView['countByStatus'];
  /** Trilha por-campo (Time Travel) de um documento — consumido pelo GET /documents/:id/timeline. */
  getDocumentTimeline: ReturnType<typeof getDocumentTimeline>;
  /** Importação de extrato bancário (US1 conciliação) — POST /bank-statements. */
  importBankStatement: ReturnType<typeof importBankStatement>;
  deleteBankStatement: ReturnType<typeof deleteBankStatement>;
  /** Leitura das transações de um extrato — GET /bank-statements/:id/transactions. */
  listStatementTransactions: BankStatementRepository['listTransactions'];
  /** Confirma a conciliação (US2/4) — POST /reconciliations. */
  confirmReconciliation: ReturnType<typeof confirmReconciliation>;
  /** Desfaz a conciliação (US3) — POST /reconciliations/:id/undo. */
  undoReconciliation: ReturnType<typeof undoReconciliation>;
  /** Lista títulos `Paid` (US2) — GET /payables?status=Paid. */
  searchPaidPayables: ReturnType<typeof searchPaidPayables>;
  /** Sugestões de match (US2, read-model) — GET /statement-transactions/:id/suggestions. */
  suggestMatches: ReturnType<typeof suggestMatches>;
  /** Sugestões de contrapartida — GET /statement-transactions/:id/counterpart-suggestions. */
  suggestCounterpartMatches: ReturnType<typeof suggestCounterpartMatches>;
  /** Confirma casamento de contrapartida — POST /reconciliations/counterpart. */
  confirmCounterpartMatch: ReturnType<typeof confirmCounterpartMatch>;
  /** Rejeita uma sugestão (US2) — POST /statement-transactions/:id/reject-suggestion. */
  rejectSuggestion: ReturnType<typeof rejectSuggestion>;
  /** Lançamento manual (US5) — POST /statement-transactions/:id/manual-entry. */
  recordManualEntry: ReturnType<typeof recordManualEntry>;
  /** Conciliação em lote (US5) — POST /reconciliations/batch. */
  confirmBatch: ReturnType<typeof confirmBatch>;
  /** Fecha período (US6) — POST /reconciliation-periods/close. */
  closeReconciliationPeriod: ReturnType<typeof closeReconciliationPeriod>;
  /** Reabre período — POST /reconciliation-periods/:id/reopen. */
  reopenReconciliationPeriod: ReturnType<typeof reopenReconciliationPeriod>;
  /** Exporta conciliação OFX/CSV (US6) — GET /reconciliation-periods/:id/export. */
  exportReconciliation: ReturnType<typeof exportReconciliation>;
  /** Exporta conciliação no layout Nibo CSV — GET /reconciliation-periods/:id/export/nibo. */
  exportReconciliationNibo: ReturnType<typeof exportReconciliationNibo>;
  /** Conta-cedente (019) — POST /cedente-accounts. */
  createCedenteAccount: ReturnType<typeof createCedenteAccount>;
  /** Conta-cedente (019) — GET /cedente-accounts. */
  listCedenteAccounts: ReturnType<typeof listCedenteAccounts>;
  /** Conta-cedente + saldo atual (#89c F1) — GET /cedente-accounts (lista com currentBalanceCents). */
  listCedenteAccountsWithBalance: ReturnType<typeof listCedenteAccountsWithBalance>;
  /** Conta-cedente (019) — leitura direta para GET /cedente-accounts/:id. */
  findCedenteAccountById: CedenteAccountStore['findById'];
  /** Conta-cedente (019) — POST /cedente-accounts/:id/close. */
  closeCedenteAccount: ReturnType<typeof closeCedenteAccount>;
  reopenCedenteAccount: ReturnType<typeof reopenCedenteAccount>;
  deleteCedenteAccount: ReturnType<typeof deleteCedenteAccount>;
  /** Conta-cedente (019) — PATCH /cedente-accounts/:id. */
  editCedenteAccount: ReturnType<typeof editCedenteAccount>;
  /** Read-model do extrato — GET /cedente-accounts/:id/statement. */
  getAccountStatement: ReturnType<typeof getAccountStatement>;
  getStatementReconciledTitles: ReturnType<typeof getStatementReconciledTitles>;
  /** Lookup da conciliação ativa por transação — GET /statement-transactions/:id/reconciliation. */
  getTransactionReconciliation: ReturnType<typeof getTransactionReconciliation>;
  /** Lista períodos de conciliação por conta — GET /reconciliation-periods. */
  listReconciliationPeriods: ReturnType<typeof listReconciliationPeriods>;
  /** Sugestões de match em lote por extrato — GET /bank-statements/:id/suggestions. */
  getStatementSuggestions: ReturnType<typeof getStatementSuggestions>;
  /** Categorias de referência (020 · US1) — GET /financial/categories. */
  listCategories: CategoryReadPort['list'];
  /** Centros de custo de referência (020 · US2) — GET /financial/cost-centers. */
  listCostCenters: CostCenterReadPort['list'];
  /** Programas (020 · US3) — GET /financial/programs (passthrough cross-módulo). */
  listPrograms: ProgramReadPort['list'];
  /** Últimos pagamentos — GET /financial/dashboard/recent-payments. */
  listRecentPaid: PayableViewStore['listRecentPaid'];
  /** Fornecedores sem contrato (Top-5) — GET /financial/dashboard/no-contract-suppliers. */
  listTopSuppliersWithoutContract: SuppliersWithoutContractReader['listTop'];
  /** KPI Despesas por Centro de Custo — GET /financial/dashboard/cost-centers. */
  listDashboardCostCenters: () => ReturnType<DashboardCostCentersReader['list']>;
  /** Resolução em lote de payableId[] — POST /financial/payables:batch. */
  getPayablesSummaryByIds: PayableSummaryByIdsView['getPayablesSummaryByIds'];
  /** Resolução em lote de documentId[] — POST /financial/documents:batch. */
  getDocumentsSummaryByIds: DocumentSummaryByIdsView['getDocumentsSummaryByIds'];
  /** Composição síncrona do bancário do favorecido. */
  resolvePayeeBank: (ref: {
    kind: PayeeKind | null;
    id: string | null;
  }) => Promise<PayeeBankBlock | null>;
  /** Pré-voo da remessa — POST /financial/remittances:preview. */
  previewRemittance: ReturnType<typeof previewRemittance>;
  /** Geração da remessa — POST /financial/remittances. */
  generateRemittance: ReturnType<typeof generateRemittance>;
  discardRemittance: ReturnType<typeof discardRemittance>;
  /**
   * Acompanhamento — GET /financial/remittances (lista paginada) e GET
   * /financial/remittances/:id (detalhe).
   */
  listRemittances: ReturnType<typeof listRemittances>;
  getRemittance: ReturnType<typeof getRemittance>;
  /** GET /financial/remittances/:id/file — o arquivo que foi ao banco. */
  downloadRemittanceFile: ReturnType<typeof downloadRemittanceFile>;
  /** Quarentena do retorno — GET /financial/van-returns/quarantine. */
  listVanReturnQuarantine: ReturnType<typeof listVanReturnQuarantine>;
  /** Composição síncrona do NOME de usuário. null = não-resolvido (graceful). */
  resolveUserName: (id: string | null) => Promise<string | null>;
  /** Resolve categoryRef → nome (detalhe da conciliação). null = sem ref ou não-resolvido (graceful). */
  resolveCategoryName: (ref: string | null) => Promise<string | null>;
  /** Os 5 refs do documento conciliado (payableId → doc). null = sem doc (graceful). */
  resolveTitleTaxonomy: (payableId: string) => Promise<TitleTaxonomyDto | null>;
  shutdown: () => Promise<void>;
}>;

type Pools = Readonly<{
  contractCategorizationReader: ContractCategorizationReadPort;
  repo: DocumentRepository;
  /** Leitura de identidade fiscal sobre o mesmo armazenamento do `repo`. */
  documentIdentityReader: DocumentIdentityReader;
  payableRepo: PayableRepository;
  documentStorage: SourceFileStoragePort;
  payableListView: PayableListView;
  timelineRepo: FinancialTimelineRepository;
  statementRepo: BankStatementRepository;
  payableView: PayableReconciliationView;
  reconciliationRepo: ReconciliationRepository;
  cedenteStore: CedenteAccountStore;
  expectedCounterpartStore: ExpectedCounterpartStore;
  suggestionView: SuggestionView;
  rejectedSuggestionRepo: RejectedSuggestionRepository;
  periodStore: ReconciliationPeriodStore;
  categoryReader: CategoryReadPort;
  costCenterReader: CostCenterReadPort;
  programReader: ProgramReadPort;
  supplierViewStore: SupplierViewStore;
  payableDocView: PayableDocumentView;
  payableSummaryByIdsView: PayableSummaryByIdsView;
  documentSummaryByIdsView: DocumentSummaryByIdsView;
  remittancePreviewReader: RemittancePreviewReader;
  remittancePaymentReader: RemittancePaymentReader;
  remittanceRepo: RemittanceRepository;
  vanStorage: VanStoragePort;
  vanReturnQuarantine: VanReturnQuarantineStore;
  payableViewStore: PayableViewStore;
  suppliersWithoutContractReader: SuppliersWithoutContractReader;
  dashboardCostCentersReader: DashboardCostCentersReader;
  contractorReadPort: ContractorReadPort | null;
  taxonomyPathRead: TaxonomyPathRead;
  authUserReadPort: (AuthUserReadPort & ApproverAuthorityReadPort) | null;
  shutdown: () => Promise<void>;
}>;

const seededCategories = (): readonly Category.Category[] =>
  REFERENCE_CATEGORY_SEED.flatMap((s) => {
    const idR = CategoryId.rehydrate(s.id);
    if (!idR.ok) return [];
    let parentId: CategoryId.CategoryId | null = null;
    if (s.parentId !== undefined) {
      const pR = CategoryId.rehydrate(s.parentId);
      if (!pR.ok) return [];
      parentId = pR.value;
    }
    let costCenterId: CostCenterId.CostCenterId | null = null;
    if (s.costCenterId !== undefined) {
      const ccR = CostCenterId.rehydrate(s.costCenterId);
      if (!ccR.ok) return [];
      costCenterId = ccR.value;
    }
    const r = Category.create({
      id: idR.value,
      name: s.name,
      group: s.group,
      parentId,
      costCenterId,
    });
    return r.ok ? [r.value] : [];
  });

const seededCostCenters = (): readonly CostCenter.CostCenter[] =>
  REFERENCE_COST_CENTER_SEED.flatMap((s) => {
    const idR = CostCenterId.rehydrate(s.id);
    if (!idR.ok) return [];
    const r = CostCenter.create({ id: idR.value, code: s.code, name: s.name });
    return r.ok ? [r.value] : [];
  });

const seededProgramsStub = (): readonly ProgramView[] => [
  { id: '7b000000-0000-4000-8000-000000000001', name: 'Saúde Comunitária' },
  { id: '7b000000-0000-4000-8000-000000000002', name: 'Educação Infantil' },
  { id: '7b000000-0000-4000-8000-000000000003', name: 'Captação de recursos' },
];

type MemoryPoolSeams = Readonly<{
  payableViewStore?: PayableViewStore;
  suppliersWithoutContractReader?: SuppliersWithoutContractReader;
  dashboardCostCentersReader?: DashboardCostCentersReader;
  remittancePreviewReader?: RemittancePreviewReader;
  remittancePaymentReader?: RemittancePaymentReader;
  remittanceRepo?: RemittanceRepository;
  vanReturnQuarantine?: VanReturnQuarantineStore;
  taxonomyPaths?: readonly TaxonomyPath[];
}>;

const buildMemoryPools = (
  contractorReadPort: ContractorReadPort | null,
  authUserReadPort: (AuthUserReadPort & ApproverAuthorityReadPort) | null,
  seams: MemoryPoolSeams = {},
): Pools => {
  const payableViewStore = seams.payableViewStore ?? createInMemoryPayableViewStore();
  const suppliersWithoutContractReader =
    seams.suppliersWithoutContractReader ?? createInMemorySuppliersWithoutContractReader();
  const dashboardCostCentersReader =
    seams.dashboardCostCentersReader ?? createInMemoryDashboardCostCentersReader();
  const timelineStore: TimelineStore = new Map<string, FinancialTimelineEntry[]>();
  const supplierViewStore = createInMemorySupplierViewStore();
  const documentStore: DocumentStore = new Map();
  const repo = createInMemoryDocumentRepository(
    timelineStore,
    supplierViewStore,
    undefined,
    documentStore,
  );
  const timelineRepo = createInMemoryTimelineRepository(timelineStore);
  const statementStore: BankStatementStore = new Map();
  const payableStore: PayableStore = new Map();
  const statementRepo = createInMemoryBankStatementRepository(statementStore);
  const payableView = createInMemoryPayableReconciliationView(payableStore);
  const expectedCounterpartMap = new Map<string, ExpectedCounterpart>();
  const reconciliationRepo = createInMemoryReconciliationRepository({
    payables: payableStore,
    statements: statementStore,
    expectedCounterparts: expectedCounterpartMap,
    documents: documentStore,
    timeline: timelineStore,
  });
  const cedenteStore = createInMemoryCedenteAccountStore();
  const expectedCounterpartStore = createInMemoryExpectedCounterpartStore(expectedCounterpartMap);
  const suggestionView = createInMemorySuggestionView();
  const rejectedSuggestionRepo = createInMemoryRejectedSuggestionRepository();
  const periodStore = createInMemoryReconciliationPeriodStore();
  const categoryReader = createInMemoryCategoryReadStore(seededCategories());
  const costCenterReader = createInMemoryCostCenterReadStore(seededCostCenters());
  const programReader = createInMemoryProgramReadStore(seededProgramsStub());
  const documentSource = (): readonly LoadedDocument[] =>
    [...documentStore.values()].map((e) => ({
      ...e.aggregate,
      version: e.version,
      submittedVersion: e.submittedVersion,
    }));
  return {
    contractCategorizationReader: createInMemoryContractCategorizationReadStore(),
    documentStorage: createInMemorySourceFileStorage(),
    categoryReader,
    costCenterReader,
    programReader,
    repo,
    documentIdentityReader: createInMemoryDocumentIdentityReader(documentStore),
    payableRepo: createInMemoryPayableRepository(documentStore, timelineStore),
    payableListView: createInMemoryPayableListView(documentSource),
    timelineRepo,
    statementRepo,
    payableView,
    reconciliationRepo,
    cedenteStore,
    expectedCounterpartStore,
    supplierViewStore,
    payableDocView: createInMemoryPayableDocumentView(() => {
      const rows = [];
      for (const pay of payableStore.values()) {
        const entry = documentStore.get(pay.documentId);
        if (entry === undefined) continue;
        const doc = entry.aggregate.document;
        rows.push({
          payableId: pay.id,
          documentId: pay.documentId,
          kind: entry.aggregate.payables?.parent.id === pay.id ? 'Parent' : 'Child',
          supplierRef: doc.supplier ?? null,
          documentNumber: doc.documentNumber ?? null,
          dueDate: doc.dueDate ?? null,
          categoryRef: doc.categoryRef ?? null,
          costCenterRef: doc.costCenterRef ?? null,
          budgetPlanRef: doc.budgetPlanRef ?? null,
          subcategoryRef: doc.subcategoryRef ?? null,
          programRef: doc.programRef ?? null,
          competencia: doc.competencia !== null ? Competencia.toString(doc.competencia) : null,
          payeeKind: doc.payeeKind ?? null,
        });
      }
      return rows;
    }),
    payableSummaryByIdsView: createInMemoryPayableSummaryByIdsView(() =>
      derivePayableListItems(documentSource()).map(payableListItemToSummaryRow),
    ),
    documentSummaryByIdsView: createInMemoryDocumentSummaryByIdsView(() =>
      documentSource().map(loadedDocumentToSummaryRow),
    ),
    remittancePreviewReader:
      seams.remittancePreviewReader ?? createInMemoryRemittancePreviewReader(),
    remittancePaymentReader:
      seams.remittancePaymentReader ?? createInMemoryRemittancePaymentReader(),
    remittanceRepo:
      seams.remittanceRepo ?? createInMemoryRemittanceRepository({ timeline: timelineStore }),
    vanReturnQuarantine: seams.vanReturnQuarantine ?? createInMemoryVanReturnQuarantine(),
    vanStorage: createInMemoryVanStorage(),
    suggestionView,
    rejectedSuggestionRepo,
    periodStore,
    payableViewStore,
    suppliersWithoutContractReader,
    dashboardCostCentersReader,
    contractorReadPort,
    authUserReadPort,
    taxonomyPathRead: createInMemoryTaxonomyPathRead(seams.taxonomyPaths ?? []),
    shutdown: () => Promise.resolve(),
  };
};

const buildDocumentStorage = (): SourceFileStoragePort => {
  const s3 = parseAwsS3Env(process.env);
  if (!s3.ok) throw new Error(describeAwsS3EnvError(s3.error));
  return createS3SourceFileStorage({ s3: s3.value, keyPrefix: 'financial-documents' });
};

const buildVanStorage = (): VanStoragePort => {
  const config = parseVanS3Env(process.env);
  if (!config.ok) throw new Error(describeVanS3ConfigError(config.error));
  return createS3VanStorage(config.value);
};

const buildMysqlPools = async (config: FinancialCompositionConfig): Promise<Pools> => {
  const writerUrl = config.writerUrl ?? '';
  const handleR = await openMysqlFinancial({
    connectionString: writerUrl,
    applyMigrations: false,
  });
  if (!handleR.ok) {
    throw new Error(`financial-composition: falha ao abrir pool MySQL (${handleR.error})`);
  }
  const handle: FinancialMysqlHandle = handleR.value;
  const readPortR = await buildContractsReadPort({ connectionString: writerUrl });
  if (!readPortR.ok) {
    await handle.close();
    throw new Error(
      `financial-composition: falha ao abrir read-port de contracts (${readPortR.error})`,
    );
  }
  const contractsReadPort = readPortR.value;
  const programsReadPortR = await buildProgramsReadPort({ connectionString: writerUrl });
  if (!programsReadPortR.ok) {
    await contractsReadPort.close();
    await handle.close();
    throw new Error(
      `financial-composition: falha ao abrir read-port de programs (${programsReadPortR.error})`,
    );
  }
  const programsReadPort = programsReadPortR.value;
  let contractorReadPort: ContractorReadPort | null = config.contractorReadPort ?? null;
  let closeContractorPort: () => Promise<void> = () => Promise.resolve();
  if (contractorReadPort === null) {
    const portR = await buildPartnersReadPort({ connectionString: writerUrl });
    if (!portR.ok) {
      await programsReadPort.close();
      await contractsReadPort.close();
      await handle.close();
      throw new Error(`financial-composition: falha ao abrir partners read port (${portR.error})`);
    }
    contractorReadPort = portR.value;
    closeContractorPort = portR.value.close;
  }
  let authUserReadPort: (AuthUserReadPort & ApproverAuthorityReadPort) | null =
    config.authUserReadPort ?? null;
  let closeAuthUserPort: () => Promise<void> = () => Promise.resolve();
  if (authUserReadPort === null) {
    const authPortR = await buildAuthUserReadPort({ connectionString: writerUrl });
    if (!authPortR.ok) {
      await closeContractorPort();
      await programsReadPort.close();
      await contractsReadPort.close();
      await handle.close();
      throw new Error(
        `financial-composition: falha ao abrir auth user read port (${authPortR.error})`,
      );
    }
    authUserReadPort = authPortR.value;
    closeAuthUserPort = authPortR.value.close;
  }
  let suppliersWithoutContractReader: SuppliersWithoutContractReader | null =
    config.suppliersWithoutContractReader ?? null;
  let closeSuppliersReader: () => Promise<void> = () => Promise.resolve();
  if (suppliersWithoutContractReader === null) {
    const readerR = await openSuppliersWithoutContractReader({ connectionString: writerUrl });
    if (!readerR.ok) {
      await closeAuthUserPort();
      await closeContractorPort();
      await programsReadPort.close();
      await contractsReadPort.close();
      await handle.close();
      throw new Error(
        `financial-composition: falha ao abrir suppliers-without-contract reader (${readerR.error})`,
      );
    }
    suppliersWithoutContractReader = readerR.value;
    closeSuppliersReader = readerR.value.close;
  }
  let dashboardCostCentersReader: DashboardCostCentersReader | null =
    config.dashboardCostCentersReader ?? null;
  let closeDashboardCostCentersReader: () => Promise<void> = () => Promise.resolve();
  if (dashboardCostCentersReader === null) {
    const readerR = await openDashboardCostCentersReader({ connectionString: writerUrl });
    if (!readerR.ok) {
      await closeSuppliersReader();
      await closeAuthUserPort();
      await closeContractorPort();
      await programsReadPort.close();
      await contractsReadPort.close();
      await handle.close();
      throw new Error(
        `financial-composition: falha ao abrir dashboard-cost-centers reader (${readerR.error})`,
      );
    }
    dashboardCostCentersReader = readerR.value;
    closeDashboardCostCentersReader = readerR.value.close;
  }
  let budgetPlansReadPort: BudgetPlansReadPort | null = config.budgetPlansReadPort ?? null;
  let closeBudgetPlansPort: () => Promise<void> = () => Promise.resolve();
  if (budgetPlansReadPort === null) {
    const portR = await buildBudgetPlansReadPort({ connectionString: writerUrl });
    if (!portR.ok) {
      await closeDashboardCostCentersReader();
      await closeSuppliersReader();
      await closeAuthUserPort();
      await closeContractorPort();
      await programsReadPort.close();
      await contractsReadPort.close();
      await handle.close();
      throw new Error(
        `financial-composition: falha ao abrir budget-plans read port (${portR.error})`,
      );
    }
    budgetPlansReadPort = portR.value;
    closeBudgetPlansPort = portR.value.close;
  }
  return {
    contractCategorizationReader: contractsReadPort,
    repo: createDrizzleDocumentRepository(handle),
    documentIdentityReader: createDrizzleDocumentIdentityReader(handle),
    payableRepo: createDrizzlePayableRepository(handle),
    documentStorage: buildDocumentStorage(),
    payableListView: createDrizzlePayableListView(handle),
    timelineRepo: createDrizzleTimelineRepository(handle),
    statementRepo: createDrizzleBankStatementRepository(handle),
    payableView: createDrizzlePayableReconciliationView(handle),
    reconciliationRepo: createDrizzleReconciliationRepository(handle),
    cedenteStore: createDrizzleCedenteAccountStore(handle),
    expectedCounterpartStore: createDrizzleExpectedCounterpartStore(handle),
    categoryReader: createDrizzleCategoryReadStore(handle),
    costCenterReader: createDrizzleCostCenterReadStore(handle),
    programReader: createProgramsApiReadStore(programsReadPort),
    supplierViewStore: createDrizzleSupplierViewStore(handle, ClockReal()),
    payableDocView: createDrizzlePayableDocumentView(handle),
    payableSummaryByIdsView: createDrizzlePayableSummaryByIdsView(handle),
    documentSummaryByIdsView: createDrizzleDocumentSummaryByIdsView(handle),
    remittancePreviewReader: createDrizzleRemittancePreviewReader(handle, (ref) =>
      readPayeeBank(contractorReadPort, ref),
    ),
    remittancePaymentReader: createDrizzleRemittancePaymentReader(handle, (ref) =>
      readPayeeContractor(contractorReadPort, ref),
    ),
    remittanceRepo: createDrizzleRemittanceRepository(handle),
    vanStorage: buildVanStorage(),
    vanReturnQuarantine: createDrizzleVanReturnQuarantineStore(handle),
    payableViewStore: config.payableViewStore ?? createDrizzlePayableViewStore(handle, ClockReal()),
    suppliersWithoutContractReader,
    dashboardCostCentersReader,
    suggestionView: createDrizzleSuggestionView(handle),
    rejectedSuggestionRepo: createDrizzleRejectedSuggestionRepository(handle),
    periodStore: createDrizzleReconciliationPeriodStore(handle),
    contractorReadPort,
    authUserReadPort,
    taxonomyPathRead: createBudgetPlansTaxonomyPathRead(budgetPlansReadPort),
    shutdown: async () => {
      await closeBudgetPlansPort();
      await closeDashboardCostCentersReader();
      await closeSuppliersReader();
      await closeAuthUserPort();
      await closeContractorPort();
      await programsReadPort.close();
      await contractsReadPort.close();
      await handle.close();
    },
  };
};

const makeDeps = (
  pools: Pools,
  clock: Clock = ClockReal(),
  approverAuthorityProxy: ApproverAuthorityProxy = (reader) => reader,
): FinancialHttpDeps => {
  const contentHasher = ContentHasherNode();
  const approverAuthorityReader =
    pools.authUserReadPort !== null
      ? createAuthApproverAuthorityReader(pools.authUserReadPort)
      : undefined;
  const deps = {
    cedenteAccountStore: pools.cedenteStore,
    repo: pools.repo,
    documentIdentityReader: pools.documentIdentityReader,
    payableRepo: pools.payableRepo,
    clock,
    contractCategorizationReader: pools.contractCategorizationReader,
    ...(approverAuthorityReader !== undefined ? { approverAuthorityReader } : {}),
  };
  const depsForApprove =
    approverAuthorityReader !== undefined
      ? { ...deps, approverAuthorityReader: approverAuthorityProxy(approverAuthorityReader) }
      : deps;
  const record = recordManualEntry({
    reconciliationRepo: pools.reconciliationRepo,
    statements: pools.statementRepo,
    cedenteStore: pools.cedenteStore,
    periods: pools.periodStore,
    clock,
    expectedCounterpartStore: pools.expectedCounterpartStore,
  });
  const suggest = suggestMatches({
    statements: pools.statementRepo,
    suggestions: pools.suggestionView,
    rejected: pools.rejectedSuggestionRepo,
  });
  const saveDraftUseCase = saveDraft(deps);
  const resolveSupplierId = pools.contractorReadPort?.findSupplierIdByDocument;
  const resolveSupplierByCnpj =
    resolveSupplierId !== undefined
      ? async (taxId: string) => {
          const r = await resolveSupplierId(taxId);
          return r.ok ? ok(r.value) : err('supplier-resolve-unavailable' as const);
        }
      : undefined;
  const findDuplicateDocumentUseCase = findDuplicateDocument({
    documentIdentityReader: pools.documentIdentityReader,
  });
  return {
    saveDocument: saveDocument(deps),
    saveDraft: saveDraftUseCase,
    findDuplicateDocument: findDuplicateDocumentUseCase,
    ingestDocument: ingestDocument({
      reader: createDocumentReader(),
      storage: pools.documentStorage,
      saveDraft: saveDraftUseCase,
      idGen: DocumentIdVo.generate,
      findDuplicateDocument: findDuplicateDocumentUseCase,
      ...(resolveSupplierByCnpj !== undefined ? { resolveSupplierByCnpj } : {}),
    }),
    parseDocument: parseDocument({
      reader: createDocumentReader(),
      ...(resolveSupplierByCnpj !== undefined ? { resolveSupplierByCnpj } : {}),
    }),
    adjustDocument: adjustDocument({
      ...deps,
      remittances: pools.remittanceRepo,
      taxonomyPaths: pools.taxonomyPathRead,
    }),
    bulkUpdateDueDate: bulkUpdateDueDate({
      ...deps,
      remittances: pools.remittanceRepo,
      taxonomyPaths: pools.taxonomyPathRead,
    }),
    approveDocument: approveDocument(depsForApprove),
    registerManualPayment: registerManualPayment(deps),
    updatePayableDueDate: updatePayableDueDate(deps),
    undoApproval: undoApproval(deps),
    undoManualPayment: undoManualPayment({
      ...deps,
      timelineRepo: pools.timelineRepo,
      remittances: pools.remittanceRepo,
    }),
    cancelDocument: cancelDocument({ repo: pools.repo }),
    updateDraft: updateDraft(deps),
    submitDraft: submitDraft(deps),
    findDocumentById: pools.repo.findById,
    downloadSourceFile: pools.documentStorage.download,
    uploadSourceFile: pools.documentStorage.upload,
    removeSourceFile: pools.documentStorage.remove,
    listDocuments: pools.repo.findPaged,
    listPayables: pools.payableListView.findPaged,
    countPayableTitles: pools.payableListView.countByStatus,
    getDocumentTimeline: getDocumentTimeline({ timelineRepo: pools.timelineRepo }),
    importBankStatement: importBankStatement({
      parser: bankStatementParser,
      repo: pools.statementRepo,
      periods: pools.periodStore,
      cedenteStore: pools.cedenteStore,
      clock,
      contentHasher,
    }),
    deleteBankStatement: deleteBankStatement({
      repo: pools.statementRepo,
      periods: pools.periodStore,
    }),
    listStatementTransactions: pools.statementRepo.listTransactions,
    confirmReconciliation: confirmReconciliation({
      reconciliationRepo: pools.reconciliationRepo,
      payables: pools.payableView,
      statements: pools.statementRepo,
      cedenteStore: pools.cedenteStore,
      periods: pools.periodStore,
      clock,
      documents: pools.repo,
      payableDocs: pools.payableDocView,
      taxonomyPaths: pools.taxonomyPathRead,
    }),
    undoReconciliation: undoReconciliation({
      reconciliationRepo: pools.reconciliationRepo,
      statements: pools.statementRepo,
      periods: pools.periodStore,
      clock,
      expectedCounterpartStore: pools.expectedCounterpartStore,
    }),
    searchPaidPayables: searchPaidPayables({ payables: pools.payableView }),
    suggestMatches: suggest,
    suggestCounterpartMatches: suggestCounterpartMatches({
      statements: pools.statementRepo,
      expectedCounterpartStore: pools.expectedCounterpartStore,
    }),
    confirmCounterpartMatch: confirmCounterpartMatch({
      statements: pools.statementRepo,
      cedenteStore: pools.cedenteStore,
      periods: pools.periodStore,
      expectedCounterpartStore: pools.expectedCounterpartStore,
      reconciliationRepo: pools.reconciliationRepo,
      clock,
    }),
    getStatementSuggestions: getStatementSuggestions({
      listStatementTransactions: pools.statementRepo.listTransactions,
      suggestMatches: suggest,
    }),
    rejectSuggestion: rejectSuggestion({ rejected: pools.rejectedSuggestionRepo, clock }),
    recordManualEntry: record,
    confirmBatch: confirmBatch({ record }),
    closeReconciliationPeriod: closeReconciliationPeriod({
      periodStore: pools.periodStore,
      statements: pools.statementRepo,
      clock,
    }),
    reopenReconciliationPeriod: reopenReconciliationPeriod({
      periodStore: pools.periodStore,
      clock,
    }),
    exportReconciliation: exportReconciliation({
      periodStore: pools.periodStore,
      statements: pools.statementRepo,
      exporter: reconciliationExporter,
    }),
    exportReconciliationNibo: exportReconciliationNibo({
      periodStore: pools.periodStore,
      statements: pools.statementRepo,
      reconciliationRepo: pools.reconciliationRepo,
      payableDocView: pools.payableDocView,
      categoryRead: pools.categoryReader,
      costCenterRead: pools.costCenterReader,
      supplierViewStore: pools.supplierViewStore,
      cedenteStore: pools.cedenteStore,
      niboExporter,
    }),
    createCedenteAccount: createCedenteAccount({ cedenteStore: pools.cedenteStore }),
    listCedenteAccounts: listCedenteAccounts({ cedenteStore: pools.cedenteStore }),
    listCedenteAccountsWithBalance: listCedenteAccountsWithBalance({
      cedenteStore: pools.cedenteStore,
      statements: pools.statementRepo,
      clock,
    }),
    findCedenteAccountById: pools.cedenteStore.findById,
    closeCedenteAccount: closeCedenteAccount({ cedenteStore: pools.cedenteStore }),
    reopenCedenteAccount: reopenCedenteAccount({ cedenteStore: pools.cedenteStore }),
    deleteCedenteAccount: deleteCedenteAccount({ cedenteStore: pools.cedenteStore }),
    editCedenteAccount: editCedenteAccount({
      cedenteStore: pools.cedenteStore,
      accountHistory: createStatementBackedAccountHistory(pools.statementRepo),
    }),
    getAccountStatement: getAccountStatement({
      cedenteStore: pools.cedenteStore,
      statements: pools.statementRepo,
    }),
    getStatementReconciledTitles: getStatementReconciledTitles({
      reconciliationRepo: pools.reconciliationRepo,
      payableSummary: pools.payableSummaryByIdsView,
    }),
    getTransactionReconciliation: getTransactionReconciliation({
      reconciliationRepo: pools.reconciliationRepo,
    }),
    listReconciliationPeriods: listReconciliationPeriods({ periodStore: pools.periodStore }),
    listCategories: pools.categoryReader.list,
    listCostCenters: pools.costCenterReader.list,
    listPrograms: pools.programReader.list,
    listRecentPaid: pools.payableViewStore.listRecentPaid,
    listTopSuppliersWithoutContract: pools.suppliersWithoutContractReader.listTop,
    listDashboardCostCenters: () => {
      const { m1, m2 } = comparisonWindows(clock.now());
      return pools.dashboardCostCentersReader.list({
        m1Start: m1.start,
        m1End: m1.end,
        m2Start: m2.start,
        m2End: m2.end,
      });
    },
    getPayablesSummaryByIds: pools.payableSummaryByIdsView.getPayablesSummaryByIds,
    getDocumentsSummaryByIds: pools.documentSummaryByIdsView.getDocumentsSummaryByIds,
    previewRemittance: previewRemittance({
      preview: pools.remittancePreviewReader,
      cedenteAccounts: pools.cedenteStore,
      batchPlanner: createRemittanceBatchPlanner(),
    }),
    generateRemittance: generateRemittance({
      cedenteAccounts: pools.cedenteStore,
      remittances: pools.remittanceRepo,
      payments: pools.remittancePaymentReader,
      translator: createBradescoMultipagTranslator(),
      storage: pools.vanStorage,
      now: () => clock.now(),
      newRemittanceId: RemittanceIdVo.generate,
      contentHasher,
    }),
    discardRemittance: discardRemittance({
      remittances: pools.remittanceRepo,
      storage: pools.vanStorage,
      now: () => clock.now(),
    }),
    listRemittances: listRemittances({ remittances: pools.remittanceRepo }),
    getRemittance: getRemittance({ remittances: pools.remittanceRepo }),
    downloadRemittanceFile: downloadRemittanceFile({
      remittances: pools.remittanceRepo,
      storage: pools.vanStorage,
      contentHasher,
    }),
    listVanReturnQuarantine: listVanReturnQuarantine({ quarantine: pools.vanReturnQuarantine }),
    resolvePayeeBank: (ref) => composePayeeBank(pools.contractorReadPort, ref),
    resolveUserName: (id) => resolveUserName(pools.authUserReadPort, id),
    resolveCategoryName: async (ref) => {
      if (ref === null) return null;
      const r = await pools.categoryReader.list();
      if (!r.ok) return null;
      return r.value.find((c) => String(c.id) === ref)?.name ?? null;
    },
    resolveTitleTaxonomy: async (payableId) => {
      const r = await pools.payableDocView.findByPayableIds([payableId]);
      if (!r.ok) return null;
      const row = r.value[0];
      if (row === undefined) return null;
      return {
        programRef: row.programRef,
        budgetPlanRef: row.budgetPlanRef,
        costCenterRef: row.costCenterRef,
        categoryRef: row.categoryRef,
        subcategoryRef: row.subcategoryRef,
      };
    },
    shutdown: pools.shutdown,
  };
};

export const buildFinancialHttpDeps = async (
  config: FinancialCompositionConfig,
): Promise<FinancialHttpDeps> => {
  if (config.driver === 'memory') {
    return makeDeps(
      buildMemoryPools(config.contractorReadPort ?? null, config.authUserReadPort ?? null, {
        ...(config.payableViewStore !== undefined
          ? { payableViewStore: config.payableViewStore }
          : {}),
        ...(config.suppliersWithoutContractReader !== undefined
          ? { suppliersWithoutContractReader: config.suppliersWithoutContractReader }
          : {}),
        ...(config.dashboardCostCentersReader !== undefined
          ? { dashboardCostCentersReader: config.dashboardCostCentersReader }
          : {}),
        ...(config.remittancePreviewReader !== undefined
          ? { remittancePreviewReader: config.remittancePreviewReader }
          : {}),
        ...(config.remittancePaymentReader !== undefined
          ? { remittancePaymentReader: config.remittancePaymentReader }
          : {}),
        ...(config.remittanceRepo !== undefined ? { remittanceRepo: config.remittanceRepo } : {}),
        ...(config.vanReturnQuarantine !== undefined
          ? { vanReturnQuarantine: config.vanReturnQuarantine }
          : {}),
        ...(config.taxonomyPaths !== undefined ? { taxonomyPaths: config.taxonomyPaths } : {}),
      }),
      config.clock,
      config.approverAuthorityProxy,
    );
  }

  if (config.writerUrl === undefined || config.writerUrl.length === 0) {
    throw new Error('financial-composition: driver mysql exige writerUrl');
  }
  return makeDeps(await buildMysqlPools(config), config.clock, config.approverAuthorityProxy);
};
