import { describe, it, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';

import type { PasswordResetTokenRepository } from '#src/modules/auth/domain/session/password-reset-token-repository.ts';
import * as ResetToken from '#src/modules/auth/domain/session/password-reset-token.ts';
import * as ResetTokenId from '#src/modules/auth/domain/session/password-reset-token-id.ts';
import * as UserId from '#src/modules/auth/domain/identity/user-id.ts';

interface ResetSetup {
  repository: PasswordResetTokenRepository;
  seedUser: (userId: UserId.UserId) => Promise<void>;
}

export interface ResetFactory {
  make: () => ResetSetup | Promise<ResetSetup>;
}

const REQUESTED = new Date('2026-05-30T12:00:00.000Z');
const EXPIRES = new Date('2026-05-30T12:15:00.000Z');

export const issueResetToken = (
  userId: UserId.UserId,
  tokenHash: string,
): ResetToken.PasswordResetToken => {
  const t = ResetToken.issue({
    id: ResetTokenId.generate(),
    userId,
    tokenHash,
    requestedAt: REQUESTED,
    expiresAt: EXPIRES,
  });
  if (!t.ok) throw new Error('setup');
  return t.value;
};

export const runPasswordResetTokenRepositoryContract = (
  label: string,
  factory: ResetFactory,
): void => {
  describe(`PasswordResetTokenRepository contract — ${label}`, () => {
    let repository: PasswordResetTokenRepository;
    let seedUser: (userId: UserId.UserId) => Promise<void>;
    let run = '';

    beforeEach(async () => {
      const built = await factory.make();
      repository = built.repository;
      seedUser = built.seedUser;
      run = ResetTokenId.generate();
    });

    it('create -> findByTokenHash devolve o token; hash inexistente -> null', async () => {
      const user = UserId.generate();
      await seedUser(user);
      const token = issueResetToken(user, `sha256:a-${run}`);
      assert.equal((await repository.create(token)).ok, true);

      const found = await repository.findByTokenHash(`sha256:a-${run}`);
      assert.ok(found.ok);
      assert.equal(found.value?.id, token.id);

      const missing = await repository.findByTokenHash(`sha256:nope-${run}`);
      assert.ok(missing.ok);
      assert.equal(missing.value, null);
    });

    it('findUnusedByUserId retorna só os não consumidos do usuário', async () => {
      const user = UserId.generate();
      const other = UserId.generate();
      await seedUser(user);
      await seedUser(other);
      const consumed = ResetToken.consume(issueResetToken(user, `sha256:used-${run}`), REQUESTED);
      if (!consumed.ok) throw new Error('setup');
      await repository.create(issueResetToken(user, `sha256:unused-${run}`));
      await repository.create(consumed.value);
      await repository.create(issueResetToken(other, `sha256:other-${run}`));

      const r = await repository.findUnusedByUserId(user);

      assert.ok(r.ok);
      assert.equal(r.value.length, 1);
      assert.equal(r.value[0]?.tokenHash, `sha256:unused-${run}`);
    });

    it('save de token gravado persiste o uso', async () => {
      const user = UserId.generate();
      await seedUser(user);
      const token = issueResetToken(user, `sha256:save-${run}`);
      await repository.create(token);
      const consumed = ResetToken.consume(token, REQUESTED);
      if (!consumed.ok) throw new Error('setup');

      assert.equal((await repository.save(consumed.value)).ok, true);

      const found = await repository.findByTokenHash(`sha256:save-${run}`);
      assert.ok(found.ok && found.value !== null);
      assert.notEqual(found.value.usedAt, null);
    });

    it('create de id já gravado é recusado sem alterar o existente', async () => {
      const user = UserId.generate();
      await seedUser(user);
      const token = issueResetToken(user, `sha256:dup-${run}`);
      await repository.create(token);
      const consumed = ResetToken.consume(token, REQUESTED);
      if (!consumed.ok) throw new Error('setup');

      const again = await repository.create(consumed.value);

      assert.equal(again.ok, false);
      if (!again.ok) assert.equal(again.error, 'password-reset-token-already-exists');
      const found = await repository.findByTokenHash(`sha256:dup-${run}`);
      assert.ok(found.ok && found.value !== null);
      assert.equal(found.value.usedAt, null);
    });

    it('save de id nunca criado devolve password-reset-token-not-found e não grava', async () => {
      const user = UserId.generate();
      await seedUser(user);
      const token = issueResetToken(user, `sha256:ghost-${run}`);

      const saved = await repository.save(token);

      assert.equal(saved.ok, false);
      if (!saved.ok) assert.equal(saved.error, 'password-reset-token-not-found');
      const found = await repository.findByTokenHash(`sha256:ghost-${run}`);
      assert.ok(found.ok);
      assert.equal(found.value, null);
    });

    it('createWithEvents grava o token', async () => {
      const user = UserId.generate();
      await seedUser(user);
      const token = issueResetToken(user, `sha256:ev-${run}`);

      assert.equal((await repository.createWithEvents(token, [])).ok, true);

      const found = await repository.findByTokenHash(`sha256:ev-${run}`);
      assert.ok(found.ok);
      assert.equal(found.value?.id, token.id);
    });

    it('createWithEvents de id já gravado é recusado', async () => {
      const user = UserId.generate();
      await seedUser(user);
      const token = issueResetToken(user, `sha256:evdup-${run}`);
      await repository.create(token);

      const again = await repository.createWithEvents(token, []);

      assert.equal(again.ok, false);
      if (!again.ok) assert.equal(again.error, 'password-reset-token-already-exists');
    });
  });
};
