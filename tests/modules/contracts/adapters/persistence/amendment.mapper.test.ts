import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isOk, isErr } from '#src/shared/index.ts';
import {
  amendmentFromRow,
  type AmendmentRow,
} from '#src/modules/contracts/adapters/persistence/mappers/amendment.mapper.ts';

const AMENDMENT_BASE_ROW: Omit<
  AmendmentRow,
  'status' | 'signedDocumentRef' | 'signedAt' | 'homologatedAt' | 'homologatedBy'
> = {
  id: '22222222-2222-4222-8222-222222222222',
  contractId: '11111111-1111-4111-8111-111111111111',
  amendmentNumber: 'AD 01-001/2026',
  description: 'Aditivo mapper test',
  createdAt: new Date('2026-03-01T00:00:00.000Z'),
  kind: 'Addition',
  impactValueCents: 500_000,
  newEndDate: null,
};

const VALID_DOC_ID = '33333333-3333-4333-8333-333333333333';
const VALID_USER_REF = '44444444-4444-4444-8444-444444444444';

/** PendingWithoutDocument: status Pending, signedDocumentRef null, sem campos terminais. */
const pendingWithoutDocRow = (): AmendmentRow => ({
  ...AMENDMENT_BASE_ROW,
  status: 'Pending',
  signedDocumentRef: null,
  signedAt: null,
  homologatedAt: null,
  homologatedBy: null,
});

/** PendingWithDocument: status Pending, signedDocumentRef preenchido, sem campos terminais. */
const pendingWithDocRow = (): AmendmentRow => ({
  ...AMENDMENT_BASE_ROW,
  status: 'Pending',
  signedDocumentRef: VALID_DOC_ID,
  signedAt: new Date('2026-02-15T00:00:00.000Z'),
  homologatedAt: null,
  homologatedBy: null,
});

/** HomologatedAmendment: status Homologated, todos os 3 campos terminais presentes. */
const homologatedRow = (): AmendmentRow => ({
  ...AMENDMENT_BASE_ROW,
  status: 'Homologated',
  signedDocumentRef: VALID_DOC_ID,
  signedAt: new Date('2026-02-15T00:00:00.000Z'),
  homologatedAt: new Date('2026-03-20T00:00:00.000Z'),
  homologatedBy: VALID_USER_REF,
});

/** Shape impossível: Pending com homologatedAt preenchido (CA6 — DON'T C§29). */
const pendingWithHomologatedAtRow = (): AmendmentRow => ({
  ...AMENDMENT_BASE_ROW,
  status: 'Pending',
  signedDocumentRef: null,
  signedAt: null,
  homologatedAt: new Date('2026-03-20T00:00:00.000Z'),
  homologatedBy: null,
});

/** Shape impossível: Pending com homologatedBy preenchido (CA6 — DON'T C§29). */
const pendingWithHomologatedByRow = (): AmendmentRow => ({
  ...AMENDMENT_BASE_ROW,
  status: 'Pending',
  signedDocumentRef: null,
  signedAt: null,
  homologatedAt: null,
  homologatedBy: VALID_USER_REF,
});

/** Shape impossível: Homologated sem signedDocumentRef (CA6 — DON'T C§29). */
const homologatedWithoutDocRow = (): AmendmentRow => ({
  ...AMENDMENT_BASE_ROW,
  status: 'Homologated',
  signedDocumentRef: null,
  signedAt: null,
  homologatedAt: new Date('2026-03-20T00:00:00.000Z'),
  homologatedBy: VALID_USER_REF,
});

/** Shape impossível: Homologated sem homologatedAt (CA6 — DON'T C§29). */
const homologatedWithoutAtRow = (): AmendmentRow => ({
  ...AMENDMENT_BASE_ROW,
  status: 'Homologated',
  signedDocumentRef: VALID_DOC_ID,
  signedAt: new Date('2026-02-15T00:00:00.000Z'),
  homologatedAt: null,
  homologatedBy: VALID_USER_REF,
});

/** Shape impossível: Homologated sem homologatedBy (CA6 — DON'T C§29). */
const homologatedWithoutByRow = (): AmendmentRow => ({
  ...AMENDMENT_BASE_ROW,
  status: 'Homologated',
  signedDocumentRef: VALID_DOC_ID,
  signedAt: new Date('2026-02-15T00:00:00.000Z'),
  homologatedAt: new Date('2026-03-20T00:00:00.000Z'),
  homologatedBy: null,
});

