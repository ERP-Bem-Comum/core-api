import {
  bigint,
  boolean,
  check,
  date,
  datetime,
  foreignKey,
  index,
  int,
  mysqlTable,
  primaryKey,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { sql, type SQL } from 'drizzle-orm';

import {
  documentStorageKey,
  fiscalIdentityKey,
  objectStorageKey,
  opaqueKey,
  sha256HexKey,
  uuidKey,
} from '#src/shared/persistence/identifier-columns.ts';
import { VAN_STATUS_DETAIL_MAX_LENGTH } from '#src/modules/financial/application/ports/van-status-reader.ts';

export const finDocuments = mysqlTable(
  'fin_documents',
  {
    id: uuidKey('id').primaryKey().notNull(),

    documentNumber: varchar('document_number', { length: 60 }),

    series: varchar('series', { length: 20 }),

    type: varchar('type', { length: 16 }),

    supplierRef: uuidKey('supplier_ref'),

    payeeKind: varchar('payee_kind', { length: 16 }),

    contractRef: uuidKey('contract_ref'),
    budgetPlanRef: uuidKey('budget_plan_ref'),
    categoryRef: uuidKey('category_ref'),
    subcategoryRef: uuidKey('subcategory_ref'),
    costCenterRef: uuidKey('cost_center_ref'),
    programRef: uuidKey('program_ref'),

    debitAccountRef: uuidKey('debit_account_ref'),

    paymentMethod: varchar('payment_method', { length: 24 }),

    grossValue: bigint('gross_value', { mode: 'number' }),
    sourceDiscounts: bigint('source_discounts', { mode: 'number' }).notNull().default(0),
    discounts: bigint('discounts', { mode: 'number' }).notNull().default(0),
    penalty: bigint('penalty', { mode: 'number' }).notNull().default(0),
    interest: bigint('interest', { mode: 'number' }).notNull().default(0),

    netValue: bigint('net_value', { mode: 'number' }),

    status: varchar('status', { length: 24 }).notNull(),

    description: varchar('description', { length: 500 }),

    dueDate: date('due_date', { mode: 'date' }),

    issueDate: date('issue_date', { mode: 'date' }),

    accessKey: varchar('access_key', { length: 44 }),

    competencia: varchar('competencia', { length: 7 }),

    sourceFileBucket: varchar('source_file_bucket', { length: 63 }),
    sourceFileKey: documentStorageKey('source_file_key'),
    sourceFileHashSha256: opaqueKey('source_file_hash_sha256'),
    sourceFileSizeBytes: bigint('source_file_size_bytes', { mode: 'number' }),
    sourceFileMime: varchar('source_file_mime', { length: 127 }),

    readByOcr: boolean('read_by_ocr').notNull().default(false),
    ocrOriginalValue: bigint('ocr_original_value', { mode: 'number' }),
    divergenceDetected: boolean('divergence_detected').notNull().default(false),

    version: int('version').notNull().default(0),

    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
    approvedAt: datetime('approved_at', { mode: 'date', fsp: 3 }),

    approvedBy: uuidKey('approved_by'),

    approverRef: uuidKey('approver_ref'),

    paymentDetail: varchar('payment_detail', { length: 255 }),
  },
  (t) => [
    check(
      'fin_documents_type_chk',
      sql`${t.type} IS NULL OR ${t.type} IN ('NFS-e','DANFE','RPA','Fatura','Boleto','Recibo','Imposto')`,
    ),
    check(
      'fin_documents_payment_method_chk',
      sql`${t.paymentMethod} IS NULL OR ${t.paymentMethod} IN ('TED','TransferenciaBancaria','PIX','Boleto','CartaoCorporativo','Cambio','GuiaRecolhimento','Outro')`,
    ),
    check(
      'fin_documents_payee_kind_chk',
      sql`${t.payeeKind} IS NULL OR ${t.payeeKind} IN ('supplier','financier','act','collaborator')`,
    ),
    check(
      'fin_documents_status_chk',
      sql`${t.status} IN ('Draft','Open','Approved','Transmitted','Refused','Paid','PartiallyReconciled','Reconciled')`,
    ),
    check('fin_documents_gross_value_chk', sql`${t.grossValue} IS NULL OR ${t.grossValue} >= 0`),
    check('fin_documents_net_value_chk', sql`${t.netValue} IS NULL OR ${t.netValue} >= 0`),
    check('fin_documents_source_discounts_chk', sql`${t.sourceDiscounts} >= 0`),
    check('fin_documents_discounts_chk', sql`${t.discounts} >= 0`),
    check('fin_documents_penalty_chk', sql`${t.penalty} >= 0`),
    check('fin_documents_interest_chk', sql`${t.interest} >= 0`),
    check('fin_documents_version_chk', sql`${t.version} >= 0`),

    check(
      'fin_documents_source_file_all_or_none_chk',
      sql`(${t.sourceFileBucket} IS NULL AND ${t.sourceFileKey} IS NULL AND ${t.sourceFileHashSha256} IS NULL AND ${t.sourceFileSizeBytes} IS NULL AND ${t.sourceFileMime} IS NULL) OR (${t.sourceFileBucket} IS NOT NULL AND ${t.sourceFileKey} IS NOT NULL AND ${t.sourceFileHashSha256} IS NOT NULL AND ${t.sourceFileSizeBytes} IS NOT NULL AND ${t.sourceFileMime} IS NOT NULL)`,
    ),
    check(
      'fin_documents_source_file_size_bytes_chk',
      sql`${t.sourceFileSizeBytes} IS NULL OR ${t.sourceFileSizeBytes} > 0`,
    ),

    index('fin_documents_supplier_ref_idx').on(t.supplierRef),
    index('fin_documents_status_idx').on(t.status),
    index('fin_documents_due_date_idx').on(t.dueDate),
    index('fin_documents_issue_date_idx').on(t.issueDate),
    index('fin_documents_doc_number_idx').on(t.documentNumber),
    index('fin_documents_access_key_idx').on(t.accessKey),
    index('fin_documents_supplier_type_number_idx').on(t.supplierRef, t.type, t.documentNumber),
  ],
);

/**
 * Reserva das identidades fiscais de cada documento, uma linha por identidade: a PK `identity_key`
 * impede que dois documentos ocupem a mesma, e a linha sai junto com o documento.
 *
 * @see tests/modules/financial/adapters/persistence/document-identity-reservation.drizzle-mysql.test.ts
 */
export const finDocumentIdentities = mysqlTable(
  'fin_document_identities',
  {
    identityKey: fiscalIdentityKey('identity_key').primaryKey().notNull(),
    documentId: uuidKey('document_id').notNull(),
    kind: varchar('kind', { length: 16 }).notNull(),
  },
  (t) => [
    check('fin_document_identities_kind_chk', sql`${t.kind} IN ('access-key','supplier-number')`),
    foreignKey({
      name: 'fin_document_identities_document_id_fk',
      columns: [t.documentId],
      foreignColumns: [finDocuments.id],
    }).onDelete('cascade'),
    index('fin_document_identities_document_id_idx').on(t.documentId),
  ],
);

export const finPayables = mysqlTable(
  'fin_payables',
  {
    id: uuidKey('id').primaryKey().notNull(),

    documentId: uuidKey('document_id').notNull(),

    kind: varchar('kind', { length: 8 }).notNull(),

    retentionType: varchar('retention_type', { length: 8 }),

    status: varchar('status', { length: 24 }).notNull(),

    value: bigint('value', { mode: 'number' }).notNull(),

    dueDate: date('due_date', { mode: 'date' }).notNull(),

    paymentMethod: varchar('payment_method', { length: 24 }).notNull(),

    paymentDetail: varchar('payment_detail', { length: 255 }),

    paidAt: date('paid_at', { mode: 'date' }),

    paymentMethodChangedAt: datetime('payment_method_changed_at', { mode: 'date', fsp: 3 }),

    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    check('fin_payables_kind_chk', sql`${t.kind} IN ('Parent','Child')`),
    check(
      'fin_payables_retention_type_chk',
      sql`${t.retentionType} IS NULL OR ${t.retentionType} IN ('ISS','IRRF','INSS','CSRF')`,
    ),
    check(
      'fin_payables_status_chk',
      sql`${t.status} IN ('Draft','Open','Approved','Transmitted','Refused','Paid','PartiallyReconciled','Reconciled')`,
    ),
    check(
      'fin_payables_payment_method_chk',
      sql`${t.paymentMethod} IN ('TED','TransferenciaBancaria','PIX','Boleto','CartaoCorporativo','Cambio','GuiaRecolhimento','Outro')`,
    ),
    check('fin_payables_value_chk', sql`${t.value} >= 0`),
    check(
      'fin_payables_child_retention_chk',
      sql`(${t.kind} = 'Child') = (${t.retentionType} IS NOT NULL)`,
    ),
    check('fin_payables_paid_at_chk', sql`${t.status} <> 'Paid' OR ${t.paidAt} IS NOT NULL`),

    foreignKey({
      name: 'fin_payables_document_id_fk',
      columns: [t.documentId],
      foreignColumns: [finDocuments.id],
    }).onDelete('cascade'),

    index('fin_payables_document_id_idx').on(t.documentId),
    index('fin_payables_status_idx').on(t.status),
  ],
);

export const finRetentions = mysqlTable(
  'fin_retentions',
  {
    id: uuidKey('id').primaryKey().notNull(),
    documentId: uuidKey('document_id').notNull(),

    type: varchar('type', { length: 8 }).notNull(),

    base: bigint('base', { mode: 'number' }).notNull(),

    rateBps: int('rate_bps').notNull(),

    value: bigint('value', { mode: 'number' }).notNull(),
  },
  (t) => [
    check('fin_retentions_type_chk', sql`${t.type} IN ('ISS','IRRF','INSS','CSRF')`),
    check('fin_retentions_base_chk', sql`${t.base} >= 0`),
    check('fin_retentions_rate_bps_chk', sql`${t.rateBps} >= 0`),
    check('fin_retentions_value_chk', sql`${t.value} >= 0`),

    foreignKey({
      name: 'fin_retentions_document_id_fk',
      columns: [t.documentId],
      foreignColumns: [finDocuments.id],
    }).onDelete('cascade'),

    index('fin_retentions_document_id_idx').on(t.documentId),
  ],
);

export const finRegisteredTaxes = mysqlTable(
  'fin_registered_taxes',
  {
    id: uuidKey('id').primaryKey().notNull(),
    documentId: uuidKey('document_id').notNull(),

    type: varchar('type', { length: 16 }).notNull(),

    base: bigint('base', { mode: 'number' }).notNull(),
    rateBps: int('rate_bps').notNull(),
    value: bigint('value', { mode: 'number' }).notNull(),
  },
  (t) => [
    check(
      'fin_registered_taxes_type_chk',
      sql`${t.type} IN ('ICMS','IPI','PIS','COFINS','CBS','IBS_Municipal','IBS_Estadual')`,
    ),
    check('fin_registered_taxes_base_chk', sql`${t.base} >= 0`),
    check('fin_registered_taxes_rate_bps_chk', sql`${t.rateBps} >= 0`),
    check('fin_registered_taxes_value_chk', sql`${t.value} >= 0`),

    foreignKey({
      name: 'fin_registered_taxes_document_id_fk',
      columns: [t.documentId],
      foreignColumns: [finDocuments.id],
    }).onDelete('cascade'),

    index('fin_registered_taxes_document_id_idx').on(t.documentId),
  ],
);

export const finDocumentTimeline = mysqlTable(
  'fin_document_timeline',
  {
    id: uuidKey('id').primaryKey().notNull(),

    eventId: uuidKey('event_id').notNull(),

    documentId: uuidKey('document_id').notNull(),

    targetKind: varchar('target_kind', { length: 8 }).notNull(),

    targetId: uuidKey('target_id').notNull(),

    eventType: varchar('event_type', { length: 40 }).notNull(),

    occurredAt: datetime('occurred_at', { mode: 'date', fsp: 3 }).notNull(),

    actorRef: uuidKey('actor_ref'),

    reason: varchar('reason', { length: 500 }),
  },
  (t) => [
    check('ck_fin_tl_target_kind', sql`${t.targetKind} IN ('Document','Payable')`),
    check(
      'ck_fin_tl_event_type',
      sql`${t.eventType} IN ('DocumentSaved','PayableApproved','ApprovalUndone','DocumentDraftSaved','PayableManuallyPaid','ManualPaymentUndone','PayableTransmitted','PayableReconciled','ReconciliationUndone')`,
    ),

    foreignKey({
      name: 'fin_document_timeline_document_id_fk',
      columns: [t.documentId],
      foreignColumns: [finDocuments.id],
    }).onDelete('cascade'),

    index('idx_fin_tl_doc_time').on(t.documentId, t.occurredAt),

    index('idx_fin_tl_target').on(t.targetId),
  ],
);

export const finTimelineFieldChanges = mysqlTable(
  'fin_timeline_field_changes',
  {
    id: uuidKey('id').primaryKey().notNull(),

    timelineEntryId: uuidKey('timeline_entry_id').notNull(),

    field: varchar('field', { length: 60 }).notNull(),

    beforeValue: text('before_value'),

    afterValue: text('after_value'),
  },
  (t) => [
    foreignKey({
      name: 'fin_timeline_field_changes_entry_id_fk',
      columns: [t.timelineEntryId],
      foreignColumns: [finDocumentTimeline.id],
    }).onDelete('cascade'),

    index('idx_fin_tlfc_entry').on(t.timelineEntryId),
  ],
);

export const finSupplierView = mysqlTable('fin_supplier_view', {
  supplierRef: uuidKey('supplier_ref').primaryKey().notNull(),

  name: varchar('name', { length: 255 }).notNull(),

  document: varchar('document', { length: 20 }).notNull(),

  occurredAt: datetime('occurred_at', { mode: 'date', fsp: 3 }).notNull(),

  updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
});

export const finPayableView = mysqlTable(
  'fin_payable_view',
  {
    payableId: uuidKey('payable_id').primaryKey().notNull(),
    documentId: uuidKey('document_id').notNull(),
    kind: varchar('kind', { length: 10 }).notNull(),
    retentionType: varchar('retention_type', { length: 10 }),
    supplierRef: uuidKey('supplier_ref'),
    contractRef: uuidKey('contract_ref'),
    categoryRef: uuidKey('category_ref'),
    budgetPlanRef: uuidKey('budget_plan_ref'),
    subcategoryRef: uuidKey('subcategory_ref'),
    costCenterRef: uuidKey('cost_center_ref'),
    programRef: uuidKey('program_ref'),
    valueCents: bigint('value_cents', { mode: 'number' }).notNull(),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    status: varchar('status', { length: 12 }).notNull(),
    debitAccountRef: uuidKey('debit_account_ref'),
    paidAt: date('paid_at', { mode: 'string' }),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
    occurredAt: datetime('occurred_at', { mode: 'date', fsp: 3 })
      .notNull()
      .default(sql`'1970-01-01 00:00:00.000'`),
  },
  (t) => [
    index('fin_payable_view_status_idx').on(t.status),
    index('fin_payable_view_cost_center_ref_idx').on(t.costCenterRef),
    index('fin_payable_view_category_ref_idx').on(t.categoryRef),
    index('fin_payable_view_budget_plan_ref_idx').on(t.budgetPlanRef),
    index('fin_payable_view_subcategory_ref_idx').on(t.subcategoryRef),
    index('fin_payable_view_program_ref_idx').on(t.programRef),
    index('fin_payable_view_supplier_ref_idx').on(t.supplierRef),
    index('fin_payable_view_due_date_idx').on(t.dueDate),
    index('fin_payable_view_paid_at_idx').on(t.paidAt),
    check('fin_payable_view_kind_chk', sql`${t.kind} IN ('Parent','Child')`),
    check(
      'fin_payable_view_status_chk',
      sql`${t.status} IN ('Open','Approved','Transmitted','Paid','Cancelled')`,
    ),
    check(
      'fin_payable_view_retention_type_chk',
      sql`${t.retentionType} IS NULL OR ${t.retentionType} IN ('ISS','IRRF','INSS','CSRF')`,
    ),
  ],
);

export type PayableViewRow = typeof finPayableView.$inferSelect;
export type NewPayableViewRow = typeof finPayableView.$inferInsert;

export const finCedenteAccounts = mysqlTable(
  'fin_cedente_accounts',
  {
    id: uuidKey('id').primaryKey().notNull(),
    bankCode: varchar('bank_code', { length: 8 }).notNull(),
    agency: varchar('agency', { length: 12 }).notNull(),
    agencyDigit: varchar('agency_digit', { length: 2 }),
    accountNumber: varchar('account_number', { length: 20 }).notNull(),
    accountDigit: varchar('account_digit', { length: 4 }).notNull(),
    convenio: varchar('convenio', { length: 30 }).notNull(),
    document: varchar('document', { length: 20 }).notNull(),
    status: varchar('status', { length: 8 }).notNull(),
    naturalKeySlot: uuidKey('natural_key_slot').notNull().default('LIVE'),
    nextNsa: int('next_nsa').notNull(),
    type: varchar('type', { length: 16 }),
    typeLabel: varchar('type_label', { length: 120 }),
    nickname: varchar('nickname', { length: 120 }),
    bankName: varchar('bank_name', { length: 120 }),
    openingBalanceCents: bigint('opening_balance_cents', { mode: 'number' }),
    openingBalanceDate: date('opening_balance_date', { mode: 'string' }),
  },
  (t) => [
    check('fin_cedente_accounts_status_chk', sql`${t.status} IN ('Active','Closed','Deleted')`),
    check('fin_cedente_accounts_next_nsa_chk', sql`${t.nextNsa} >= 1`),
    check(
      'fin_cedente_accounts_type_chk',
      sql`${t.type} IS NULL OR ${t.type} IN ('corrente','poupanca','investimento','cartao','outro')`,
    ),
    check(
      'fin_cedente_accounts_status_deleted_chk',
      sql`${t.status} <> 'Deleted' OR ${t.naturalKeySlot} = ${t.id}`,
    ),
    uniqueIndex('fin_cedente_accounts_natural_key_uq').on(
      t.bankCode,
      t.agency,
      t.accountNumber,
      t.accountDigit,
      t.naturalKeySlot,
    ),
  ],
);

export const finConvenioNsa = mysqlTable(
  'fin_convenio_nsa',
  {
    convenio: varchar('convenio', { length: 30 }).primaryKey().notNull(),
    nextNsa: int('next_nsa').notNull(),
  },
  (t) => [check('fin_convenio_nsa_next_nsa_chk', sql`${t.nextNsa} >= 1`)],
);

export type FinConvenioNsaRow = typeof finConvenioNsa.$inferSelect;
export type NewFinConvenioNsaRow = typeof finConvenioNsa.$inferInsert;

export const finBankStatements = mysqlTable(
  'fin_bank_statements',
  {
    id: uuidKey('id').primaryKey().notNull(),
    debitAccountRef: uuidKey('debit_account_ref').notNull(),
    periodStart: datetime('period_start', { mode: 'date', fsp: 3 }).notNull(),
    periodEnd: datetime('period_end', { mode: 'date', fsp: 3 }).notNull(),
    fileName: varchar('file_name', { length: 255 }).notNull(),
    fileFormat: varchar('file_format', { length: 8 }).notNull(),
    fileHash: opaqueKey('file_hash').notNull(),
    openingBalanceCents: bigint('opening_balance_cents', { mode: 'number' }).notNull(),
    closingBalanceCents: bigint('closing_balance_cents', { mode: 'number' }).notNull(),
  },
  (t) => [
    check('fin_bank_statements_file_format_chk', sql`${t.fileFormat} IN ('OFX','CSV','PDF')`),
    index('fin_bank_statements_debit_account_ref_idx').on(t.debitAccountRef),
  ],
);

export const finStatementTransactions = mysqlTable(
  'fin_statement_transactions',
  {
    id: uuidKey('id').primaryKey().notNull(),
    statementId: uuidKey('statement_id').notNull(),
    debitAccountRef: uuidKey('debit_account_ref').notNull(),
    fitid: opaqueKey('fitid').notNull(),
    date: datetime('date', { mode: 'date', fsp: 3 }).notNull(),
    movement: varchar('movement', { length: 8 }).notNull(),
    entryType: varchar('entry_type', { length: 16 }).notNull(),
    payeeName: varchar('payee_name', { length: 255 }).notNull(),
    memo: varchar('memo', { length: 500 }).notNull(),
    valueCents: bigint('value_cents', { mode: 'number' }).notNull(),
    balanceAfterCents: bigint('balance_after_cents', { mode: 'number' }).notNull(),
    reconciliationStatus: varchar('reconciliation_status', { length: 12 }).notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.statementId],
      foreignColumns: [finBankStatements.id],
      name: 'fin_statement_transactions_statement_id_fk',
    }).onDelete('cascade'),
    uniqueIndex('fin_statement_transactions_account_fitid_uq').on(t.debitAccountRef, t.fitid),
    index('fin_statement_transactions_statement_id_idx').on(t.statementId),
    check('fin_statement_transactions_movement_chk', sql`${t.movement} IN ('Debit','Credit')`),
    check(
      'fin_statement_transactions_entry_type_chk',
      sql`${t.entryType} IN ('PIX','TED','DOC','Fee','Boleto','DARF','Investment','Redemption','Transfer','Other')`,
    ),
    check(
      'fin_statement_transactions_recon_status_chk',
      sql`${t.reconciliationStatus} IN ('Pending','Reconciled','ManualEntry')`,
    ),
  ],
);

