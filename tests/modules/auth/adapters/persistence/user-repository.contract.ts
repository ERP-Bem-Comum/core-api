import { describe, it, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';

import type {
  UserRepository,
  UserReader,
} from '#src/modules/auth/domain/identity/user/repository.ts';
import type { ActiveUser } from '#src/modules/auth/domain/identity/user/types.ts';
import * as User from '#src/modules/auth/domain/identity/user/user.ts';
import * as UserId from '#src/modules/auth/domain/identity/user-id.ts';
import * as Email from '#src/modules/auth/domain/identity/email.ts';
import * as Cpf from '#src/modules/auth/domain/identity/cpf.ts';
import * as PasswordHash from '#src/modules/auth/domain/credential/password-hash.ts';

interface UserRepoSetup {
  repository: UserRepository;
  reader: UserReader;
  teardown?: () => Promise<void>;
}

export interface UserRepoFactory {
  make: () => UserRepoSetup | Promise<UserRepoSetup>;
}

const AT = new Date('2026-05-27T12:00:00.000Z');

const CPF_A = '52998224725';
const CPF_B = '11144477735';

const buildActive = (rawEmail: string, rawCpf?: string): ActiveUser => {
  const email = Email.parse(rawEmail);
  const hash = PasswordHash.fromString('$argon2id$x');
  if (!email.ok || !hash.ok) throw new Error('fixture VO invalido');
  let cpf = null;
  if (rawCpf !== undefined) {
    const parsed = Cpf.parse(rawCpf);
    if (!parsed.ok) throw new Error('fixture cpf invalido');
    cpf = parsed.value;
  }
  const { user } = User.register(
    { id: UserId.generate(), email: email.value, passwordHash: hash.value, roles: [], cpf },
    AT,
  );
  return user;
};

export const runUserRepositoryContract = (label: string, factory: UserRepoFactory): void => {
  describe(`UserRepository contract — ${label}`, () => {
    let repository: UserRepository;
    let reader: UserReader;
    let teardown: (() => Promise<void>) | undefined;

    beforeEach(async () => {
      const built = await factory.make();
      repository = built.repository;
      reader = built.reader;
      teardown = built.teardown;
    });

    const cleanup = async (): Promise<void> => {
      if (teardown) await teardown();
    };

    it('CA1: create -> findById retorna o user criado', async () => {
      const user = buildActive('user@example.com');
      const created = await repository.create(user);
      assert.equal(created.ok, true);

      const found = await reader.findById(user.id);
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.value?.id, user.id);
      await cleanup();
    });

    it('CA2: findById de id inexistente retorna ok(null)', async () => {
      const found = await reader.findById(UserId.generate());
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.value, null);
      await cleanup();
    });

    it('CA3: create -> findByEmail retorna o user', async () => {
      const user = buildActive('person@example.com');
      await repository.create(user);

      const found = await reader.findByEmail(user.email);
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.value?.id, user.id);
      await cleanup();
    });

    it('CA4: findByEmail inexistente retorna ok(null)', async () => {
      const missing = Email.parse('ghost@example.com');
      if (!missing.ok) throw new Error('fixture');
      const found = await reader.findByEmail(missing.value);
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.value, null);
      await cleanup();
    });

    it('CA5: save de user gravado atualiza o status', async () => {
      const user = buildActive('upsert@example.com');
      await repository.create(user);
      const { user: disabled } = User.disable(user, AT);
      await repository.save(disabled);

      const found = await reader.findById(user.id);
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.value?.status, 'disabled');
      await cleanup();
    });

    it('CA6: create de e-mail duplicado (outro id) -> email-already-registered', async () => {
      const a = buildActive('dup@example.com');
      const createdA = await repository.create(a);
      assert.equal(createdA.ok, true);

      const b = buildActive('dup@example.com');
      const createdB = await repository.create(b);
      assert.equal(createdB.ok, false);
      if (!createdB.ok) assert.equal(createdB.error, 'email-already-registered');
      await cleanup();
    });

    it('CA7: create de cpf duplicado (outro id, outro e-mail) -> cpf-already-registered', async () => {
      const a = buildActive('cpf-a@example.com', CPF_A);
      const createdA = await repository.create(a);
      assert.equal(createdA.ok, true);

      const b = buildActive('cpf-b@example.com', CPF_A);
      const createdB = await repository.create(b);
      assert.equal(createdB.ok, false);
      if (!createdB.ok) assert.equal(createdB.error, 'cpf-already-registered');
      await cleanup();
    });

    it('CA8: dois users sem cpf (null) coexistem — null nao colide no UNIQUE', async () => {
      const a = buildActive('nocpf-a@example.com');
      const b = buildActive('nocpf-b@example.com');
      assert.equal((await repository.create(a)).ok, true);
      assert.equal((await repository.create(b)).ok, true);

      const found = await reader.findById(b.id);
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.value?.id, b.id);
      await cleanup();
    });

    it('CA9: save do mesmo id com o mesmo cpf atualiza, nao conflita', async () => {
      const user = buildActive('upsert-cpf@example.com', CPF_B);
      assert.equal((await repository.create(user)).ok, true);

      const { user: disabled } = User.disable(user, AT);
      const resaved = await repository.save(disabled);
      assert.equal(resaved.ok, true);

      const found = await reader.findById(user.id);
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.value?.status, 'disabled');
      await cleanup();
    });

    it('CA10: create de id ja gravado e recusado sem alterar o existente', async () => {
      const user = buildActive('same-id@example.com');
      assert.equal((await repository.create(user)).ok, true);
      const { user: disabled } = User.disable(user, AT);

      const again = await repository.create(disabled);

      assert.equal(again.ok, false);
      if (!again.ok) assert.equal(again.error, 'user-already-exists');
      const found = await reader.findById(user.id);
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.value?.status, 'active');
      await cleanup();
    });

    it('CA11: save de id nunca criado devolve user-not-found e nao grava', async () => {
      const user = buildActive('ghost-save@example.com');

      const saved = await repository.save(user);

      assert.equal(saved.ok, false);
      if (!saved.ok) assert.equal(saved.error, 'user-not-found');
      const found = await reader.findById(user.id);
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.value, null);
      await cleanup();
    });
  });
};
