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
  smallint,
  text,
  varchar,
} from 'drizzle-orm/mysql-core';
import { sql } from 'drizzle-orm';

import { eventosProcessados as sharedEventosProcessados } from '#src/shared/persistence/schemas/eventos-processados.ts';

import {
  documentStorageKey,
  opaqueKey,
  sha256HexKey,
  uuidKey,
  uuidKeyFixed,
} from '#src/shared/persistence/identifier-columns.ts';

export const contracts = mysqlTable(
  'ctr_contracts',
  {
    id: uuidKey('id').primaryKey().notNull(),
    sequentialNumber: varchar('sequential_number', { length: 16 }).notNull().unique(),
    title: varchar('title', { length: 255 }).notNull(),
    objective: text('objective').notNull(),
    signedAt: datetime('signed_at', { mode: 'date', fsp: 3 }),
    originalValueCents: bigint('original_value_cents', { mode: 'number' }).notNull(),
    originalPeriodKind: varchar('original_period_kind', { length: 16 }).notNull(),
    originalPeriodStart: date('original_period_start', { mode: 'date' }).notNull(),
    originalPeriodEnd: date('original_period_end', { mode: 'date' }),
    currentValueCents: bigint('current_value_cents', { mode: 'number' }),
    currentPeriodKind: varchar('current_period_kind', { length: 16 }),
    currentPeriodStart: date('current_period_start', { mode: 'date' }),
    currentPeriodEnd: date('current_period_end', { mode: 'date' }),
    status: varchar('status', { length: 16 }).notNull(),
    endedAt: datetime('ended_at', { mode: 'date', fsp: 3 }),
    terminationReason: varchar('termination_reason', { length: 1000 }),
    contractorType: varchar('contractor_type', { length: 16 }).notNull(),
    contractorId: uuidKey('contractor_id').notNull(),
    classification: varchar('classification', { length: 8 }).notNull().default('CT'),
    programId: uuidKey('program_id'),
    budgetPlanId: uuidKey('budget_plan_id'),
    categorizacao: varchar('categorizacao', { length: 255 }),
    centroDeCusto: varchar('centro_de_custo', { length: 255 }),
    costCenterRef: uuidKey('cost_center_ref'),
    categoryRef: uuidKey('category_ref'),
    subcategoryRef: uuidKey('subcategory_ref'),
    observations: varchar('observations', { length: 1000 }),
    email: varchar('email', { length: 255 }),
    telephone: varchar('telephone', { length: 32 }),
  },
  (t) => [
    check(
      'ctr_contracts_original_period_kind_chk',
      sql`${t.originalPeriodKind} IN ('Fixed','Indefinite')`,
    ),
    check(
      'ctr_contracts_contractor_type_chk',
      sql`${t.contractorType} IN ('supplier','financier','collaborator','act')`,
    ),
    check(
      'ctr_contracts_current_period_kind_chk',
      sql`${t.currentPeriodKind} IN ('Fixed','Indefinite')`,
    ),
    check(
      'ctr_contracts_status_chk',
      sql`${t.status} IN ('Pending','Active','Expired','Terminated','Cancelled')`,
    ),

    check('ctr_contracts_classification_chk', sql`${t.classification} IN ('CT','OS')`),

    check(
      'ctr_contracts_pending_consistency_chk',
      sql`(${t.status} IN ('Pending','Cancelled')) = (${t.signedAt} IS NULL AND ${t.currentValueCents} IS NULL AND ${t.currentPeriodKind} IS NULL AND ${t.currentPeriodStart} IS NULL)`,
    ),

    check(
      'ctr_contracts_ended_at_consistency_chk',
      sql`(${t.endedAt} IS NOT NULL) = (${t.status} IN ('Expired','Terminated','Cancelled'))`,
    ),

    check(
      'ctr_contracts_termination_reason_chk',
      sql`${t.terminationReason} IS NULL OR ${t.status} = 'Terminated'`,
    ),

    index('ctr_contracts_status_idx').on(t.status),
    index('ctr_contracts_signed_at_idx').on(t.signedAt),
    index('ctr_contracts_contractor_idx').on(t.contractorId, t.status),

    index('ctr_contracts_expirable_idx').on(t.status, t.currentPeriodKind, t.currentPeriodEnd),
  ],
);

export const ctrContractSeq = mysqlTable('ctr_contract_seq', {
  year: smallint('year', { unsigned: true }).primaryKey().notNull(),
  lastSeq: int('last_seq', { unsigned: true }).notNull().default(0),
});