export const finReconciliations = mysqlTable(
  'fin_reconciliations',
  {
    id: uuidKey('id').primaryKey().notNull(),
    transactionId: uuidKey('transaction_id').notNull(),
    type: varchar('type', { length: 12 }).notNull(),
    status: varchar('status', { length: 8 }).notNull(),
    differenceValueCents: bigint('difference_value_cents', { mode: 'number' }),
    differenceTreatment: varchar('difference_treatment', { length: 10 }),
    reconciledAt: datetime('reconciled_at', { mode: 'date', fsp: 3 }).notNull(),
    reconciledBy: uuidKey('reconciled_by').notNull(),
    undoneAt: datetime('undone_at', { mode: 'date', fsp: 3 }),
    undoneBy: uuidKey('undone_by'),
    undoReason: varchar('undo_reason', { length: 500 }),
  },
  (t) => [
    check(
      'fin_reconciliations_type_chk',
      sql`${t.type} IN ('Individual','Multiple','Partial','ManualEntry')`,
    ),
    check('fin_reconciliations_status_chk', sql`${t.status} IN ('Active','Undone')`),
    check(
      'fin_reconciliations_difference_chk',
      sql`(${t.differenceValueCents} IS NULL AND ${t.differenceTreatment} IS NULL) OR (${t.differenceValueCents} IS NOT NULL AND ${t.differenceTreatment} IN ('Interest','Penalty','Discount','Fee','Partial'))`,
    ),
    index('fin_reconciliations_transaction_id_idx').on(t.transactionId),
  ],
);

