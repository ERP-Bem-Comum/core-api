import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { ok, err } from '#src/shared/primitives/result.ts';
import { allowAllPolicy, rbacPolicy } from '#src/modules/auth/application/authorization-policy.ts';
import * as User from '#src/modules/auth/domain/identity/user/user.ts';
import * as UserId from '#src/modules/auth/domain/identity/user-id.ts';
import * as Email from '#src/modules/auth/domain/identity/email.ts';
import * as PasswordHash from '#src/modules/auth/domain/credential/password-hash.ts';
import * as Role from '#src/modules/auth/domain/authorization/role.ts';
import * as RoleId from '#src/modules/auth/domain/authorization/role-id.ts';
import * as Permission from '#src/modules/auth/domain/authorization/permission.ts';
import * as PermissionCatalog from '#src/modules/auth/domain/authorization/permission-catalog.ts';

const AT = new Date('2026-12-18T12:00:00.000Z');

const activeWith = (permissions: readonly string[]): User.ActiveUser => {
  const parsed = permissions.map((name) => {
    const p = Permission.parse(name);
    if (!p.ok) throw new Error(`setup perm ${name}`);
    return p.value;
  });
  const role = Role.create({ id: RoleId.generate(), name: 'Papel', permissions: parsed });
  const email = Email.parse('policy@example.com');
  const hash = PasswordHash.fromString('$argon2id$x');
  if (!role.ok || !email.ok || !hash.ok) throw new Error('setup user');
  return User.register(
    { id: UserId.generate(), email: email.value, passwordHash: hash.value, roles: [role.value] },
    AT,
  ).user;
};

const reader = activeWith(['contract:read']);

describe('rbacPolicy — a permissão vem dos papéis do ator', () => {
  it('autoriza o ator que tem a permissão', () => {
    assert.deepEqual(rbacPolicy.authorize(reader, 'contract:read'), ok(undefined));
  });

  it('recusa como forbidden o ator sem a permissão', () => {
    assert.deepEqual(rbacPolicy.authorize(reader, 'user:assign-role'), err('forbidden'));
  });

  it('recusa como forbidden a permissão que não existe no catálogo', () => {
    assert.deepEqual(rbacPolicy.authorize(reader, 'nao-existe'), err('forbidden'));
  });

  it('lista só as permissões dos papéis do usuário', () => {
    assert.deepEqual(rbacPolicy.permissionsOf(reader).map(String), ['contract:read']);
  });
});

describe('allowAllPolicy — todo ator autenticado tem toda permissão', () => {
  it('autoriza o ator sem a permissão', () => {
    assert.deepEqual(allowAllPolicy.authorize(reader, 'user:assign-role'), ok(undefined));
  });

  it('lista o catálogo inteiro, seja qual for o papel do usuário', () => {
    assert.deepEqual(
      allowAllPolicy.permissionsOf(reader).map(String),
      PermissionCatalog.all.map(String),
    );
  });
});
