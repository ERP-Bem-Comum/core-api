import {
  boolean,
  check,
  date,
  datetime,
  index,
  int,
  mysqlTable,
  smallint,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { sql } from 'drizzle-orm';
import { primaryKey } from 'drizzle-orm/mysql-core';

import { cnpjKey, cpfKey, opaqueKey, uuidKey } from '#src/shared/persistence/identifier-columns.ts';

export const parFinanciers = mysqlTable(
  'par_financiers',
  {
    id: uuidKey('id').primaryKey().notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    corporateName: varchar('corporate_name', { length: 255 }).notNull(),
    legalRepresentative: varchar('legal_representative', { length: 255 }).notNull(),
    cnpj: cnpjKey('cnpj').notNull(),
    telephone: varchar('telephone', { length: 30 }).notNull(),
    address: varchar('address', { length: 500 }).notNull(),
    bankAccountBank: varchar('bank_account_bank', { length: 50 }),
    bankAccountAgency: varchar('bank_account_agency', { length: 20 }),
    bankAccountNumber: varchar('bank_account_number', { length: 30 }),
    bankAccountCheckDigit: varchar('bank_account_check_digit', { length: 5 }),
    pixKeyType: varchar('pix_key_type', { length: 20 }),
    pixKey: varchar('pix_key', { length: 255 }),
    active: boolean('active').notNull().default(true),
    deactivatedAt: datetime('deactivated_at', { mode: 'date', fsp: 3 }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    check(
      'par_financiers_active_consistency_chk',
      sql`(${t.active} = FALSE) = (${t.deactivatedAt} IS NOT NULL)`,
    ),
    check(
      'par_financiers_bank_block_chk',
      sql`(${t.bankAccountBank} IS NULL) = (${t.bankAccountAgency} IS NULL)
        AND (${t.bankAccountBank} IS NULL) = (${t.bankAccountNumber} IS NULL)
        AND (${t.bankAccountBank} IS NULL) = (${t.bankAccountCheckDigit} IS NULL)`,
    ),
    check('par_financiers_pix_block_chk', sql`(${t.pixKeyType} IS NULL) = (${t.pixKey} IS NULL)`),
    uniqueIndex('par_financiers_cnpj_idx').on(t.cnpj),
  ],
);

export type FinancierRow = typeof parFinanciers.$inferSelect;
export type NewFinancierRow = typeof parFinanciers.$inferInsert;

export const parSuppliers = mysqlTable(
  'par_suppliers',
  {
    id: uuidKey('id').primaryKey().notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    document: cnpjKey('document').notNull(),
    corporateName: varchar('corporate_name', { length: 255 }),
    fantasyName: varchar('fantasy_name', { length: 255 }),
    serviceCategory: varchar('service_category', { length: 50 }).notNull(),
    active: boolean('active').notNull().default(true),
    deactivatedAt: datetime('deactivated_at', { mode: 'date', fsp: 3 }),
    bankAccountBank: varchar('bank_account_bank', { length: 50 }),
    bankAccountAgency: varchar('bank_account_agency', { length: 20 }),
    bankAccountNumber: varchar('bank_account_number', { length: 30 }),
    bankAccountCheckDigit: varchar('bank_account_check_digit', { length: 5 }),
    pixKeyType: varchar('pix_key_type', { length: 20 }),
    pixKey: varchar('pix_key', { length: 255 }),
    serviceRating: varchar('service_rating', { length: 16 }),
    ratingComment: varchar('rating_comment', { length: 1000 }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    check(
      'par_suppliers_active_consistency_chk',
      sql`(${t.active} = FALSE) = (${t.deactivatedAt} IS NOT NULL)`,
    ),
    check(
      'par_suppliers_payment_target_chk',
      sql`(${t.bankAccountBank} IS NOT NULL) OR (${t.pixKey} IS NOT NULL)`,
    ),
    check(
      'par_suppliers_bank_block_chk',
      sql`(${t.bankAccountBank} IS NULL) = (${t.bankAccountAgency} IS NULL)
        AND (${t.bankAccountBank} IS NULL) = (${t.bankAccountNumber} IS NULL)
        AND (${t.bankAccountBank} IS NULL) = (${t.bankAccountCheckDigit} IS NULL)`,
    ),
    check('par_suppliers_pix_block_chk', sql`(${t.pixKeyType} IS NULL) = (${t.pixKey} IS NULL)`),
    check(
      'par_suppliers_service_rating_chk',
      sql`${t.serviceRating} IS NULL OR ${t.serviceRating} IN ('RUIM','REGULAR','BOM','OTIMO')`,
    ),
    check(
      'par_suppliers_pf_corporate_name_chk',
      sql`(CHAR_LENGTH(${t.document}) = 11) = (${t.corporateName} IS NULL)`,
    ),
    check(
      'par_suppliers_pf_fantasy_name_chk',
      sql`(CHAR_LENGTH(${t.document}) = 11) = (${t.fantasyName} IS NULL)`,
    ),
    uniqueIndex('par_suppliers_document_idx').on(t.document),
  ],
);

export type SupplierRow = typeof parSuppliers.$inferSelect;
export type NewSupplierRow = typeof parSuppliers.$inferInsert;

export const parCollaborators = mysqlTable(
  'par_collaborators',
  {
    id: uuidKey('id').primaryKey().notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    cpf: cpfKey('cpf').notNull(),
    occupationArea: varchar('occupation_area', { length: 10 }).notNull(),
    role: varchar('role', { length: 255 }).notNull(),
    startOfContract: datetime('start_of_contract', { mode: 'date', fsp: 3 }).notNull(),
    employmentRelationship: varchar('employment_relationship', { length: 5 }).notNull(),
    registrationStatus: varchar('registration_status', { length: 20 }).notNull(),
    rg: varchar('rg', { length: 20 }),
    dateOfBirth: datetime('date_of_birth', { mode: 'date', fsp: 3 }),
    genderIdentity: varchar('gender_identity', { length: 30 }),
    genderIdentityDescription: varchar('gender_identity_description', { length: 255 }),
    race: varchar('race', { length: 30 }),
    education: varchar('education', { length: 30 }),
    foodCategory: varchar('food_category', { length: 30 }),
    foodCategoryDescription: varchar('food_category_description', { length: 255 }),
    completeAddress: varchar('complete_address', { length: 500 }),
    telephone: varchar('telephone', { length: 30 }),
    emergencyContactName: varchar('emergency_contact_name', { length: 255 }),
    emergencyContactTelephone: varchar('emergency_contact_telephone', { length: 30 }),
    allergies: varchar('allergies', { length: 500 }),
    biography: varchar('biography', { length: 2000 }),
    experienceInThePublicSector: boolean('experience_in_the_public_sector'),
    sex: varchar('sex', { length: 1 }),
    maritalStatus: varchar('marital_status', { length: 20 }),
    hasChildren: boolean('has_children'),
    childrenCount: int('children_count'),
    childrenAges: varchar('children_ages', { length: 100 }),
    pwdAnswer: varchar('pwd_answer', { length: 30 }),
    pwdTypes: varchar('pwd_types', { length: 120 }),
    pwdDescription: varchar('pwd_description', { length: 255 }),
    isOnLeave: boolean('is_on_leave'),
    leaveDuration: varchar('leave_duration', { length: 50 }),
    leaveRenewable: boolean('leave_renewable'),
    leaveRenewalDuration: varchar('leave_renewal_duration', { length: 50 }),
    publicSectorExperienceDuration: varchar('public_sector_experience_duration', { length: 50 }),
    territoryUf: varchar('territory_uf', { length: 2 }),
    territoryMunicipality: varchar('territory_municipality', { length: 255 }),
    bankAccountBank: varchar('bank_account_bank', { length: 50 }),
    bankAccountAgency: varchar('bank_account_agency', { length: 20 }),
    bankAccountNumber: varchar('bank_account_number', { length: 30 }),
    bankAccountCheckDigit: varchar('bank_account_check_digit', { length: 5 }),
    pixKeyType: varchar('pix_key_type', { length: 20 }),
    pixKey: varchar('pix_key', { length: 255 }),
    active: boolean('active').notNull().default(true),
    disableBy: varchar('disable_by', { length: 40 }),
    deactivatedAt: datetime('deactivated_at', { mode: 'date', fsp: 3 }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    check(
      'par_collaborators_soft_delete_chk',
      sql`((${t.active} = FALSE) = (${t.deactivatedAt} IS NOT NULL))
        AND ((${t.active} = FALSE) = (${t.disableBy} IS NOT NULL))`,
    ),
    check(
      'par_collaborators_bank_block_chk',
      sql`(${t.bankAccountBank} IS NULL) = (${t.bankAccountAgency} IS NULL)
        AND (${t.bankAccountBank} IS NULL) = (${t.bankAccountNumber} IS NULL)
        AND (${t.bankAccountBank} IS NULL) = (${t.bankAccountCheckDigit} IS NULL)`,
    ),
    check(
      'par_collaborators_pix_block_chk',
      sql`(${t.pixKeyType} IS NULL) = (${t.pixKey} IS NULL)`,
    ),
    uniqueIndex('par_collaborators_cpf_idx').on(t.cpf),
    uniqueIndex('par_collaborators_email_idx').on(t.email),
  ],
);

export type CollaboratorRow = typeof parCollaborators.$inferSelect;
export type NewCollaboratorRow = typeof parCollaborators.$inferInsert;

export const parCollaboratorHistory = mysqlTable(
  'par_collaborator_history',
  {
    id: uuidKey('id').primaryKey().notNull(),
    collaboratorId: uuidKey('collaborator_id').notNull(),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    fieldName: varchar('field_name', { length: 100 }).notNull(),
    fieldLabel: varchar('field_label', { length: 100 }).notNull(),
    valueBefore: varchar('value_before', { length: 1000 }),
    valueAfter: varchar('value_after', { length: 1000 }),
    occurredAt: datetime('occurred_at', { mode: 'date', fsp: 3 }).notNull(),
    changedByUserId: uuidKey('changed_by_user_id'),
    changedByName: varchar('changed_by_name', { length: 128 }),
  },
  (t) => [
    index('par_collaborator_history_collab_date_idx').on(t.collaboratorId, t.occurredAt),
    uniqueIndex('par_collaborator_history_idem_idx').on(
      t.collaboratorId,
      t.occurredAt,
      t.fieldName,
    ),
  ],
);

export type CollaboratorHistoryRow = typeof parCollaboratorHistory.$inferSelect;
export type NewCollaboratorHistoryRow = typeof parCollaboratorHistory.$inferInsert;

export const parInviteTokens = mysqlTable(
  'par_invite_tokens',
  {
    id: uuidKey('id').primaryKey().notNull(),
    collaboratorId: uuidKey('collaborator_id').notNull(),
    tokenHash: opaqueKey('token_hash').notNull(),
    issuedAt: datetime('issued_at', { mode: 'date', fsp: 3 }).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }).notNull(),
    usedAt: datetime('used_at', { mode: 'date', fsp: 3 }),
  },
  (t) => [
    uniqueIndex('par_invite_tokens_token_hash_idx').on(t.tokenHash),
    index('par_invite_tokens_collaborator_idx').on(t.collaboratorId),
  ],
);

export type InviteTokenRow = typeof parInviteTokens.$inferSelect;
export type NewInviteTokenRow = typeof parInviteTokens.$inferInsert;

export const parContractCountView = mysqlTable('par_contract_count_view', {
  contractorRef: uuidKey('contractor_ref').primaryKey().notNull(),
  activeCount: int('active_count').notNull().default(0),
});

export type ContractCountRow = typeof parContractCountView.$inferSelect;
export type NewContractCountRow = typeof parContractCountView.$inferInsert;

export const parContractCountProcessed = mysqlTable('par_contract_count_processed', {
  eventId: uuidKey('event_id').primaryKey().notNull(),
  processedAt: datetime('processed_at', { mode: 'date', fsp: 3 }).notNull(),
});

export type ContractCountProcessedRow = typeof parContractCountProcessed.$inferSelect;

export const parUserProfiles = mysqlTable(
  'par_user_profiles',
  {
    userRef: uuidKey('user_ref').primaryKey().notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    cpf: cpfKey('cpf').notNull(),
    telephone: varchar('telephone', { length: 30 }).notNull(),
    avatarUrl: varchar('avatar_url', { length: 500 }),
    collaboratorRef: uuidKey('collaborator_ref'),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [uniqueIndex('par_user_profiles_cpf_idx').on(t.cpf)],
);

export type UserProfileRow = typeof parUserProfiles.$inferSelect;
export type NewUserProfileRow = typeof parUserProfiles.$inferInsert;

export const parStates = mysqlTable(
  'par_states',
  {
    uf: varchar('uf', { length: 2 }).primaryKey().notNull(),
    active: boolean('active').notNull().default(true),
    deactivatedAt: datetime('deactivated_at', { mode: 'date', fsp: 3 }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    check(
      'par_states_active_consistency_chk',
      sql`(${t.active} = FALSE) = (${t.deactivatedAt} IS NOT NULL)`,
    ),
  ],
);

export type StateRow = typeof parStates.$inferSelect;
export type NewStateRow = typeof parStates.$inferInsert;

export const parMunicipalities = mysqlTable(
  'par_municipalities',
  {
    ibgeCode: varchar('ibge_code', { length: 7 }).primaryKey().notNull(),
    uf: varchar('uf', { length: 2 }).notNull(),
    active: boolean('active').notNull().default(true),
    deactivatedAt: datetime('deactivated_at', { mode: 'date', fsp: 3 }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    check(
      'par_municipalities_active_consistency_chk',
      sql`(${t.active} = FALSE) = (${t.deactivatedAt} IS NOT NULL)`,
    ),
  ],
);

export type MunicipalityRow = typeof parMunicipalities.$inferSelect;
export type NewMunicipalityRow = typeof parMunicipalities.$inferInsert;

export const parActs = mysqlTable(
  'par_acts',
  {
    id: uuidKey('id').primaryKey().notNull(),
    actNumber: varchar('act_number', { length: 60 }).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    cnpj: cnpjKey('cnpj').notNull(),
    corporateName: varchar('corporate_name', { length: 255 }).notNull(),
    fantasyName: varchar('fantasy_name', { length: 255 }).notNull(),
    occupationArea: varchar('occupation_area', { length: 10 }).notNull(),
    legalRepresentative: varchar('legal_representative', { length: 255 }).notNull(),
    validityStart: date('validity_start', { mode: 'date' }).notNull(),
    validityEnd: date('validity_end', { mode: 'date' }).notNull(),
    hasFinancialTransfer: boolean('has_financial_transfer').notNull(),
    bankAccountBank: varchar('bank_account_bank', { length: 50 }),
    bankAccountAgency: varchar('bank_account_agency', { length: 20 }),
    bankAccountNumber: varchar('bank_account_number', { length: 30 }),
    bankAccountCheckDigit: varchar('bank_account_check_digit', { length: 5 }),
    pixKeyType: varchar('pix_key_type', { length: 20 }),
    pixKey: varchar('pix_key', { length: 255 }),
    active: boolean('active').notNull().default(true),
    deactivatedAt: datetime('deactivated_at', { mode: 'date', fsp: 3 }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    check(
      'par_acts_active_consistency_chk',
      sql`(${t.active} = FALSE) = (${t.deactivatedAt} IS NOT NULL)`,
    ),
    check(
      'par_acts_payment_target_chk',
      sql`(${t.hasFinancialTransfer} = FALSE) OR (${t.bankAccountBank} IS NOT NULL) OR (${t.pixKey} IS NOT NULL)`,
    ),
    check(
      'par_acts_bank_block_chk',
      sql`(${t.bankAccountBank} IS NULL) = (${t.bankAccountAgency} IS NULL)
        AND (${t.bankAccountBank} IS NULL) = (${t.bankAccountNumber} IS NULL)
        AND (${t.bankAccountBank} IS NULL) = (${t.bankAccountCheckDigit} IS NULL)`,
    ),
    check('par_acts_pix_block_chk', sql`(${t.pixKeyType} IS NULL) = (${t.pixKey} IS NULL)`),
    uniqueIndex('par_acts_act_number_idx').on(t.actNumber),
  ],
);

export type ActRow = typeof parActs.$inferSelect;
export type NewActRow = typeof parActs.$inferInsert;

export const parOutbox = mysqlTable(
  'par_outbox',
  {
    eventId: uuidKey('event_id').primaryKey().notNull(),
    aggregateId: uuidKey('aggregate_id').notNull(),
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
    check('par_outbox_attempts_nonneg_chk', sql`${t.attempts} >= 0`),
    check('par_outbox_event_type_nonempty_chk', sql`CHAR_LENGTH(${t.eventType}) > 0`),
    check('par_outbox_aggregate_type_chk', sql`${t.aggregateType} IN ('Supplier')`),
    index('par_outbox_processed_at_occurred_at_idx').on(t.processedAt, t.occurredAt),
    index('par_outbox_aggregate_id_idx').on(t.aggregateId),
  ],
);

export type OutboxRow = typeof parOutbox.$inferSelect;
export type NewOutboxRow = typeof parOutbox.$inferInsert;

export const parOutboxDeadLetter = mysqlTable(
  'par_outbox_dead_letter',
  {
    consumerId: opaqueKey('consumer_id').notNull(),
    eventId: uuidKey('event_id').notNull(),
    aggregateId: uuidKey('aggregate_id').notNull(),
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
    check('par_outbox_dlq_aggregate_type_chk', sql`${t.aggregateType} IN ('Supplier')`),
    primaryKey({ columns: [t.consumerId, t.eventId] }),
    index('par_outbox_dlq_failed_at_idx').on(t.failedAt),
  ],
);

export type OutboxDeadLetterRow = typeof parOutboxDeadLetter.$inferSelect;
export type NewOutboxDeadLetterRow = typeof parOutboxDeadLetter.$inferInsert;

export const parEmailOutbox = mysqlTable(
  'par_email_outbox',
  {
    eventId: uuidKey('event_id').primaryKey().notNull(),
    aggregateId: uuidKey('aggregate_id').notNull(),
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
    check('par_email_outbox_attempts_nonneg_chk', sql`${t.attempts} >= 0`),
    check('par_email_outbox_event_type_nonempty_chk', sql`CHAR_LENGTH(${t.eventType}) > 0`),
    check('par_email_outbox_aggregate_type_chk', sql`${t.aggregateType} IN ('Collaborator')`),
    index('par_email_outbox_processed_at_occurred_at_idx').on(t.processedAt, t.occurredAt),
    index('par_email_outbox_aggregate_id_idx').on(t.aggregateId),
  ],
);

export type EmailOutboxRow = typeof parEmailOutbox.$inferSelect;
export type NewEmailOutboxRow = typeof parEmailOutbox.$inferInsert;
