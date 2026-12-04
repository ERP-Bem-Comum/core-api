import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import * as RoleId from '#src/modules/auth/domain/authorization/role-id.ts';

describe('RoleId', () => {
  it('CA1: generate produz id aceito por rehydrate', () => {
    const id = RoleId.generate();
    const r = RoleId.rehydrate(id);

    assert.equal(r.ok, true);
  });

  it('CA2: rehydrate de uuid v4 valido retorna ok', () => {
    const raw = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

    const r = RoleId.rehydrate(raw);

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value, raw);
    }
  });

  it('CA3: rehydrate de string invalida retorna err role-id-invalid', () => {
    const r = RoleId.rehydrate('not-a-uuid');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'role-id-invalid');
    }
  });
});
