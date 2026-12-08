import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import * as AmendmentError from '#src/modules/contracts/domain/amendment/errors.ts';

describe('errors.ts — Padrão D (DO D§22)', () => {
  it('expõe case constructors como free functions (não namespace-object)', () => {
    const expectedFreeFunctions = [
      'amendmentNumberRequired',
      'amendmentDescriptionRequired',
      'amendmentInvalidCreatedAt',
      'amendmentInvalidNewEndDate',
      'amendmentImpactValueZero',
      'amendmentInvalidEventDate',
      'amendmentNotPending',
      'amendmentDocumentAlreadyAttached',
      'amendmentWithoutSignedDocument',
    ] as const;
    for (const fnName of expectedFreeFunctions) {
      const fn = (AmendmentError as unknown as Record<string, unknown>)[fnName];
      assert.equal(
        typeof fn,
        'function',
        `${fnName} deve ser exportada como free function (Padrão D — DO D§22)`,
      );
    }
  });

  it("NÃO expõe namespace-object aninhado (DON'T D§21)", () => {
    const aliased = (AmendmentError as unknown as Record<string, unknown>)['AmendmentError'];
    assert.equal(
      aliased,
      undefined,
      "errors.ts não pode ter `export const AmendmentError = { ... }` aninhado (DON'T D§21)",
    );
  });

  it('importa via `import * as AmendmentError from "./errors.ts"` (canal canônico)', () => {
    const hasAtLeastOneCtor = typeof AmendmentError.amendmentNumberRequired === 'function';
    assert.equal(hasAtLeastOneCtor, true, 'import * as AmendmentError deve expor case ctors');
  });
});

describe('AmendmentError variants — tagged records (DO D§22 + D24)', () => {
  it('amendmentNumberRequired cria { tag: "AmendmentNumberRequired" } (sem payload)', () => {
    const e = AmendmentError.amendmentNumberRequired();
    assert.equal(e.tag, 'AmendmentNumberRequired');
    assert.equal(Object.keys(e).length, 1);
  });

  it('amendmentDescriptionRequired cria { tag: "AmendmentDescriptionRequired" } (sem payload)', () => {
    const e = AmendmentError.amendmentDescriptionRequired();
    assert.equal(e.tag, 'AmendmentDescriptionRequired');
    assert.equal(Object.keys(e).length, 1);
  });

  it('amendmentInvalidCreatedAt cria { tag: "AmendmentInvalidCreatedAt" } (sem payload)', () => {
    const e = AmendmentError.amendmentInvalidCreatedAt();
    assert.equal(e.tag, 'AmendmentInvalidCreatedAt');
    assert.equal(Object.keys(e).length, 1);
  });

  it('amendmentInvalidNewEndDate cria { tag: "AmendmentInvalidNewEndDate" } (sem payload)', () => {
    const e = AmendmentError.amendmentInvalidNewEndDate();
    assert.equal(e.tag, 'AmendmentInvalidNewEndDate');
    assert.equal(Object.keys(e).length, 1);
  });

  it('amendmentImpactValueZero cria { tag: "AmendmentImpactValueZero" } (sem payload)', () => {
    const e = AmendmentError.amendmentImpactValueZero();
    assert.equal(e.tag, 'AmendmentImpactValueZero');
    assert.equal(Object.keys(e).length, 1);
  });

  it('amendmentInvalidEventDate cria { tag: "AmendmentInvalidEventDate" } (sem payload)', () => {
    const e = AmendmentError.amendmentInvalidEventDate();
    assert.equal(e.tag, 'AmendmentInvalidEventDate');
    assert.equal(Object.keys(e).length, 1);
  });

  it('amendmentNotPending cria { tag: "AmendmentNotPending", currentStatus } (D23)', () => {
    const currentStatus = 'Homologated' as const;
    const e = AmendmentError.amendmentNotPending(currentStatus);
    assert.equal(e.tag, 'AmendmentNotPending');
    assert.equal(e.currentStatus, 'Homologated');
  });

  it('amendmentDocumentAlreadyAttached cria tag sem payload', () => {
    const e = AmendmentError.amendmentDocumentAlreadyAttached();
    assert.equal(e.tag, 'AmendmentDocumentAlreadyAttached');
    assert.equal(Object.keys(e).length, 1);
  });

  it('amendmentWithoutSignedDocument cria tag sem payload', () => {
    const e = AmendmentError.amendmentWithoutSignedDocument();
    assert.equal(e.tag, 'AmendmentWithoutSignedDocument');
    assert.equal(Object.keys(e).length, 1);
  });
});

describe('AmendmentError — tag value matches PascalCase do nome do construtor (D24)', () => {
  it('para cada case ctor `amendmentXxx`, o tag é exatamente `AmendmentXxx`', () => {
    const pairs: readonly (readonly [string, () => Readonly<{ tag: string }>])[] = [
      ['AmendmentNumberRequired', () => AmendmentError.amendmentNumberRequired()],
      ['AmendmentDescriptionRequired', () => AmendmentError.amendmentDescriptionRequired()],
      ['AmendmentInvalidCreatedAt', () => AmendmentError.amendmentInvalidCreatedAt()],
      ['AmendmentInvalidNewEndDate', () => AmendmentError.amendmentInvalidNewEndDate()],
      ['AmendmentImpactValueZero', () => AmendmentError.amendmentImpactValueZero()],
      ['AmendmentInvalidEventDate', () => AmendmentError.amendmentInvalidEventDate()],
      ['AmendmentNotPending', () => AmendmentError.amendmentNotPending('Homologated')],
      ['AmendmentDocumentAlreadyAttached', () => AmendmentError.amendmentDocumentAlreadyAttached()],
      ['AmendmentWithoutSignedDocument', () => AmendmentError.amendmentWithoutSignedDocument()],
    ];
    for (const [expectedTag, ctor] of pairs) {
      const e = ctor();
      assert.equal(e.tag, expectedTag, `case ctor deve produzir tag PascalCase = ${expectedTag}`);
    }
  });
});
