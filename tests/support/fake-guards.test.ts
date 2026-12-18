import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { ok, err } from '#src/shared/primitives/result.ts';
import { FAKE_USER_ID, fakeGuards } from '#tests/support/fake-guards.ts';

describe('fakeGuards', () => {
  const guards = fakeGuards();

  it('autentica qualquer Bearer com o usuário padrão', async () => {
    assert.deepEqual(
      await guards.authenticate('Bearer contract:read'),
      ok({ userId: FAKE_USER_ID }),
    );
  });

  it('usa o usuário informado', async () => {
    const custom = fakeGuards({ userId: 'u-1' });
    assert.deepEqual(await custom.authenticate('Bearer x'), ok({ userId: 'u-1' }));
  });

  it('recusa a requisição sem Bearer', async () => {
    assert.deepEqual(await guards.authenticate(undefined), err('unauthenticated'));
    assert.deepEqual(await guards.authenticate('Basic x'), err('unauthenticated'));
  });

  it('concede as permissões listadas no token, separadas por vírgula', async () => {
    const auth = await guards.authenticate('Bearer contract:read,contract:write');
    assert.ok(auth.ok);
    assert.deepEqual(await guards.requirePermission('contract:write')(auth.value), ok(undefined));
  });

  it('nega como forbidden a permissão fora do token', async () => {
    const auth = await guards.authenticate('Bearer contract:read');
    assert.ok(auth.ok);
    assert.deepEqual(
      await guards.requirePermission('contract:write')(auth.value),
      err('forbidden'),
    );
  });

  it('nega como unauthenticated o contexto que não autenticou', async () => {
    const check = guards.requirePermission('contract:read');
    assert.deepEqual(await check({ userId: FAKE_USER_ID }), err('unauthenticated'));
  });

  it('cada requisição guarda as próprias permissões, mesmo em paralelo', async () => {
    const [reader, writer] = await Promise.all([
      guards.authenticate('Bearer contract:read'),
      guards.authenticate('Bearer contract:write'),
    ]);
    assert.ok(reader.ok && writer.ok);
    assert.equal(await guards.hasPermission(reader.value, 'contract:write'), false);
    assert.equal(await guards.hasPermission(writer.value, 'contract:write'), true);
  });
});
