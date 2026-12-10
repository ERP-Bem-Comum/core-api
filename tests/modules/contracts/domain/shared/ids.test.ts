import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import * as IdsBarrel from '#src/modules/contracts/domain/shared/ids.ts';

describe('ids.ts — barrel reexport', () => {
  it('reexports type-level identifiers (compile-time)', () => {
    type _CheckContractId = IdsBarrel.ContractId;
    type _CheckAmendmentId = IdsBarrel.AmendmentId;
    type _CheckDocumentId = IdsBarrel.DocumentId;
    assert.equal(true, true);
  });

  it('reexports prefixed factory functions from the 4 fragmented modules', () => {
    const ns: Readonly<Record<string, unknown>> = IdsBarrel;
    assert.equal(typeof ns.contractIdGenerate, 'function');
    assert.equal(typeof ns.contractIdRehydrate, 'function');
    assert.equal(typeof ns.amendmentIdGenerate, 'function');
    assert.equal(typeof ns.amendmentIdRehydrate, 'function');
    assert.equal(typeof ns.documentIdGenerate, 'function');
    assert.equal(typeof ns.documentIdRehydrate, 'function');
  });

  it("does NOT expose nested namespace-objects (DON'T B§7)", () => {
    const ns: Readonly<Record<string, unknown>> = IdsBarrel;
    assert.equal(ns.ContractId, undefined);
    assert.equal(ns.AmendmentId, undefined);
    assert.equal(ns.DocumentId, undefined);
    assert.equal(ns.UserRef, undefined);
  });
});