export const finReconciliationItems = mysqlTable(
  'fin_reconciliation_items',
  {
    reconciliationId: uuidKey('reconciliation_id').notNull(),
    payableId: uuidKey('payable_id').notNull(),
    reconciledValueCents: bigint('reconciled_value_cents', { mode: 'number' }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.reconciliationId, t.payableId] }),
    foreignKey({
      columns: [t.reconciliationId],
      foreignColumns: [finReconciliations.id],
      name: 'fin_reconciliation_items_reconciliation_id_fk',
    }).onDelete('cascade'),
    index('fin_reconciliation_items_payable_id_idx').on(t.payableId),
  ],
);

export const finRejectedSuggestions = mysqlTable(
  'fin_rejected_suggestions',
  {
    id: uuidKey('id').primaryKey().notNull(),
    transactionId: uuidKey('transaction_id').notNull(),
    payableId: uuidKey('payable_id').notNull(),
    rejectedAt: datetime('rejected_at', { mode: 'date', fsp: 3 }).notNull(),
    rejectedBy: uuidKey('rejected_by').notNull(),
  },
  (t) => [uniqueIndex('fin_rejected_suggestions_tx_payable_uq').on(t.transactionId, t.payableId)],
);

export const finManualEntries = mysqlTable(
  'fin_manual_entries',
  {
    id: uuidKey('id').primaryKey().notNull(),
    reconciliationId: uuidKey('reconciliation_id').notNull(),
    type: varchar('type', { length: 24 }).notNull(),
    valueCents: bigint('value_cents', { mode: 'number' }).notNull(),
    supplierRef: uuidKey('supplier_ref'),
    budgetPlanRef: uuidKey('budget_plan_ref'),
    subcategoryRef: uuidKey('subcategory_ref'),
    categoryRef: uuidKey('category_ref'),
    costCenterRef: uuidKey('cost_center_ref'),
    programRef: uuidKey('program_ref'),
    description: varchar('description', { length: 500 }),
    destinationAccountRef: uuidKey('destination_account_ref'),
    productLabel: varchar('product_label', { length: 120 }),
    documentNumber: varchar('document_number', { length: 60 }),
    documentType: varchar('document_type', { length: 16 }),
    issueDate: date('issue_date', { mode: 'date' }),
    documentValueCents: bigint('document_value_cents', { mode: 'number' }),
  },
  (t) => [
    foreignKey({
      columns: [t.reconciliationId],
      foreignColumns: [finReconciliations.id],
      name: 'fin_manual_entries_reconciliation_id_fk',
    }).onDelete('cascade'),
    check(
      'fin_manual_entries_type_chk',
      sql`${t.type} IN ('Payment','Receipt','Transfer','FeePenaltyInterest','Investment','Redemption')`,
    ),
    check('fin_manual_entries_value_chk', sql`${t.valueCents} > 0`),
    index('fin_manual_entries_reconciliation_id_idx').on(t.reconciliationId),
  ],
);

