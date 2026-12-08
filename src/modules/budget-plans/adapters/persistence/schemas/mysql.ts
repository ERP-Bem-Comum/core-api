import {
  bigint,
  boolean,
  check,
  datetime,
  foreignKey,
  index,
  int,
  mysqlTable,
  smallint,
  tinyint,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { sql } from 'drizzle-orm';

import { uuidKey, uuidKeyFixed } from '#src/shared/persistence/identifier-columns.ts';

export const budgetPlans = mysqlTable(
  'bgp_budget_plans',
  {
    id: uuidKey('id').primaryKey().notNull(),
    year: int('year').notNull(),
    programRef: uuidKey('program_ref').notNull(),
    versionMajor: int('version_major').notNull(),
    versionMinor: int('version_minor').notNull(),
    status: varchar('status', { length: 16 }).notNull(),
    parentId: uuidKey('parent_id'),
    scenarioName: varchar('scenario_name', { length: 255 }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
    updatedBy: uuidKey('updated_by'),
  },
  (t) => [
    check(
      'bgp_budget_plans_status_chk',
      sql`${t.status} IN ('RASCUNHO','EM_CALIBRACAO','APROVADO')`,
    ),
    uniqueIndex('bgp_budget_plans_year_program_ref_version_uq').on(
      t.year,
      t.programRef,
      t.versionMajor,
      t.versionMinor,
    ),
    index('bgp_budget_plans_status_idx').on(t.status),
    index('bgp_budget_plans_parent_id_idx').on(t.parentId),
    foreignKey({
      name: 'bgp_budget_plans_parent_id_fk',
      columns: [t.parentId],
      foreignColumns: [t.id],
    }).onDelete('restrict'),
  ],
);

export const budgets = mysqlTable(
  'bgp_budgets',
  {
    id: uuidKey('id').primaryKey().notNull(),
    budgetPlanId: uuidKey('budget_plan_id').notNull(),
    partnerKind: varchar('partner_kind', { length: 16 }).notNull(),
    partnerRef: uuidKey('partner_ref').notNull(),
  },
  (t) => [
    check('bgp_budgets_partner_kind_chk', sql`${t.partnerKind} IN ('state','municipality')`),
    uniqueIndex('bgp_budgets_budget_plan_id_partner_kind_partner_ref_uq').on(
      t.budgetPlanId,
      t.partnerKind,
      t.partnerRef,
    ),
    foreignKey({
      name: 'bgp_budgets_budget_plan_id_fk',
      columns: [t.budgetPlanId],
      foreignColumns: [budgetPlans.id],
    }).onDelete('cascade'),
  ],
);

export const bgpOutbox = mysqlTable(
  'bgp_outbox',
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
    check('bgp_outbox_attempts_nonneg_chk', sql`${t.attempts} >= 0`),
    check('bgp_outbox_event_type_nonempty_chk', sql`CHAR_LENGTH(${t.eventType}) > 0`),
    check('bgp_outbox_aggregate_type_chk', sql`${t.aggregateType} IN ('BudgetPlan')`),
    index('bgp_outbox_processed_at_occurred_at_idx').on(t.processedAt, t.occurredAt),
    index('bgp_outbox_aggregate_id_idx').on(t.aggregateId),
  ],
);

export const costCenters = mysqlTable(
  'bgp_cost_centers',
  {
    id: uuidKey('id').primaryKey().notNull(),
    budgetPlanId: uuidKey('budget_plan_id').notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    direction: varchar('direction', { length: 16 }).notNull(),
    active: boolean('active').notNull().default(true),
  },
  (t) => [
    check('bgp_cost_centers_direction_chk', sql`${t.direction} IN ('A PAGAR','A RECEBER')`),
    foreignKey({
      name: 'bgp_cost_centers_budget_plan_id_fk',
      columns: [t.budgetPlanId],
      foreignColumns: [budgetPlans.id],
    }).onDelete('cascade'),
  ],
);

export const categories = mysqlTable(
  'bgp_categories',
  {
    id: uuidKey('id').primaryKey().notNull(),
    costCenterId: uuidKey('cost_center_id').notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    active: boolean('active').notNull().default(true),
  },
  (t) => [
    foreignKey({
      name: 'bgp_categories_cost_center_id_fk',
      columns: [t.costCenterId],
      foreignColumns: [costCenters.id],
    }).onDelete('cascade'),
  ],
);

export const subcategories = mysqlTable(
  'bgp_subcategories',
  {
    id: uuidKey('id').primaryKey().notNull(),
    categoryId: uuidKey('category_id').notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    launchType: varchar('launch_type', { length: 24 }).notNull(),
    active: boolean('active').notNull().default(true),
  },
  (t) => [
    check(
      'bgp_subcategories_launch_type_chk',
      sql`${t.launchType} IN ('IPCA','CAED','DESPESAS_PESSOAIS','DESPESAS_LOGISTICAS')`,
    ),
    foreignKey({
      name: 'bgp_subcategories_category_id_fk',
      columns: [t.categoryId],
      foreignColumns: [categories.id],
    }).onDelete('cascade'),
  ],
);

export const budgetResults = mysqlTable(
  'bgp_budget_results',
  {
    id: uuidKey('id').primaryKey().notNull(),
    budgetId: uuidKey('budget_id').notNull(),
    subcategoryId: uuidKey('subcategory_id').notNull(),
    month: tinyint('month').notNull(),
    model: varchar('model', { length: 24 }).notNull(),
    valueCents: bigint('value_cents', { mode: 'number' }).notNull(),
  },
  (t) => [
    check(
      'bgp_budget_results_model_chk',
      sql`${t.model} IN ('IPCA','CAED','DESPESAS_PESSOAIS','DESPESAS_LOGISTICAS')`,
    ),
    check('bgp_budget_results_month_chk', sql`${t.month} BETWEEN 1 AND 12`),
    uniqueIndex('bgp_budget_results_budget_subcategory_month_uq').on(
      t.budgetId,
      t.subcategoryId,
      t.month,
    ),
    index('bgp_budget_results_subcategory_id_idx').on(t.subcategoryId),
  ],
);

export type BudgetPlanRow = typeof budgetPlans.$inferSelect;
export type NewBudgetPlanRow = typeof budgetPlans.$inferInsert;
export type BudgetRow = typeof budgets.$inferSelect;
export type NewBudgetRow = typeof budgets.$inferInsert;
export type BgpOutboxRow = typeof bgpOutbox.$inferSelect;
export type NewBgpOutboxRow = typeof bgpOutbox.$inferInsert;
export type CostCenterRow = typeof costCenters.$inferSelect;
export type NewCostCenterRow = typeof costCenters.$inferInsert;
export type CategoryRow = typeof categories.$inferSelect;
export type NewCategoryRow = typeof categories.$inferInsert;
export type SubcategoryRow = typeof subcategories.$inferSelect;
export type NewSubcategoryRow = typeof subcategories.$inferInsert;
export type BudgetResultRow = typeof budgetResults.$inferSelect;
export type NewBudgetResultRow = typeof budgetResults.$inferInsert;
