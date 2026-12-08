import { describe, it, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';

import type { RoleRepository } from '#src/modules/auth/domain/authorization/role-repository.ts';
import * as Role from '#src/modules/auth/domain/authorization/role.ts';
import * as RoleId from '#src/modules/auth/domain/authorization/role-id.ts';
import * as Permission from '#src/modules/auth/domain/authorization/permission.ts';

interface RoleRepoSetup {
  repository: RoleRepository;
  teardown?: () => Promise<void>;
}

export interface RoleRepoFactory {
  make: () => RoleRepoSetup | Promise<RoleRepoSetup>;
}

const perm = (raw: string): Permission.Permission => {
  const r = Permission.parse(raw);
  if (!r.ok) throw new Error('fixture perm');
  return r.value;
};

const buildRole = (name: string, permissions: readonly Permission.Permission[]): Role.Role => {
  const r = Role.create({ id: RoleId.generate(), name, permissions });
  if (!r.ok) throw new Error('fixture role');
  return r.value;
};

export const runRoleRepositoryContract = (label: string, factory: RoleRepoFactory): void => {
  describe(`RoleRepository contract — ${label}`, () => {
    let repository: RoleRepository;
    let teardown: (() => Promise<void>) | undefined;

    beforeEach(async () => {
      const built = await factory.make();
      repository = built.repository;
      teardown = built.teardown;
    });

    const cleanup = async (): Promise<void> => {
      if (teardown) await teardown();
    };

    it('CA1: create -> findById retorna o role', async () => {
      const role = buildRole('Admin', [perm('contract:delete')]);
      const created = await repository.create(role);
      assert.equal(created.ok, true);
      const found = await repository.findById(role.id);
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.value?.id, role.id);
      await cleanup();
    });

    it('CA2: findById inexistente retorna ok(null)', async () => {
      const found = await repository.findById(RoleId.generate());
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.value, null);
      await cleanup();
    });

    it('CA3: save de role gravado substitui as permissoes (permissao adicionada)', async () => {
      const role = buildRole('Gestor', [perm('contract:delete')]);
      await repository.create(role);
      const updated = Role.grant(role, perm('user:register'));
      const saved = await repository.save(updated);
      assert.equal(saved.ok, true);
      const found = await repository.findById(role.id);
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.value?.permissions.length, 2);
      await cleanup();
    });

    it('CA4: list retorna todos os roles criados', async () => {
      await repository.create(buildRole('A', [perm('contract:delete')]));
      await repository.create(buildRole('B', [perm('user:register')]));
      const all = await repository.list();
      assert.equal(all.ok, true);
      if (all.ok) assert.equal(all.value.length, 2);
      await cleanup();
    });

    it('CA5: save persiste o status (archived sobrevive ao round-trip)', async () => {
      const role = buildRole('Arquivavel', [perm('contract:delete')]);
      await repository.create(role);
      const archived = Role.archive(role, false);
      assert.equal(archived.ok, true);
      if (archived.ok) {
        await repository.save(archived.value);
        const found = await repository.findById(role.id);
        assert.equal(found.ok, true);
        if (found.ok) assert.equal(found.value?.status, 'archived');
      }
      await cleanup();
    });

    it('CA6: isInUse retorna false para role recem-criado (sem atribuicao)', async () => {
      const role = buildRole('SemUso', [perm('contract:delete')]);
      await repository.create(role);
      const inUse = await repository.isInUse(role.id);
      assert.equal(inUse.ok, true);
      if (inUse.ok) assert.equal(inUse.value, false);
      await cleanup();
    });

    it('CA7: create de id ja gravado e recusado sem alterar o existente', async () => {
      const role = buildRole('Original', [perm('contract:delete')]);
      await repository.create(role);
      const clash = Role.grant(role, perm('user:register'));

      const again = await repository.create(clash);

      assert.equal(again.ok, false);
      if (!again.ok) assert.equal(again.error, 'role-already-exists');
      const found = await repository.findById(role.id);
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.value?.permissions.length, 1);
      await cleanup();
    });

    it('CA8: save de id nunca criado devolve role-not-found e nao grava', async () => {
      const role = buildRole('Fantasma', [perm('contract:delete')]);

      const saved = await repository.save(role);

      assert.equal(saved.ok, false);
      if (!saved.ok) assert.equal(saved.error, 'role-not-found');
      const found = await repository.findById(role.id);
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.value, null);
      await cleanup();
    });

    it('CA9: create com nome de outro papel devolve role-already-exists e nao grava', async () => {
      await repository.create(buildRole('Ocupado', [perm('contract:delete')]));
      const twin = buildRole('Ocupado', [perm('user:register')]);

      const created = await repository.create(twin);

      assert.deepEqual(created, { ok: false, error: 'role-already-exists' });
      const found = await repository.findById(twin.id);
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.value, null);
      await cleanup();
    });

    it('CA10: save que renomeia para o nome de outro papel devolve role-already-exists e nao altera', async () => {
      await repository.create(buildRole('Tomado', [perm('contract:delete')]));
      const role = buildRole('Livre', [perm('contract:delete')]);
      await repository.create(role);

      const renamed = Role.rename(role, 'Tomado');
      if (!renamed.ok) throw new Error('fixture rename');

      const saved = await repository.save(renamed.value);

      assert.deepEqual(saved, { ok: false, error: 'role-already-exists' });
      const found = await repository.findById(role.id);
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.value?.name, 'Livre');
      await cleanup();
    });
  });
};