export const finReconciliationPeriods = mysqlTable(
  'fin_reconciliation_periods',
  {
    id: uuidKey('id').primaryKey().notNull(),
    debitAccountRef: uuidKey('debit_account_ref').notNull(),
    periodStart: date('period_start', { mode: 'date' }).notNull(),
    periodEnd: date('period_end', { mode: 'date' }).notNull(),
    status: varchar('status', { length: 8 }).notNull(),
    closedAt: datetime('closed_at', { mode: 'date', fsp: 3 }),
    closedBy: uuidKey('closed_by'),
  },
  (t) => [
    check('fin_reconciliation_periods_status_chk', sql`${t.status} IN ('Open','Closed')`),
    uniqueIndex('fin_reconciliation_periods_account_range_uq').on(
      t.debitAccountRef,
      t.periodStart,
      t.periodEnd,
    ),
  ],
);

export const finExpectedCounterpart = mysqlTable(
  'fin_expected_counterpart',
  {
    id: uuidKey('id').primaryKey().notNull(),
    destinationAccountRef: uuidKey('destination_account_ref').notNull(),
    originAccountRef: uuidKey('origin_account_ref').notNull(),
    originReconciliationRef: uuidKey('origin_reconciliation_ref').notNull(),
    originTransactionRef: uuidKey('origin_transaction_ref').notNull(),
    type: varchar('type', { length: 20 }).notNull(),
    productLabel: varchar('product_label', { length: 120 }),
    movement: varchar('movement', { length: 8 }).notNull(),
    valueCents: bigint('value_cents', { mode: 'number' }).notNull(),
    expectedDate: date('expected_date', { mode: 'date' }).notNull(),
    status: varchar('status', { length: 12 }).notNull(),
    matchedTransactionRef: uuidKey('matched_transaction_ref'),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    check(
      'fin_expected_counterpart_type_chk',
      sql`${t.type} IN ('Transfer','Investment','Redemption')`,
    ),
    check('fin_expected_counterpart_movement_chk', sql`${t.movement} IN ('Debit','Credit')`),
    check(
      'fin_expected_counterpart_status_chk',
      sql`${t.status} IN ('Pending','Matched','Discarded')`,
    ),
    check('fin_expected_counterpart_value_chk', sql`${t.valueCents} > 0`),
    index('fin_expected_counterpart_destination_status_idx').on(t.destinationAccountRef, t.status),
    index('fin_expected_counterpart_origin_reconciliation_idx').on(t.originReconciliationRef),
  ],
);

