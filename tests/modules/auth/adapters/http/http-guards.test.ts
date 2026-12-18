import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { ok, err } from '#src/shared/primitives/result.ts';
import { allowAllPermissions, makeHttpGuards } from '#src/modules/auth/adapters/http/auth-hook.ts';
import type { UserReader } from '#src/modules/auth/domain/identity/user/repository.ts';
import type { TokenIssuer } from '#src/modules/auth/application/ports/token-issuer.ts';
import * as User from '#src/modules/auth/domain/identity/user/user.ts';
import * as UserId from '#src/modules/auth/domain/identity/user-id.ts';
import * as Email from '#src/modules/auth/domain/identity/email.ts';
import * as PasswordHash from '#src/modules/auth/domain/credential/password-hash.ts';
import * as Role from '#src/modules/auth/domain/authorization/role.ts';
import * as RoleId from '#src/modules/auth/domain/authorization/role-id.ts';
import * as Permission from '#src/modules/auth/domain/authorization/permission.ts';

const AT = new Date('2026-05-27T12:00:00.000Z');

const perm = (raw: string): Permission.Permission => {
  const r = Permission.parse(raw);
  if (!r.ok) throw new Error('setup perm');
  return r.value;
};

const activeWith = (email: string, permissions: readonly string[]): User.ActiveUser => {
  const role = Role.create({
    id: RoleId.generate(),
    name: 'Role',
    permissions: permissions.map(perm),
  });
  const emailR = Email.parse(email);
  const hashR = PasswordHash.fromString('$argon2id$x');
  if (!role.ok || !emailR.ok || !hashR.ok) throw new Error('setup user');
  return User.register(
    { id: UserId.generate(), email: emailR.value, passwordHash: hashR.value, roles: [role.value] },
    AT,
  ).user;
};

const reader = activeWith('reader@example.com', ['contract:read']);
const disabled = User.disable(activeWith('off@example.com', ['contract:read']), AT).user;
const MISSING = UserId.generate();

const userReader: UserReader = {
  findById: (id) => Promise.resolve(ok([reader, disabled].find((u) => u.id === id) ?? null)),
  findByEmail: () => Promise.resolve(ok(null)),
};

const verifyAccessToken: TokenIssuer['verifyAccessToken'] = (token) => {
  if (token === 'reader') return Promise.resolve(ok({ userId: reader.id }));
  if (token === 'missing') return Promise.resolve(ok({ userId: MISSING }));
  return Promise.resolve(err('token-invalid'));
};

const enforced = makeHttpGuards({ verifyAccessToken, userReader });
const bypass = allowAllPermissions(enforced);

describe('makeHttpGuards — authenticate', () => {
  it('autentica o Bearer válido e devolve o id do usuário', async () => {
    assert.deepEqual(await enforced.authenticate('Bearer reader'), ok({ userId: reader.id }));
  });

  it('ignora espaços em volta do token', async () => {
    assert.deepEqual(await enforced.authenticate('Bearer  reader '), ok({ userId: reader.id }));
  });

  it('recusa a requisição sem cabeçalho', async () => {
    assert.deepEqual(await enforced.authenticate(undefined), err('unauthenticated'));
  });

  it('recusa o esquema que não é Bearer', async () => {
    assert.deepEqual(await enforced.authenticate('Basic reader'), err('unauthenticated'));
  });

  it('recusa o token que não verifica', async () => {
    assert.deepEqual(await enforced.authenticate('Bearer forjado'), err('unauthenticated'));
  });

  it('o bypass de RBAC não dispensa a autenticação', async () => {
    assert.deepEqual(await bypass.authenticate('Bearer forjado'), err('unauthenticated'));
  });

  it('o bypass de RBAC autentica como os guards decorados', async () => {
    assert.deepEqual(await bypass.authenticate('Bearer reader'), ok({ userId: reader.id }));
  });
});

describe('makeHttpGuards — requirePermission', () => {
  it('lança na montagem quando a permissão não existe', () => {
    assert.throws(() => enforced.requirePermission('nao-existe'), /permission invalida no wiring/);
  });

  it('lança na montagem mesmo em bypass', () => {
    assert.throws(() => bypass.requirePermission('nao-existe'), /permission invalida no wiring/);
  });

  it('deixa passar o usuário ativo com a permissão', async () => {
    const check = enforced.requirePermission('contract:read');
    assert.deepEqual(await check({ userId: reader.id }), ok(undefined));
  });

  it('recusa como forbidden o usuário sem a permissão', async () => {
    const check = enforced.requirePermission('contract:delete');
    assert.deepEqual(await check({ userId: reader.id }), err('forbidden'));
  });

  it('recusa como forbidden o usuário desativado', async () => {
    const check = enforced.requirePermission('contract:read');
    assert.deepEqual(await check({ userId: disabled.id }), err('forbidden'));
  });

  it('recusa como unauthenticated o usuário que não existe mais', async () => {
    const check = enforced.requirePermission('contract:read');
    assert.deepEqual(await check({ userId: MISSING }), err('unauthenticated'));
  });

  it('recusa como unauthenticated o id que não é de usuário', async () => {
    const check = enforced.requirePermission('contract:read');
    assert.deepEqual(await check({ userId: 'nao-e-uuid' }), err('unauthenticated'));
  });

  it('em bypass deixa passar qualquer contexto', async () => {
    const check = bypass.requirePermission('contract:delete');
    assert.deepEqual(await check({ userId: MISSING }), ok(undefined));
  });
});

describe('makeHttpGuards — hasPermission', () => {
  it('responde true para a permissão concedida', async () => {
    assert.equal(await enforced.hasPermission({ userId: reader.id }, 'contract:read'), true);
  });

  it('responde false para a permissão negada', async () => {
    assert.equal(await enforced.hasPermission({ userId: reader.id }, 'contract:delete'), false);
  });

  it('responde false para a permissão que não existe, sem lançar', async () => {
    assert.equal(await enforced.hasPermission({ userId: reader.id }, 'nao-existe'), false);
  });

  it('responde false para o usuário desativado', async () => {
    assert.equal(await enforced.hasPermission({ userId: disabled.id }, 'contract:read'), false);
  });

  it('em bypass responde true', async () => {
    assert.equal(await bypass.hasPermission({ userId: MISSING }, 'contract:delete'), true);
  });
});