describe('amendmentFromRow — shapes válidos (CA6)', () => {
  it('Pending + signedDocumentRef null → ok com status Pending e signedDocumentRef null', () => {
    const row = pendingWithoutDocRow();
    const r = amendmentFromRow(row);
    assert.equal(isOk(r), true);
    if (!r.ok) return;
    assert.equal(r.value.status, 'Pending');
    assert.equal(r.value.signedDocumentRef, null);
    assert.equal(r.value.homologatedAt, null);
    assert.equal(r.value.homologatedBy, null);
  });

  it('Pending + signedDocumentRef DocumentId → ok com status Pending e signedDocumentRef preservado', () => {
    const row = pendingWithDocRow();
    const r = amendmentFromRow(row);
    assert.equal(isOk(r), true);
    if (!r.ok) return;
    assert.equal(r.value.status, 'Pending');
    assert.notEqual(
      r.value.signedDocumentRef,
      null,
      'signedDocumentRef deve ser preservado no round-trip',
    );
    assert.equal(r.value.homologatedAt, null);
    assert.equal(r.value.homologatedBy, null);
  });

  it('Homologated + todos os campos terminais → ok com status Homologated e campos preservados', () => {
    const row = homologatedRow();
    const r = amendmentFromRow(row);
    assert.equal(isOk(r), true);
    if (!r.ok) return;
    assert.equal(r.value.status, 'Homologated');
    assert.notEqual(r.value.signedDocumentRef, null, 'signedDocumentRef deve ser preservado');
    assert.notEqual(r.value.homologatedAt, null, 'homologatedAt deve ser preservado');
    assert.notEqual(r.value.homologatedBy, null, 'homologatedBy deve ser preservado');
    if (r.value.homologatedAt !== null) {
      assert.equal(
        r.value.homologatedAt.getTime(),
        row.homologatedAt!.getTime(),
        'homologatedAt deve ser preservado no round-trip',
      );
    }
  });
});

describe("amendmentFromRow — shapes impossíveis → tagged error com payload (CA6 — DON'T C§29)", () => {
  it("Pending + homologatedAt != null → err({ tag: 'AmendmentMapperImpossibleShape' })", () => {
    const row = pendingWithHomologatedAtRow();
    const r = amendmentFromRow(row);
    assert.equal(
      isErr(r),
      true,
      'Pending com homologatedAt preenchido deve ser rejeitado pelo mapper',
    );
    if (!r.ok) {
      assert.equal(
        (r.error as unknown as { tag: string }).tag,
        'AmendmentMapperImpossibleShape',
        "tag deve ser 'AmendmentMapperImpossibleShape'",
      );
      assert.equal(typeof (r.error as unknown as { reason: string }).reason, 'string');
    }
  });

  it("Pending + homologatedBy != null → err({ tag: 'AmendmentMapperImpossibleShape' })", () => {
    const row = pendingWithHomologatedByRow();
    const r = amendmentFromRow(row);
    assert.equal(
      isErr(r),
      true,
      'Pending com homologatedBy preenchido deve ser rejeitado pelo mapper',
    );
    if (!r.ok) {
      assert.equal((r.error as unknown as { tag: string }).tag, 'AmendmentMapperImpossibleShape');
      assert.equal(typeof (r.error as unknown as { reason: string }).reason, 'string');
    }
  });

  it("Homologated + signedDocumentRef null → err({ tag: 'AmendmentMapperImpossibleShape' })", () => {
    const row = homologatedWithoutDocRow();
    const r = amendmentFromRow(row);
    assert.equal(
      isErr(r),
      true,
      'Homologated sem signedDocumentRef deve ser rejeitado pelo mapper',
    );
    if (!r.ok) {
      assert.equal((r.error as unknown as { tag: string }).tag, 'AmendmentMapperImpossibleShape');
      assert.equal(typeof (r.error as unknown as { reason: string }).reason, 'string');
    }
  });

  it("Homologated + homologatedAt null → err({ tag: 'AmendmentMapperImpossibleShape' })", () => {
    const row = homologatedWithoutAtRow();
    const r = amendmentFromRow(row);
    assert.equal(isErr(r), true, 'Homologated sem homologatedAt deve ser rejeitado pelo mapper');
    if (!r.ok) {
      assert.equal((r.error as unknown as { tag: string }).tag, 'AmendmentMapperImpossibleShape');
      assert.equal(typeof (r.error as unknown as { reason: string }).reason, 'string');
    }
  });

  it("Homologated + homologatedBy null → err({ tag: 'AmendmentMapperImpossibleShape' })", () => {
    const row = homologatedWithoutByRow();
    const r = amendmentFromRow(row);
    assert.equal(isErr(r), true, 'Homologated sem homologatedBy deve ser rejeitado pelo mapper');
    if (!r.ok) {
      assert.equal((r.error as unknown as { tag: string }).tag, 'AmendmentMapperImpossibleShape');
      assert.equal(typeof (r.error as unknown as { reason: string }).reason, 'string');
    }
  });
});

