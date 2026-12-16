import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import * as Money from '#src/shared/kernel/money.ts';
import { SupplierRef } from '#src/modules/partners/public-api/refs.ts';
import { DocumentId } from '#src/modules/financial/domain/shared/ids.ts';
import * as Document from '#src/modules/financial/domain/document/document.ts';

const money = (n: number): Money.Money => {
  const r = Money.fromCents(n);
  if (!r.ok) throw new Error('test setup: money');
  return r.value;
};
const supplier = (): SupplierRef => {
  const r = SupplierRef.rehydrate('11111111-1111-4111-8111-111111111111');
  if (!r.ok) throw new Error('test setup: supplier');
  return r.value;
};

describe('financial/domain/document — rascunho (US7)', () => {
  it('CT-024: salvar rascunho parcial persiste em Draft sem gerar títulos', () => {
    const r = Document.saveDraft({
      id: DocumentId.generate(),
      documentNumber: 'NFS-1',
      type: 'NFS-e',
    });
    assert.equal(isOk(r), true);
    if (r.ok) {
      assert.equal(r.value.document.status, 'Draft');
      assert.equal(r.value.document.documentNumber, 'NFS-1');
      assert.equal(r.value.document.supplier, null);
      assert.ok(r.value.events.some((e) => e.type === 'DocumentDraftSaved'));
    }
  });

  it('CT-025: submeter rascunho completo promove para Open e gera títulos', () => {
    const draft = Document.saveDraft({
      id: DocumentId.generate(),
      documentNumber: 'BOL-1',
      type: 'Boleto',
      supplier: supplier(),
      paymentMethod: 'PIX',
      grossValue: money(100000),
      dueDate: new Date('2026-07-01'),
    });
    if (!draft.ok) throw new Error('saveDraft falhou');
    const r = Document.submit(draft.value.document);
    assert.equal(isOk(r), true);
    if (r.ok) {
      assert.equal(r.value.document.status, 'Open');
      assert.equal(r.value.payables.parent.value.cents, 100000);
    }
  });

  it('CT-026: submeter rascunho incompleto é rejeitado', () => {
    const draft = Document.saveDraft({ id: DocumentId.generate(), documentNumber: 'BOL-1' });
    if (!draft.ok) throw new Error('saveDraft falhou');
    const r = Document.submit(draft.value.document);
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'document-incomplete');
  });

  it('submeter rascunho de DANFE preserva a chave de acesso', () => {
    const accessKey = '35261200000000000100550010000012451000012459';
    const draft = Document.saveDraft({
      id: DocumentId.generate(),
      documentNumber: '1245',
      series: '1',
      type: 'DANFE',
      supplier: supplier(),
      paymentMethod: 'TED',
      grossValue: money(842000),
      dueDate: new Date('2026-12-30'),
      accessKey,
    });
    if (!draft.ok) throw new Error('saveDraft falhou');

    const r = Document.submit(draft.value.document);

    assert.ok(r.ok, r.ok ? '' : r.error);
    assert.equal(r.value.document.accessKey, accessKey);
  });

  it('concluir trata a chave de acesso vazia como ausente', () => {
    const draft = Document.saveDraft({
      id: DocumentId.generate(),
      documentNumber: 'BOL-1',
      type: 'Boleto',
      supplier: supplier(),
      paymentMethod: 'PIX',
      grossValue: money(100000),
      dueDate: new Date('2026-07-01'),
      accessKey: '',
    });
    if (!draft.ok) throw new Error('saveDraft falhou');

    const r = Document.submit(draft.value.document);

    assert.ok(r.ok, r.ok ? '' : r.error);
    assert.equal(r.value.document.accessKey, null);
  });

  it('rascunho com chave de acesso parcial é recusado já ao salvar', () => {
    const r = Document.saveDraft({
      id: DocumentId.generate(),
      type: 'DANFE',
      accessKey: '3526120000000000010055',
    });

    assert.deepEqual(r, { ok: false, error: 'invalid-access-key' });
  });

  it('rascunho com chave mascarada guarda só os 44 dígitos', () => {
    const r = Document.saveDraft({
      id: DocumentId.generate(),
      type: 'DANFE',
      accessKey: '3526 1200 0000 0000 0100 5500 1000 0012 4510 0001 2459',
    });

    assert.ok(r.ok);
    assert.equal(r.value.document.accessKey, '35261200000000000100550010000012451000012459');
  });

  it('rascunho com chave sem dígito algum é recusado', () => {
    const r = Document.saveDraft({ id: DocumentId.generate(), accessKey: 'abc' });

    assert.deepEqual(r, { ok: false, error: 'invalid-access-key' });
  });

  it('rascunho com chave vazia ou ausente é salvo como veio', () => {
    const empty = Document.saveDraft({ id: DocumentId.generate(), accessKey: '' });
    const absent = Document.saveDraft({ id: DocumentId.generate() });

    assert.ok(empty.ok && absent.ok);
    assert.equal(empty.value.document.accessKey, '');
    assert.equal(absent.value.document.accessKey, null);
  });
});
