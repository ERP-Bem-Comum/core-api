import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  MASS_APPROVER_ROLE_NAME,
  resolveMassApproverRole,
} from '#src/modules/auth/application/use-cases/mass-approver-role.ts';
import { makeInMemoryRoleStore } from '#src/modules/auth/adapters/persistence/repos/role-repository.in-memory.ts';
import type { RoleRepository } from '#src/modules/auth/domain/authorization/role-repository.ts';
import { err, ok } from '#src/shared/primitives/result.ts';

describe('resolveMassApproverRole — criação', () => {
  it('cria o papel quando ele ainda não existe', async () => {
    const store = makeInMemoryRoleStore();

    const r = await resolveMassApproverRole({ roleRepo: store.repository });

    assert.ok(r.ok);
    assert.equal(String(r.value.name), MASS_APPROVER_ROLE_NAME);
    const listed = await store.repository.list();
    assert.ok(listed.ok);
    assert.equal(listed.value.length, 1);
  });

  it('devolve o papel criado por outra chamada simultânea', async () => {
    const store = makeInMemoryRoleStore();
    const winner = await resolveMassApproverRole({ roleRepo: store.repository });
    assert.ok(winner.ok);
    let listCalls = 0;
    const racing: RoleRepository = {
      ...store.repository,
      list: () => {
        listCalls += 1;
        return listCalls === 1 ? Promise.resolve(ok([])) : store.repository.list();
      },
      create: () => Promise.resolve(err('role-already-exists')),
    };

    const r = await resolveMassApproverRole({ roleRepo: racing });

    assert.ok(r.ok);
    assert.equal(r.value.id, winner.value.id);
  });
});