export type DocumentRow = typeof finDocuments.$inferSelect;
export type NewDocumentRow = typeof finDocuments.$inferInsert;

export type PayableRow = typeof finPayables.$inferSelect;
export type NewPayableRow = typeof finPayables.$inferInsert;

export type RetentionRow = typeof finRetentions.$inferSelect;
export type NewRetentionRow = typeof finRetentions.$inferInsert;

export type RegisteredTaxRow = typeof finRegisteredTaxes.$inferSelect;
export type NewRegisteredTaxRow = typeof finRegisteredTaxes.$inferInsert;

export type TimelineEntryRow = typeof finDocumentTimeline.$inferSelect;
export type NewTimelineEntryRow = typeof finDocumentTimeline.$inferInsert;

export type TimelineFieldChangeRow = typeof finTimelineFieldChanges.$inferSelect;
export type NewTimelineFieldChangeRow = typeof finTimelineFieldChanges.$inferInsert;

export type SupplierViewRow = typeof finSupplierView.$inferSelect;
export type NewSupplierViewRow = typeof finSupplierView.$inferInsert;

export type CedenteAccountRow = typeof finCedenteAccounts.$inferSelect;
export type NewCedenteAccountRow = typeof finCedenteAccounts.$inferInsert;

export type BankStatementRow = typeof finBankStatements.$inferSelect;
export type NewBankStatementRow = typeof finBankStatements.$inferInsert;

