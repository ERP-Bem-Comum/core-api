import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import * as Permission from '#src/modules/auth/domain/authorization/permission.ts';

describe('Permission.parse', () => {
  it('CA1: resource:action valido retorna ok', () => {
    const r = Permission.parse('contract:delete');

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value, 'contract:delete');
    }
  });

  it('CA1: action com hifen (mass-approve) retorna ok', () => {
    const r = Permission.parse('contract:mass-approve');

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value, 'contract:mass-approve');
    }
  });

  it('CA1: normaliza trim + lowercase', () => {
    const r = Permission.parse('  Contract:Mass-Approve  ');

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value, 'contract:mass-approve');
    }
  });

  it('CA2: string vazia retorna err permission-empty', () => {
    const r = Permission.parse('');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'permission-empty');
    }
  });

  it('CA2: so espacos retorna err permission-empty', () => {
    const r = Permission.parse('   ');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'permission-empty');
    }
  });

  it('CA3: sem dois-pontos retorna err permission-invalid-format', () => {
    const r = Permission.parse('contractdelete');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'permission-invalid-format');
    }
  });

  it('CA3: action vazio retorna err permission-invalid-format', () => {
    const r = Permission.parse('contract:');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'permission-invalid-format');
    }
  });

  it('CA3: resource vazio retorna err permission-invalid-format', () => {
    const r = Permission.parse(':delete');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'permission-invalid-format');
    }
  });

  it('CA3: mais de um dois-pontos retorna err permission-invalid-format', () => {
    const r = Permission.parse('contract:delete:extra');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'permission-invalid-format');
    }
  });

  it('CA4: parse nunca lanca - entrada estranha retorna Result', () => {
    const r = Permission.parse('@@@');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'permission-invalid-format');
    }
  });
});