export const ctrAmendmentSeq = mysqlTable('ctr_amendment_seq', {
  contractId: uuidKey('contract_id').primaryKey().notNull(),
  lastSeq: int('last_seq', { unsigned: true }).notNull().default(0),
});

export const amendments = mysqlTable(
  'ctr_amendments',
  {
    id: uuidKey('id').primaryKey().notNull(),
    contractId: uuidKey('contract_id').notNull(),
    amendmentNumber: varchar('amendment_number', { length: 32 }).notNull(),
    description: varchar('description', { length: 1000 }).notNull(),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
    kind: varchar('kind', { length: 16 }).notNull(),
    impactValueCents: bigint('impact_value_cents', { mode: 'number' }),
    newEndDate: date('new_end_date', { mode: 'date' }),
    status: varchar('status', { length: 16 }).notNull(),
    signedDocumentRef: uuidKey('signed_document_ref'),
    signedAt: datetime('signed_at', { mode: 'date', fsp: 3 }),
    homologatedAt: datetime('homologated_at', { mode: 'date', fsp: 3 }),
    homologatedBy: uuidKey('homologated_by'),
  },
  (t) => [
    check(
      'ctr_amendments_kind_chk',
      sql`${t.kind} IN ('Addition','Suppression','TermChange','Misc')`,
    ),
    check('ctr_amendments_status_chk', sql`${t.status} IN ('Pending','Homologated')`),

    check(
      'ctr_amendments_signed_at_consistency_chk',
      sql`(${t.signedAt} IS NOT NULL) = (${t.signedDocumentRef} IS NOT NULL)`,
    ),

    check(
      'ctr_amendments_homologation_completeness_chk',
      sql`
        ${t.status} <> 'Homologated'
        OR (
          ${t.homologatedAt} IS NOT NULL
          AND ${t.homologatedBy} IS NOT NULL
          AND ${t.signedDocumentRef} IS NOT NULL
        )
      `,
    ),

    index('ctr_amendments_contract_id_idx').on(t.contractId),

    foreignKey({
      name: 'ctr_amend_contract_fk',
      columns: [t.contractId],
      foreignColumns: [contracts.id],
    }),
  ],
);