export type StatementTransactionRow = typeof finStatementTransactions.$inferSelect;
export type NewStatementTransactionRow = typeof finStatementTransactions.$inferInsert;

export type ReconciliationRow = typeof finReconciliations.$inferSelect;
export type NewReconciliationRow = typeof finReconciliations.$inferInsert;

export type ReconciliationItemRow = typeof finReconciliationItems.$inferSelect;
export type NewReconciliationItemRow = typeof finReconciliationItems.$inferInsert;

export type RejectedSuggestionRow = typeof finRejectedSuggestions.$inferSelect;
export type NewRejectedSuggestionRow = typeof finRejectedSuggestions.$inferInsert;

export type ManualEntryRow = typeof finManualEntries.$inferSelect;
export type NewManualEntryRow = typeof finManualEntries.$inferInsert;

export type ReconciliationPeriodRow = typeof finReconciliationPeriods.$inferSelect;
export type NewReconciliationPeriodRow = typeof finReconciliationPeriods.$inferInsert;

export type ExpectedCounterpartRow = typeof finExpectedCounterpart.$inferSelect;
export type NewExpectedCounterpartRow = typeof finExpectedCounterpart.$inferInsert;

export const finCategories = mysqlTable(
  'fin_categories',
  {
    id: uuidKey('id').primaryKey().notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    group: varchar('group', { length: 12 }).notNull(),
    active: boolean('active').notNull().default(true),
    parentId: uuidKey('parent_id'),
    costCenterId: uuidKey('cost_center_id'),
  },
  (t) => [
    check('fin_categories_group_chk', sql`${t.group} IN ('despesa','receita','ajuste')`),
    index('fin_categories_group_name_idx').on(t.group, t.name),
    index('fin_categories_active_idx').on(t.active),
    index('fin_categories_parent_id_idx').on(t.parentId),
    index('fin_categories_cost_center_id_idx').on(t.costCenterId),
  ],
);

