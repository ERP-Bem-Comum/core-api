import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import * as Money from '#src/shared/kernel/money.ts';
import { SupplierRef } from '#src/modules/partners/public-api/refs.ts';
import { DocumentId } from '#src/modules/financial/domain/shared/ids.ts';
import * as Document from '#src/modules/financial/domain/document/document.ts';
import {
  checkDraftVersion,
  staleDraftReason,
  wasSubmittedAfter,
} from '#src/modules/financial/domain/document/draft-version.ts';
import type { LoadedDocument } from '#src/modules/financial/domain/document/repository.ts';

const supplier = SupplierRef.rehydrate('11111111-1111-4111-8111-111111111111');
const grossValue = Money.fromCents(100000);
if (!supplier.ok || !grossValue.ok) throw new Error('test setup: refs');

const draft = Document.saveDraft({
  id: DocumentId.generate(),
  documentNumber: '1245',
  type: 'NFS-e',
  supplier: supplier.value,
  paymentMethod: 'PIX',
  grossValue: grossValue.value,
  dueDate: new Date('2026-12-30'),
});
if (!draft.ok) throw new Error('test setup: draft');
const submitted = Document.submit(draft.value.document);
if (!submitted.ok) throw new Error('test setup: submit');

const storedDraft = (version: number): LoadedDocument => ({
  document: draft.value.document,
  payables: null,
  version,
  submittedVersion: null,
});

const storedOpen = (version: number, submittedVersion: number | null): LoadedDocument => ({
  document: submitted.value.document,
  payables: submitted.value.payables,
  version,
  submittedVersion,
});

describe('checkDraftVersion', () => {
  it('devolve o rascunho quando a versão aberta é a gravada', () => {
    assert.deepEqual(checkDraftVersion(storedDraft(3), 3), {
      ok: true,
      value: draft.value.document,
    });
    assert.equal(staleDraftReason(storedDraft(3), 3), null);
  });

  it('rascunho gravado em outra versão é document-version-conflict', () => {
    assert.equal(staleDraftReason(storedDraft(4), 3), 'document-version-conflict');
  });

  it('rascunho que já foi concluído é document-already-submitted, em qualquer versão', () => {
    assert.equal(staleDraftReason(storedOpen(4, 4), 3), 'document-already-submitted');
    assert.equal(staleDraftReason(storedOpen(4, 4), 4), 'document-already-submitted');
  });

  it('documento que nunca foi rascunho é invalid-state-transition, em qualquer versão', () => {
    assert.equal(staleDraftReason(storedOpen(4, null), 3), 'invalid-state-transition');
    assert.equal(staleDraftReason(storedOpen(4, null), 4), 'invalid-state-transition');
  });
});

describe('wasSubmittedAfter', () => {
  it('a versão aberta é anterior à conclusão, mesmo com mudanças depois dela', () => {
    assert.equal(wasSubmittedAfter(storedOpen(1, 1), 0), true);
    assert.equal(wasSubmittedAfter(storedOpen(7, 1), 0), true);
  });

  it('quem abriu o documento já concluído não abriu um rascunho', () => {
    assert.equal(wasSubmittedAfter(storedOpen(1, 1), 1), false);
    assert.equal(wasSubmittedAfter(storedOpen(7, 1), 3), false);
  });

  it('rascunho e lançamento direto nunca foram concluídos a partir de rascunho', () => {
    assert.equal(wasSubmittedAfter(storedDraft(5), 0), false);
    assert.equal(wasSubmittedAfter(storedOpen(5, null), 0), false);
  });
});
