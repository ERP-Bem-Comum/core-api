import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  openAuthMysql,
  type AuthMysqlHandle,
} from '#src/modules/auth/adapters/persistence/drivers/mysql-driver.ts';
import * as schema from '#src/modules/auth/adapters/persistence/schemas/mysql.ts';
import { createDrizzleUserQuery } from '#src/modules/auth/adapters/persistence/repos/user-query.drizzle.ts';
import { createDrizzleUserReadStore } from '#src/modules/auth/adapters/persistence/repos/user-read.drizzle.ts';
import { createDrizzleRoleStore } from '#src/modules/auth/adapters/persistence/repos/role-repository.drizzle.ts';
import type { RoleId } from '#src/modules/auth/domain/authorization/role-id.ts';
import { captureEvents } from '#tests/support/event-log-capture.ts';

const failingHandle = (): AuthMysqlHandle => {
  const fail = (): never => {
    throw new Error('boom');
  };
  const db = { select: fail, selectDistinct: fail, transaction: fail };
  return { db, schema, close: () => Promise.resolve() } as unknown as AuthMysqlHandle;
};

const clock = { now: () => new Date(0), today: () => ({}) } as never;

describe('auth/persistência — falhas viram evento estruturado', () => {
  it('user-query list: falha do banco emite operation-failed no escopo user-query', async () => {
    const { result, events } = await captureEvents(() =>
      createDrizzleUserQuery(failingHandle()).list({ page: 1, pageSize: 10, status: 'all' }),
    );

    assert.deepEqual(result, { ok: false, error: 'user-query-unavailable' });
    assert.equal(events.length, 1);
    assert.equal(events[0]?.['level'], 50);
    assert.equal(events[0]?.['scope'], 'user-query');
    assert.equal(events[0]?.['event'], 'operation-failed');
    assert.equal(events[0]?.['operation'], 'list');
    assert.equal(events[0]?.['cause'], 'Error: boom');
  });

  it('user-query listByPermission: falha do banco carrega o nome da operação', async () => {
    const { events } = await captureEvents(() =>
      createDrizzleUserQuery(failingHandle()).listByPermission('payable:approve'),
    );

    assert.equal(events[0]?.['scope'], 'user-query');
    assert.equal(events[0]?.['operation'], 'listByPermission');
  });

  it('user-read getUserName: falha do banco emite operation-failed no escopo auth-user-read', async () => {
    const { result, events } = await captureEvents(() =>
      createDrizzleUserReadStore(failingHandle()).getUserName('u-1'),
    );

    assert.equal(result.ok, false);
    assert.equal(events[0]?.['scope'], 'auth-user-read');
    assert.equal(events[0]?.['event'], 'operation-failed');
    assert.equal(events[0]?.['operation'], 'getUserName');
  });

  it('role-repo findById: falha do banco emite operation-failed pela função safe', async () => {
    const store = createDrizzleRoleStore(failingHandle(), clock);

    const { result, events } = await captureEvents(() =>
      store.repository.findById('r-1' as unknown as RoleId),
    );

    assert.equal(result.ok, false);
    assert.equal(events[0]?.['scope'], 'role-repo');
    assert.equal(events[0]?.['operation'], 'findById');
  });

  it('mysql-driver: configuração de pool inválida emite o evento no escopo auth-mysql-driver', async () => {
    const { result, events } = await captureEvents(() =>
      openAuthMysql({ connectionString: 'mysql://u:p@localhost/db', poolLimit: 0 }),
    );

    assert.equal(result.ok, false);
    assert.equal(events.length, 1);
    assert.equal(events[0]?.['level'], 50);
    assert.equal(events[0]?.['scope'], 'auth-mysql-driver');
    assert.equal(events[0]?.['event'], 'operation-failed');
    assert.equal(events[0]?.['operation'], 'pool-config');
    assert.equal(events[0]?.['cause'], 'pool-config-connection-limit-invalid');
  });
});
