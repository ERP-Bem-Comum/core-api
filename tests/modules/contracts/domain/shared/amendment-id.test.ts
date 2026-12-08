import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import * as AmendmentId from '#src/modules/contracts/domain/shared/amendment-id.ts';

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const VALID_V4 = '7f3a1234-5678-4abc-9def-fedcba987654';
const VALID_V4_UPPER = '7F3A1234-5678-4ABC-9DEF-FEDCBA987654';
const V1_UUID = '123e4567-e89b-12d3-a456-426614174000';

describe('AmendmentId — module-as-namespace (Padrão D)', () => {
  it('module is importable via `import * as AmendmentId` (Padrão D smoke)', () => {
    const ns: Readonly<Record<string, unknown>> = AmendmentId;
    assert.equal(typeof ns.generate, 'function');
    assert.equal(typeof ns.rehydrate, 'function');
  });

  it("does NOT expose a nested `AmendmentId` namespace-object (DON'T B§7)", () => {
    const ns: Readonly<Record<string, unknown>> = AmendmentId;
    assert.equal(ns.AmendmentId, undefined);
  });
});

describe('AmendmentId — generate', () => {
  it('returns a v4 UUID string', () => {
    const id = AmendmentId.generate();
    assert.match(id as unknown as string, UUID_V4_REGEX);
  });

  it('returns distinct values on consecutive calls', () => {
    const a = AmendmentId.generate();
    const b = AmendmentId.generate();
    assert.notEqual(a, b);
  });
});

describe('AmendmentId — rehydrate', () => {
  it('accepts a valid v4 UUID', () => {
    const r = AmendmentId.rehydrate(VALID_V4);
    assert.equal(isOk(r), true);
    if (r.ok) assert.equal(r.value as unknown as string, VALID_V4);
  });

  it('accepts uppercase hex digits (case-insensitive)', () => {
    const r = AmendmentId.rehydrate(VALID_V4_UPPER);
    assert.equal(isOk(r), true);
  });

  it('rejects empty string', () => {
    const r = AmendmentId.rehydrate('');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'amendment-id-invalid');
  });

  it('rejects non-UUID string', () => {
    const r = AmendmentId.rehydrate('not-a-uuid');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'amendment-id-invalid');
  });

  it('rejects UUID v1 (wrong version)', () => {
    const r = AmendmentId.rehydrate(V1_UUID);
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'amendment-id-invalid');
  });

  it('rejects UUID with trailing whitespace', () => {
    const r = AmendmentId.rehydrate(`${VALID_V4} `);
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'amendment-id-invalid');
  });
});
