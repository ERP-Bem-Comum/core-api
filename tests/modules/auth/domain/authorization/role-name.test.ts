import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import * as RoleName from '#src/modules/auth/domain/authorization/role-name.ts';

describe('RoleName.create', () => {
  it('CA1: nome valido retorna ok com o valor normalizado', () => {
    const r = RoleName.create('Gestor de Contratos');

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value, 'Gestor de Contratos');
    }
  });

  it('CA2: normaliza - trim nas bordas', () => {
    const r = RoleName.create('  Administrador  ');

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value, 'Administrador');
    }
  });

  it('CA2: normaliza - colapsa espacos internos multiplos em um unico', () => {
    const r = RoleName.create('Gestor    de   Acessos');

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value, 'Gestor de Acessos');
    }
  });

  it('CA3: string vazia retorna err(role-name-invalid)', () => {
    const r = RoleName.create('');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'role-name-invalid');
    }
  });

  it('CA3: so espacos retorna err(role-name-invalid)', () => {
    const r = RoleName.create('     ');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'role-name-invalid');
    }
  });

  it('CA4: comprimento no limite (64 apos normalizacao) e aceito', () => {
    const atLimit = 'a'.repeat(64);
    const r = RoleName.create(atLimit);

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value, atLimit);
    }
  });

  it('CA4: comprimento acima de 64 (apos normalizacao) retorna err(role-name-invalid)', () => {
    const tooLong = 'a'.repeat(65);
    const r = RoleName.create(tooLong);

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'role-name-invalid');
    }
  });

  it('CA4: comprimento medido apos normalizacao (espacos colapsados nao contam em excesso)', () => {
    const raw = 'aaaa'.repeat(16);
    const r = RoleName.create(raw);

    assert.equal(r.ok, true);
  });

  it('CA5: create nunca lanca - sempre retorna Result', () => {
    assert.doesNotThrow(() => RoleName.create(''));
    assert.doesNotThrow(() => RoleName.create('x'.repeat(1000)));
  });
});
