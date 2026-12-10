import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { contracts } from '#src/modules/contracts/adapters/persistence/schemas/mysql.ts';

describe('contracts.objective — CTR-OBJECTIVE-TEXT (#530)', () => {
  it('CA1 — o tipo SQL é `text` (não `varchar(1000)`, que estoura em objeto longo)', () => {
    assert.equal(contracts.objective.getSQLType(), 'text');
  });

  it('CA2 — a coluna segue NOT NULL (obrigatoriedade do domínio preservada)', () => {
    assert.equal(contracts.objective.notNull, true);
  });
});