export type CategoryRow = typeof finCategories.$inferSelect;
export type NewCategoryRow = typeof finCategories.$inferInsert;

export const finCostCenters = mysqlTable(
  'fin_cost_centers',
  {
    id: uuidKey('id').primaryKey().notNull(),
    code: varchar('code', { length: 20 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    active: boolean('active').notNull().default(true),
  },
  (t) => [
    index('fin_cost_centers_code_idx').on(t.code),
    index('fin_cost_centers_active_idx').on(t.active),
  ],
);

export type CostCenterRow = typeof finCostCenters.$inferSelect;
export type NewCostCenterRow = typeof finCostCenters.$inferInsert;

/**
 * FONTE ÚNICA dos agregados que podem publicar no outbox do Financeiro.
 *
 * Existe porque a lista viver escrita à mão em dois CHECKs custou um CI vermelho: `RemittanceEvent`
 * entrou na union de eventos, o TypeScript aprovou, e todo `save` de remessa passou a reverter em
 * runtime contra a constraint. O `Result` do repo devolvia erro de persistência sem dizer que a
 * causa era um valor não previsto pelo banco.
 *
 * Consumida pelos dois CHECKs (tabela e DLQ) e pelo `extractAggregateInfo` do helper, que a usa
 * como TIPO — então um agregado novo que não esteja aqui **não compila**. O que o compilador não
 * alcança é "esqueci de rodar `db:generate`"; disso cuida
 * `tests/cleanup/outbox-aggregate-types-in-check.test.ts`.
 *
 * ⚠️ Acrescentar valor aqui EXIGE `pnpm run db:generate:financial` — a constraint vive no banco.
 */
export const FIN_OUTBOX_AGGREGATE_TYPES = [
  'Document',
  'Reconciliation',
  'Statement',
  'ReconciliationPeriod',
  'ExpectedCounterpart',
  'Remittance',
] as const;

export type FinOutboxAggregateType = (typeof FIN_OUTBOX_AGGREGATE_TYPES)[number];

const aggregateTypeSqlList = (): SQL =>
  sql.raw(FIN_OUTBOX_AGGREGATE_TYPES.map((t) => `'${t}'`).join(', '));
export const finOutbox = mysqlTable(
  'fin_outbox',
  {
    eventId: uuidKey('event_id').primaryKey().notNull(),
    aggregateId: uuidKey('aggregate_id').notNull(),
    aggregateType: varchar('aggregate_type', { length: 32 }).notNull(),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    schemaVersion: int('schema_version').notNull(),
    occurredAt: datetime('occurred_at', { mode: 'date', fsp: 3 }).notNull(),
    enqueuedAt: datetime('enqueued_at', { mode: 'date', fsp: 3 }).notNull(),
    processedAt: datetime('processed_at', { mode: 'date', fsp: 3 }),
    attempts: int('attempts').notNull().default(0),
    payload: varchar('payload', { length: 8192 }).notNull(),
  },
  (t) => [
    check('fin_outbox_attempts_nonneg_chk', sql`${t.attempts} >= 0`),
    check('fin_outbox_event_type_nonempty_chk', sql`CHAR_LENGTH(${t.eventType}) > 0`),
    check('fin_outbox_aggregate_type_chk', sql`${t.aggregateType} IN (${aggregateTypeSqlList()})`),
    index('fin_outbox_processed_at_occurred_at_idx').on(t.processedAt, t.occurredAt),
    index('fin_outbox_aggregate_id_idx').on(t.aggregateId),
  ],
);

export type FinOutboxRow = typeof finOutbox.$inferSelect;
export type NewFinOutboxRow = typeof finOutbox.$inferInsert;

export const finOutboxDeadLetter = mysqlTable(
  'fin_outbox_dead_letter',
  {
    consumerId: opaqueKey('consumer_id').notNull(),
    eventId: uuidKey('event_id').notNull(),
    aggregateId: uuidKey('aggregate_id').notNull(),
    aggregateType: varchar('aggregate_type', { length: 32 }).notNull(),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    schemaVersion: int('schema_version').notNull(),
    occurredAt: datetime('occurred_at', { mode: 'date', fsp: 3 }).notNull(),
    enqueuedAt: datetime('enqueued_at', { mode: 'date', fsp: 3 }).notNull(),
    failedAt: datetime('failed_at', { mode: 'date', fsp: 3 }).notNull(),
    attempts: int('attempts').notNull(),
    lastError: varchar('last_error', { length: 2048 }).notNull(),
    payload: varchar('payload', { length: 8192 }).notNull(),
  },
  (t) => [
    check('fin_outbox_dl_attempts_nonneg_chk', sql`${t.attempts} >= 0`),
    check(
      'fin_outbox_dl_aggregate_type_chk',
      sql`${t.aggregateType} IN (${aggregateTypeSqlList()})`,
    ),
    primaryKey({ columns: [t.consumerId, t.eventId] }),
    index('fin_outbox_dl_failed_at_idx').on(t.failedAt),
  ],
);

export type FinOutboxDeadLetterRow = typeof finOutboxDeadLetter.$inferSelect;
export type NewFinOutboxDeadLetterRow = typeof finOutboxDeadLetter.$inferInsert;

export const finRemittances = mysqlTable(
  'fin_remittances',
  {
    id: uuidKey('id').primaryKey().notNull(),
    cedenteAccountId: uuidKey('cedente_account_id').notNull(),
    nsa: int('nsa').notNull(),
    fileName: varchar('file_name', { length: 128 }).notNull(),
    contentHash: varchar('content_hash', { length: 64 }).notNull(),
    status: varchar('status', { length: 16 }).notNull(),
    generatedAt: datetime('generated_at', { mode: 'string', fsp: 3 }).notNull(),
    settledAt: datetime('settled_at', { mode: 'string', fsp: 3 }),
    detail: varchar('detail', { length: VAN_STATUS_DETAIL_MAX_LENGTH }),
  },
  (t) => [
    check(
      'fin_remittances_status_chk',
      sql`${t.status} IN ('Queued','Transmitted','Failed','Discarded')`,
    ),
    check('fin_remittances_nsa_range_chk', sql`${t.nsa} >= 1 AND ${t.nsa} <= 999999`),
    uniqueIndex('fin_remittances_account_nsa_uq').on(t.cedenteAccountId, t.nsa),
    uniqueIndex('fin_remittances_file_name_uq').on(t.fileName),
    index('fin_remittances_status_idx').on(t.status),
  ],
);

export type FinRemittanceRow = typeof finRemittances.$inferSelect;
export type NewFinRemittanceRow = typeof finRemittances.$inferInsert;

export const finRemittanceDocuments = mysqlTable(
  'fin_remittance_documents',
  {
    remittanceId: uuidKey('remittance_id').notNull(),
    documentId: uuidKey('document_id').notNull(),
    yourNumber: varchar('your_number', { length: 20 }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.remittanceId, t.documentId] }),
    index('fin_remittance_documents_document_idx').on(t.documentId),
    uniqueIndex('fin_remittance_documents_your_number_uk').on(t.yourNumber),
  ],
);

