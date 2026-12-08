import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import * as Money from '#src/shared/kernel/money.ts';
import { SupplierRef } from '#src/modules/partners/public-api/refs.ts';
import { DocumentId } from '#src/modules/financial/domain/shared/ids.ts';
import * as Retention from '#src/modules/financial/domain/shared/retention.ts';
import * as Document from '#src/modules/financial/domain/document/document.ts';

const SUP = '11111111-1111-4111-8111-111111111111';
const DUE = new Date('2026-07-01');

const money = (n: number): Money.Money => {
  const r = Money.fromCents(n);
  if (!r.ok) throw new Error('setup money');
  return r.value;
};

const supplier = (): SupplierRef => {
  const r = SupplierRef.rehydrate(SUP);
  if (!r.ok) throw new Error('setup supplier');
  return r.value;
};

const ret = (type: 'ISS' | 'IRRF', valueCents: number): Retention.Retention => {
  const r = Retention.create({ type, baseCents: valueCents * 10, rateBps: 1000, valueCents });
  if (!r.ok) throw new Error('setup retention');
  return r.value;
};

const seed = (): Document.CreateDocumentOutput => {
  const r = Document.create({
    id: DocumentId.generate(),
    documentNumber: 'NFS-IDENTITY',
    type: 'NFS-e',
    supplier: supplier(),
    paymentMethod: 'Boleto',
    grossValue: money(100000),
    sourceDiscounts: Money.ZERO,
    discounts: Money.ZERO,
    penalty: Money.ZERO,
    interest: Money.ZERO,
    retentions: [ret('ISS', 5000)],
    registeredTaxes: [],
    dueDate: DUE,
  });
  if (!r.ok) throw new Error('setup create');
  return r.value;
};

describe('financial/domain — a identidade do título sobrevive ao ajuste', () => {
  it('ajustar o documento PRESERVA o id do título-pai', () => {
    const before = seed();

    const adjusted = Document.adjust({
      document: before.document,
      payables: before.payables,
      changes: { grossValue: money(120000) },
      heldPayableIds: [],
    });
    if (!adjusted.ok) throw new Error(`adjust falhou: ${adjusted.error}`);

    assert.equal(
      adjusted.value.payables.parent.id,
      before.payables.parent.id,
      'o id do pai mudou: todo vínculo de remessa gravado com o id antigo virou órfão',
    );
  });

  it('ajustar o documento PRESERVA o id dos títulos-filhos cuja retenção continua existindo', () => {
    const before = seed();
    const childBefore = before.payables.children[0]!;

    const adjusted = Document.adjust({
      document: before.document,
      payables: before.payables,
      changes: { grossValue: money(120000) },
      heldPayableIds: [],
    });
    if (!adjusted.ok) throw new Error(`adjust falhou: ${adjusted.error}`);

    const childAfter = adjusted.value.payables.children.find((c) => c.retentionType === 'ISS');
    assert.ok(childAfter, 'a retenção de ISS continua existindo após o ajuste');
    assert.equal(
      childAfter.id,
      childBefore.id,
      'o filho de ISS trocou de id sem ter deixado de existir',
    );
  });

  describe('quando o título já foi enviado ao banco', () => {
    it('recusa o ajuste de valor quando o título-pai está preso numa remessa viva', () => {
      const before = seed();

      const adjusted = Document.adjust({
        document: before.document,
        payables: before.payables,
        changes: { grossValue: money(120000) },
        heldPayableIds: [before.payables.parent.id],
      });

      assert.equal(adjusted.ok, false, 'o ajuste deveria ter sido recusado');
      if (adjusted.ok) return;
      assert.equal(adjusted.error, 'document-has-held-payable');
    });

    it('recusa também quando quem está preso é um título-filho de retenção', () => {
      const before = seed();
      const child = before.payables.children[0]!;

      const adjusted = Document.adjust({
        document: before.document,
        payables: before.payables,
        changes: { grossValue: money(120000) },
        heldPayableIds: [child.id],
      });

      assert.equal(adjusted.ok, false, 'a retenção presa também bloqueia o ajuste da nota');
      if (adjusted.ok) return;
      assert.equal(adjusted.error, 'document-has-held-payable');
    });

    it('sem título preso, o ajuste segue valendo — a trava não pode virar paralisia', () => {
      const before = seed();

      const adjusted = Document.adjust({
        document: before.document,
        payables: before.payables,
        changes: { grossValue: money(120000) },
        heldPayableIds: [],
      });

      assert.equal(adjusted.ok, true, 'nada preso: o ajuste é legítimo e deve passar');
    });

    it('id preso que não pertence a este documento não bloqueia nada', () => {
      const before = seed();
      const alheio = seed().payables.parent.id;

      const adjusted = Document.adjust({
        document: before.document,
        payables: before.payables,
        changes: { grossValue: money(120000) },
        heldPayableIds: [alheio],
      });

      assert.equal(adjusted.ok, true, 'hold de outra nota não pode travar esta');
    });
  });
});