describe('amendmentFromRow — CA7 + CA6: impactValueCents = 0 rejeitado com tagged payload', () => {
  it("Row Addition + impactValueCents = 0 → err({ tag: 'AmendmentMapperImpossibleShape' })", () => {
    const row: AmendmentRow = {
      ...AMENDMENT_BASE_ROW,
      kind: 'Addition',
      impactValueCents: 0,
      status: 'Pending',
      signedDocumentRef: null,
      signedAt: null,
      homologatedAt: null,
      homologatedBy: null,
    };
    const r = amendmentFromRow(row);
    assert.equal(
      isErr(r),
      true,
      'Row Addition + impactValueCents = 0 deve ser rejeitado pelo mapper como shape impossível',
    );
    if (!r.ok) {
      assert.equal(
        (r.error as unknown as { tag: string }).tag,
        'AmendmentMapperImpossibleShape',
        "tag deve ser 'AmendmentMapperImpossibleShape'",
      );
      assert.equal(typeof (r.error as unknown as { reason: string }).reason, 'string');
    }
  });

  it("Row Suppression + impactValueCents = 0 → err({ tag: 'AmendmentMapperImpossibleShape' })", () => {
    const row: AmendmentRow = {
      ...AMENDMENT_BASE_ROW,
      kind: 'Suppression',
      impactValueCents: 0,
      status: 'Pending',
      signedDocumentRef: null,
      signedAt: null,
      homologatedAt: null,
      homologatedBy: null,
    };
    const r = amendmentFromRow(row);
    assert.equal(
      isErr(r),
      true,
      'Row Suppression + impactValueCents = 0 deve ser rejeitado pelo mapper como shape impossível',
    );
    if (!r.ok) {
      assert.equal((r.error as unknown as { tag: string }).tag, 'AmendmentMapperImpossibleShape');
      assert.equal(typeof (r.error as unknown as { reason: string }).reason, 'string');
    }
  });
});

describe('amendmentFromRow — DB corrompido: kind inválido (CA6 — tagged payload)', () => {
  it("row com kind desconhecido → err({ tag: 'AmendmentMapperInvalidKind', attemptedValue })", () => {
    const BAD_KIND = 'UnknownKind';
    const row = {
      ...AMENDMENT_BASE_ROW,
      kind: BAD_KIND,
      status: 'Pending',
      signedDocumentRef: null,
      signedAt: null,
      homologatedAt: null,
      homologatedBy: null,
    } as unknown as AmendmentRow;
    const r = amendmentFromRow(row);
    assert.equal(isErr(r), true, 'row com kind inválido deve ser rejeitado');
    if (!r.ok) {
      assert.equal(
        (r.error as unknown as { tag: string }).tag,
        'AmendmentMapperInvalidKind',
        "tag deve ser 'AmendmentMapperInvalidKind'",
      );
      assert.equal(
        (r.error as unknown as { attemptedValue: string }).attemptedValue,
        BAD_KIND,
        'payload.attemptedValue deve carregar o kind que causou a falha',
      );
    }
  });

  it("row com id inválido → err({ tag: 'AmendmentMapperInvalidId', attemptedValue })", () => {
    const BAD_ID = 'not-a-uuid-at-all';
    const row = {
      ...AMENDMENT_BASE_ROW,
      id: BAD_ID,
      status: 'Pending',
      signedDocumentRef: null,
      signedAt: null,
      homologatedAt: null,
      homologatedBy: null,
    } as unknown as AmendmentRow;
    const r = amendmentFromRow(row);
    assert.equal(isErr(r), true, 'row com id inválido deve ser rejeitado');
    if (!r.ok) {
      assert.equal((r.error as unknown as { tag: string }).tag, 'AmendmentMapperInvalidId');
      assert.equal((r.error as unknown as { attemptedValue: string }).attemptedValue, BAD_ID);
    }
  });
});

describe('amendmentFromRow — DB corrompido: newEndDate inválido em TermChange', () => {
  it('TermChange com newEndDate inválido → AmendmentMapperInvalidDate no campo newEndDate, causa plain-date-invalid-date', () => {
    const row: AmendmentRow = {
      ...pendingWithoutDocRow(),
      kind: 'TermChange',
      impactValueCents: null,
      newEndDate: new Date('invalid'),
    };
    assert.deepEqual(amendmentFromRow(row), {
      ok: false,
      error: {
        tag: 'AmendmentMapperInvalidDate',
        field: 'newEndDate',
        reason: 'plain-date-invalid-date',
      },
    });
  });
});
