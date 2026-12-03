import {
  bigint,
  check,
  datetime,
  foreignKey,
  index,
  int,
  mysqlTable,
  primaryKey,
  smallint,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { sql } from 'drizzle-orm';

import {
  opaqueKey,
  permissionKey,
  sha256HexKey,
  uuidKey,
} from '#src/shared/persistence/identifier-columns.ts';

export const authPermission = mysqlTable(
  'auth_permission',
  {
    id: uuidKey('id').primaryKey().notNull(),
    name: permissionKey('name').notNull(),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    check(
      'auth_permission_name_format_chk',
      sql`REGEXP_LIKE(${t.name}, '^[a-z0-9]+(-[a-z0-9]+)*:[a-z0-9]+(-[a-z0-9]+)*$')`,
    ),
    uniqueIndex('auth_permission_name_idx').on(t.name),
  ],
);

export const authRole = mysqlTable(
  'auth_role',
  {
    id: uuidKey('id').primaryKey().notNull(),
    name: varchar('name', { length: 64 }).notNull(),
    description: varchar('description', { length: 255 }),
    status: varchar('status', { length: 16 }).notNull().default('active'),
    approvalLimitCents: bigint('approval_limit_cents', { mode: 'number' }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    check('auth_role_name_nonempty_chk', sql`CHAR_LENGTH(${t.name}) > 0`),
    check('auth_role_status_chk', sql`${t.status} IN ('active','archived')`),
    uniqueIndex('auth_role_name_idx').on(t.name),
  ],
);

/**
 * Nomes dos índices UNIQUE de `auth_user`, numa fonte única.
 *
 * Não é cosmético: estes nomes são **contrato de runtime**. O errno 1062 do MySQL não diz qual
 * unicidade quebrou — quem distingue é o nome do índice dentro da `sqlMessage`, e é por ele que
 * os adapters decidem entre erro nomeado (`email-already-registered`, `cpf-already-registered`)
 * e falha de infra. Com o nome escrito à mão em cada adapter, um `drizzle-kit generate` que
 * renomeie o índice passaria no gate e quebraria a tradução em silêncio: o 409 viraria 503/500.
 *
 * Quem consome: `user-repository.drizzle.ts`.
 * Cobrado por `tests/modules/auth/adapters/persistence/schema-hardening.test.ts` (CA9/CA10).
 */
export const AUTH_USER_UNIQUE_INDEX = {
  email: 'auth_user_email_idx',
  cpf: 'auth_user_cpf_idx',
} as const;

export const authUser = mysqlTable(
  'auth_user',
  {
    id: uuidKey('id').primaryKey().notNull(),
    email: varchar('email', { length: 254 }).notNull(),
    passwordHash: varchar('password_hash', { length: 255 }),
    status: varchar('status', { length: 16 }).notNull(),
    disabledAt: datetime('disabled_at', { mode: 'date', fsp: 3 }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
    name: varchar('name', { length: 128 }),
    cpf: varchar('cpf', { length: 11 }),
    telephone: varchar('telephone', { length: 13 }),
    imageUrl: varchar('image_url', { length: 1024 }),
    collaboratorId: opaqueKey('collaborator_id'),
  },
  (t) => [
    check('auth_user_status_chk', sql`${t.status} IN ('active','disabled')`),

    check(
      'auth_user_disabled_consistency_chk',
      sql`(${t.status} = 'disabled') = (${t.disabledAt} IS NOT NULL)`,
    ),

    uniqueIndex(AUTH_USER_UNIQUE_INDEX.email).on(t.email),

    uniqueIndex(AUTH_USER_UNIQUE_INDEX.cpf).on(t.cpf),

    index('auth_user_name_idx').on(t.name),
  ],
);

export const authRolePermission = mysqlTable(
  'auth_role_permission',
  {
    roleId: uuidKey('role_id').notNull(),
    permissionId: uuidKey('permission_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.roleId, t.permissionId] }),

    foreignKey({
      name: 'auth_rp_role_fk',
      columns: [t.roleId],
      foreignColumns: [authRole.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),

    foreignKey({
      name: 'auth_rp_permission_fk',
      columns: [t.permissionId],
      foreignColumns: [authPermission.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),

    index('auth_rp_permission_idx').on(t.permissionId),
  ],
);

export const authUserRole = mysqlTable(
  'auth_user_role',
  {
    userId: uuidKey('user_id').notNull(),
    roleId: uuidKey('role_id').notNull(),
    assignedAt: datetime('assigned_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.roleId] }),

    foreignKey({
      name: 'auth_urt_user_fk',
      columns: [t.userId],
      foreignColumns: [authUser.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),

    foreignKey({
      name: 'auth_urt_role_fk',
      columns: [t.roleId],
      foreignColumns: [authRole.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),

    index('auth_urt_role_idx').on(t.roleId),
  ],
);

export const authRefreshToken = mysqlTable(
  'auth_refresh_token',
  {
    id: uuidKey('id').primaryKey().notNull(),
    userId: uuidKey('user_id').notNull(),

    tokenHash: sha256HexKey('token_hash').notNull(),

    issuedAt: datetime('issued_at', { mode: 'date', fsp: 3 }).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }).notNull(),
    revokedAt: datetime('revoked_at', { mode: 'date', fsp: 3 }),

    replacedBy: uuidKey('replaced_by'),
  },
  (t) => [
    check('auth_rt_expiry_chk', sql`${t.expiresAt} > ${t.issuedAt}`),

    check('auth_rt_hash_nonempty_chk', sql`CHAR_LENGTH(${t.tokenHash}) > 0`),

    foreignKey({
      name: 'auth_rt_user_fk',
      columns: [t.userId],
      foreignColumns: [authUser.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),

    uniqueIndex('auth_rt_token_hash_idx').on(t.tokenHash),

    index('auth_rt_user_revoked_idx').on(t.userId, t.revokedAt),
  ],
);

export const authPasswordReset = mysqlTable(
  'auth_password_reset',
  {
    id: uuidKey('id').primaryKey().notNull(),
    userId: uuidKey('user_id').notNull(),
    tokenHash: sha256HexKey('token_hash').notNull(),
    requestedAt: datetime('requested_at', { mode: 'date', fsp: 3 }).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }).notNull(),
    usedAt: datetime('used_at', { mode: 'date', fsp: 3 }),
  },
  (t) => [
    check('auth_pr_expiry_chk', sql`${t.expiresAt} > ${t.requestedAt}`),
    check('auth_pr_hash_nonempty_chk', sql`CHAR_LENGTH(${t.tokenHash}) > 0`),
    foreignKey({
      name: 'auth_pr_user_fk',
      columns: [t.userId],
      foreignColumns: [authUser.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('auth_pr_token_hash_idx').on(t.tokenHash),
    index('auth_pr_user_used_idx').on(t.userId, t.usedAt),
  ],
);

export const authLoginLockout = mysqlTable(
  'auth_login_lockout',
  {
    userId: uuidKey('user_id').primaryKey().notNull(),
    failedAttempts: int('failed_attempts').notNull(),
    lockedUntil: datetime('locked_until', { mode: 'date', fsp: 3 }),
  },
  (t) => [
    check('auth_ll_attempts_chk', sql`${t.failedAttempts} >= 0`),
    foreignKey({
      name: 'auth_ll_user_fk',
      columns: [t.userId],
      foreignColumns: [authUser.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
  ],
);

export const authOutbox = mysqlTable(
  'auth_outbox',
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
    check('auth_outbox_attempts_nonneg_chk', sql`${t.attempts} >= 0`),
    check('auth_outbox_event_type_nonempty_chk', sql`CHAR_LENGTH(${t.eventType}) > 0`),
    check('auth_outbox_aggregate_type_chk', sql`${t.aggregateType} IN ('User')`),
    index('auth_outbox_processed_at_occurred_at_idx').on(t.processedAt, t.occurredAt),
    index('auth_outbox_aggregate_id_idx').on(t.aggregateId),
  ],
);

export type OutboxRow = typeof authOutbox.$inferSelect;
export type NewOutboxRow = typeof authOutbox.$inferInsert;

export type PermissionRow = typeof authPermission.$inferSelect;
export type NewPermissionRow = typeof authPermission.$inferInsert;

export type RoleRow = typeof authRole.$inferSelect;
export type NewRoleRow = typeof authRole.$inferInsert;

export type UserRow = typeof authUser.$inferSelect;
export type NewUserRow = typeof authUser.$inferInsert;

export type RolePermissionRow = typeof authRolePermission.$inferSelect;
export type NewRolePermissionRow = typeof authRolePermission.$inferInsert;

export type UserRoleRow = typeof authUserRole.$inferSelect;
export type NewUserRoleRow = typeof authUserRole.$inferInsert;

export type RefreshTokenRow = typeof authRefreshToken.$inferSelect;
export type NewRefreshTokenRow = typeof authRefreshToken.$inferInsert;

export type PasswordResetRow = typeof authPasswordReset.$inferSelect;
export type NewPasswordResetRow = typeof authPasswordReset.$inferInsert;

export type LoginLockoutRow = typeof authLoginLockout.$inferSelect;
export type NewLoginLockoutRow = typeof authLoginLockout.$inferInsert;