export const contractHomologatedAmendments = mysqlTable(
  'ctr_contract_homologated_amendments',
  {
    contractId: uuidKey('contract_id').notNull(),
    amendmentId: uuidKey('amendment_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.contractId, t.amendmentId] }),
    foreignKey({
      name: 'ctr_chom_amends_contract_fk',
      columns: [t.contractId],
      foreignColumns: [contracts.id],
    }),
    foreignKey({
      name: 'ctr_chom_amends_amendment_fk',
      columns: [t.amendmentId],
      foreignColumns: [amendments.id],
    }),
  ],
);

export const ctrOutbox = mysqlTable(
  'ctr_outbox',
  {
    eventId: uuidKeyFixed('event_id').primaryKey().notNull(),
    aggregateId: uuidKeyFixed('aggregate_id').notNull(),
    aggregateType: varchar('aggregate_type', { length: 32 }).notNull(),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    schemaVersion: smallint('schema_version').notNull(),
    occurredAt: datetime('occurred_at', { mode: 'date', fsp: 3 }).notNull(),
    enqueuedAt: datetime('enqueued_at', { mode: 'date', fsp: 3 }).notNull(),
    processedAt: datetime('processed_at', { mode: 'date', fsp: 3 }),
    attempts: smallint('attempts').notNull().default(0),
    payload: varchar('payload', { length: 8192 }).notNull(),
  },
  (t) => [
    check('ctr_outbox_attempts_nonneg_chk', sql`${t.attempts} >= 0`),
    check('ctr_outbox_event_type_nonempty_chk', sql`CHAR_LENGTH(${t.eventType}) > 0`),
    check(
      'ctr_outbox_aggregate_type_chk',
      sql`${t.aggregateType} IN ('Contract', 'Amendment', 'Document')`,
    ),
    index('ctr_outbox_processed_at_occurred_at_idx').on(t.processedAt, t.occurredAt),
    index('ctr_outbox_aggregate_id_idx').on(t.aggregateId),
  ],
);

export const ctrOutboxDeadLetter = mysqlTable(
  'ctr_outbox_dead_letter',
  {
    consumerId: opaqueKey('consumer_id').notNull(),
    eventId: uuidKeyFixed('event_id').notNull(),
    aggregateId: uuidKeyFixed('aggregate_id').notNull(),
    aggregateType: varchar('aggregate_type', { length: 32 }).notNull(),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    schemaVersion: smallint('schema_version').notNull(),
    occurredAt: datetime('occurred_at', { mode: 'date', fsp: 3 }).notNull(),
    enqueuedAt: datetime('enqueued_at', { mode: 'date', fsp: 3 }).notNull(),
    failedAt: datetime('failed_at', { mode: 'date', fsp: 3 }).notNull(),
    attempts: smallint('attempts').notNull(),
    lastError: varchar('last_error', { length: 2048 }).notNull(),
    payload: varchar('payload', { length: 8192 }).notNull(),
  },
  (t) => [
    check(
      'ctr_outbox_dlq_aggregate_type_chk',
      sql`${t.aggregateType} IN ('Contract', 'Amendment', 'Document')`,
    ),
    primaryKey({ columns: [t.consumerId, t.eventId] }),
    index('ctr_outbox_dlq_failed_at_idx').on(t.failedAt),
  ],
);

export const ctrDocuments = mysqlTable(
  'ctr_documents',
  {
    id: uuidKeyFixed('id').primaryKey().notNull(),
    parentType: varchar('parent_type', { length: 16 }).notNull(),
    parentId: uuidKeyFixed('parent_id').notNull(),
    categoria: varchar('categoria', { length: 32 }).notNull(),
    fileName: varchar('file_name', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 127 }).notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    hashSha256: sha256HexKey('hash_sha256').notNull(),
    bucket: varchar('bucket', { length: 63 }).notNull(),
    storageKey: documentStorageKey('storage_key').notNull(),
    signedElectronically: boolean('signed_electronically').notNull().default(false),
    version: smallint('version', { unsigned: true }).notNull().default(1),
    uploadedAt: datetime('uploaded_at', { mode: 'date', fsp: 3 }).notNull(),
    uploadedBy: uuidKeyFixed('uploaded_by').notNull(),
    retentionUntil: datetime('retention_until', { mode: 'date', fsp: 3 }),
    status: varchar('status', { length: 16 }).notNull().default('Active'),
    deletedAt: datetime('deleted_at', { mode: 'date', fsp: 3 }),
    deletedBy: uuidKeyFixed('deleted_by'),
    deletedReason: varchar('deleted_reason', { length: 500 }),
    supersededAt: datetime('superseded_at', { mode: 'date', fsp: 3 }),
    supersededBy: uuidKeyFixed('superseded_by'),
    supersededByDocumentId: uuidKeyFixed('superseded_by_document_id'),
  },
  (t) => [
    check('ctr_documents_parent_type_chk', sql`${t.parentType} IN ('Contract','Amendment')`),
    check(
      'ctr_documents_status_chk',
      sql`${t.status} IN ('Active','LogicallyDeleted','Superseded')`,
    ),
    check(
      'ctr_documents_categoria_chk',
      sql`${t.categoria} IN ('signed_contract','signed_amendment','signed_termination','opinion','certificate','justification','technical_attachment','publication','other')`,
    ),
    check('ctr_documents_size_chk', sql`${t.sizeBytes} >= 0`),
    check('ctr_documents_version_chk', sql`${t.version} >= 1`),
    check(
      'ctr_documents_logically_deleted_chk',
      sql`${t.status} <> 'LogicallyDeleted'
          OR (${t.deletedAt} IS NOT NULL AND ${t.deletedBy} IS NOT NULL AND ${t.deletedReason} IS NOT NULL)`,
    ),
    check(
      'ctr_documents_superseded_chk',
      sql`${t.status} <> 'Superseded'
          OR (${t.supersededAt} IS NOT NULL
              AND ${t.supersededBy} IS NOT NULL
              AND ${t.supersededByDocumentId} IS NOT NULL)`,
    ),
    index('ctr_documents_parent_idx').on(t.parentType, t.parentId),
    index('ctr_documents_hash_idx').on(t.hashSha256),
    index('ctr_documents_status_uploaded_idx').on(t.status, t.uploadedAt),
  ],
);

export const eventosProcessados = sharedEventosProcessados;

export const ctrJobRuns = mysqlTable(
  'ctr_job_runs',
  {
    jobName: varchar('job_name', { length: 64 }).notNull(),
    runKey: varchar('run_key', { length: 64 }).notNull(),
    startedAt: datetime('started_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.jobName, t.runKey] })],
);

export type JobRunRow = typeof ctrJobRuns.$inferSelect;
export type NewJobRunRow = typeof ctrJobRuns.$inferInsert;