export type FinRemittanceDocumentRow = typeof finRemittanceDocuments.$inferSelect;
export type NewFinRemittanceDocumentRow = typeof finRemittanceDocuments.$inferInsert;

export const finRemittancePayables = mysqlTable(
  'fin_remittance_payables',
  {
    remittanceId: uuidKey('remittance_id').notNull(),
    payableId: uuidKey('payable_id').notNull(),
    documentId: uuidKey('document_id').notNull(),
    yourNumber: varchar('your_number', { length: 20 }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.remittanceId, t.payableId] }),
    foreignKey({
      name: 'fin_remittance_payables_remittance_id_fk',
      columns: [t.remittanceId],
      foreignColumns: [finRemittances.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fin_remittance_payables_payable_id_fk',
      columns: [t.payableId],
      foreignColumns: [finPayables.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fin_remittance_payables_document_id_fk',
      columns: [t.documentId],
      foreignColumns: [finDocuments.id],
    }).onDelete('restrict'),
    index('fin_remittance_payables_payable_idx').on(t.payableId),
    index('fin_remittance_payables_document_idx').on(t.documentId),
    uniqueIndex('fin_remittance_payables_your_number_uk').on(t.yourNumber),
  ],
);

export type FinRemittancePayableRow = typeof finRemittancePayables.$inferSelect;
export type NewFinRemittancePayableRow = typeof finRemittancePayables.$inferInsert;

export const finVanReturnQuarantine = mysqlTable(
  'fin_van_return_quarantine',
  {
    objectKey: objectStorageKey('object_key').primaryKey().notNull(),
    reason: varchar('reason', { length: 32 }).notNull(),
    observedSha256: sha256HexKey('observed_sha256').notNull(),
    expectedSha256: sha256HexKey('expected_sha256'),
    firstSeenAt: datetime('first_seen_at', { mode: 'string', fsp: 3 }).notNull(),
    lastSeenAt: datetime('last_seen_at', { mode: 'string', fsp: 3 }).notNull(),
    releasedAt: datetime('released_at', { mode: 'string', fsp: 3 }),
  },
  (t) => [
    check(
      'fin_van_return_quarantine_reason_chk',
      sql`${t.reason} IN ('missing-provenance','hash-mismatch','origin-not-logged')`,
    ),
    index('fin_van_return_quarantine_released_idx').on(t.releasedAt),
  ],
);

export type FinVanReturnQuarantineRow = typeof finVanReturnQuarantine.$inferSelect;
export type NewFinVanReturnQuarantineRow = typeof finVanReturnQuarantine.$inferInsert;
