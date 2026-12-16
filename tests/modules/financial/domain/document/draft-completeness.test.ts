import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import * as Money from '#src/shared/kernel/money.ts';
import { SupplierRef } from '#src/modules/partners/public-api/refs.ts';
import { DocumentId } from '#src/modules/financial/domain/shared/ids.ts';
import * as Document from '#src/modules/financial/domain/document/document.ts';
import { missingToSubmit } from '#src/modules/financial/domain/document/draft-completeness.ts';
import type { DraftDocument } from '#src/modules/financial/domain/document/types.ts';

const completeInput = (): Document.SaveDraftInput => {
  const supplier = SupplierRef.rehydrate('11111111-1111-4111-8111-111111111111');
  const grossValue = Money.fromCents(100000);
  if (!supplier.ok || !grossValue.ok) throw new Error('test setup: complete draft');
  return {
    id: DocumentId.generate(),
    documentNumber: '1245',
    type: 'NFS-e',
    supplier: supplier.value,
    paymentMethod: 'PIX',
    grossValue: grossValue.value,
    dueDate: new Date('2026-12-30'),
  };
};

const draftWith = (over: Partial<Document.SaveDraftInput> = {}): DraftDocument => {
  const draft = Document.saveDraft({ ...completeInput(), ...over });
  if (!draft.ok) throw new Error(`test setup: draft ${draft.error}`);
  return draft.value.document;
};

describe('missingToSubmit', () => {
  it('rascunho completo não tem campo faltando e é concluído', () => {
    const draft = draftWith();

    assert.deepEqual(missingToSubmit(draft), []);
    assert.equal(Document.submit(draft).ok, true);
  });

  for (const field of [
    'type',
    'documentNumber',
    'supplier',
    'paymentMethod',
    'grossValue',
    'dueDate',
  ] as const) {
    it(`sem ${field}: aponta só ele, e concluir é recusado`, () => {
      const draft = draftWith({ [field]: null });

      assert.deepEqual(missingToSubmit(draft), [field]);
      assert.deepEqual(Document.submit(draft), { ok: false, error: 'document-incomplete' });
    });
  }

  it('número só com espaços conta como vazio', () => {
    assert.deepEqual(missingToSubmit(draftWith({ documentNumber: '  ' })), ['documentNumber']);
  });

  it('a chave de acesso só falta em DANFE, seja ausente ou vazia', () => {
    assert.deepEqual(missingToSubmit(draftWith({ type: 'DANFE' })), ['accessKey']);
    assert.deepEqual(missingToSubmit(draftWith({ type: 'DANFE', accessKey: '' })), ['accessKey']);
    assert.deepEqual(missingToSubmit(draftWith({ type: 'NFS-e', accessKey: '' })), []);
  });

  it('rascunho vazio aponta todos os campos sempre exigidos', () => {
    const empty = Document.saveDraft({ id: DocumentId.generate() });
    assert.ok(empty.ok);

    assert.deepEqual(missingToSubmit(empty.value.document), [
      'type',
      'documentNumber',
      'supplier',
      'paymentMethod',
      'grossValue',
      'dueDate',
    ]);
  });
});
