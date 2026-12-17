import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomInt } from 'node:crypto';

import * as Money from '#src/shared/kernel/money.ts';
import { newUuid } from '#src/shared/utils/id.ts';
import { SupplierRef } from '#src/modules/partners/public-api/refs.ts';
import * as DocumentId from '#src/modules/financial/domain/shared/document-id.ts';
import * as Document from '#src/modules/financial/domain/document/document.ts';
import type { DocumentRepository } from '#src/modules/financial/domain/document/repository.ts';
import type { DocumentType } from '#src/modules/financial/domain/document/types.ts';
import type { DocumentIdentityReader } from '#src/modules/financial/application/ports/document-identity-reader.ts';
import {
  findDuplicate,
  identitiesOf,
  type DocumentIdentity,
  type DocumentIdentityInput,
} from '#src/modules/financial/domain/document/document-identity.ts';

export type DocumentIdentityReaderImpl = Readonly<{
  reader: DocumentIdentityReader;
  repo: DocumentRepository;
}>;

const money = (cents: number): Money.Money => {
  const r = Money.fromCents(cents);
  if (!r.ok) throw new Error('test setup: money');
  return r.value;
};

const freshSupplier = (): SupplierRef => {
  const r = SupplierRef.rehydrate(newUuid());
  if (!r.ok) throw new Error('test setup: supplier');
  return r.value;
};

const freshAccessKey = (): string =>
  Array.from({ length: 44 }, () => String(randomInt(10))).join('');

type OpenSpec = Readonly<{
  supplier: SupplierRef;
  type: DocumentType;
  documentNumber: string;
  series?: string | null;
  accessKey?: string | null;
}>;

const saveOpen = async (repo: DocumentRepository, spec: OpenSpec) => {
  const created = Document.create({
    id: DocumentId.generate(),
    documentNumber: spec.documentNumber,
    series: spec.series ?? null,
    type: spec.type,
    supplier: spec.supplier,
    paymentMethod: 'TED',
    grossValue: money(100000),
    sourceDiscounts: Money.ZERO,
    discounts: Money.ZERO,
    penalty: Money.ZERO,
    interest: Money.ZERO,
    retentions: [],
    registeredTaxes: [],
    dueDate: new Date('2026-12-30'),
    accessKey: spec.accessKey ?? null,
  });
  if (!created.ok) throw new Error(`test setup: create ${created.error}`);
  const saved = await repo.create(
    { document: created.value.document, payables: created.value.payables },
    [],
  );
  if (!saved.ok) throw new Error(`test setup: save ${saved.error}`);
  return created.value.document;
};

const saveDraft = async (repo: DocumentRepository, spec: OpenSpec) => {
  const draft = Document.saveDraft({
    id: DocumentId.generate(),
    documentNumber: spec.documentNumber,
    series: spec.series ?? null,
    type: spec.type,
    supplier: spec.supplier,
    accessKey: spec.accessKey ?? null,
  });
  if (!draft.ok) throw new Error(`test setup: draft ${draft.error}`);
  const saved = await repo.create({ document: draft.value.document, payables: null }, []);
  if (!saved.ok) throw new Error(`test setup: save ${saved.error}`);
  return draft.value.document;
};

const numberIdentity = (
  supplier: SupplierRef,
  type: DocumentType,
  documentNumber: string,
  series: string,
): DocumentIdentity => ({ kind: 'supplier-number', supplier, type, documentNumber, series });

const candidateOf = (
  supplier: SupplierRef,
  type: DocumentType,
  documentNumber: string,
  series: string | null = null,
): DocumentIdentityInput => ({
  id: DocumentId.generate(),
  status: 'Draft',
  type,
  supplier,
  documentNumber,
  series,
  accessKey: null,
});

/**
 * Contrato do leitor de identidade fiscal, comum aos adapters in-memory e Drizzle.
 *
 * @param makeImpl - fábrica do leitor e do repositório que grava no mesmo armazenamento
 */
export const documentIdentityReaderContract = (makeImpl: () => DocumentIdentityReaderImpl) => {
  describe('DocumentIdentityReader — contrato', () => {
    it('acha a DANFE pela chave de acesso, com os campos de identidade', async () => {
      const { reader, repo } = makeImpl();
      const supplier = freshSupplier();
      const accessKey = freshAccessKey();
      const doc = await saveOpen(repo, {
        supplier,
        type: 'DANFE',
        documentNumber: '1245',
        series: '1',
        accessKey,
      });

      const found = await reader.findByIdentities([{ kind: 'access-key', accessKey }]);

      assert.ok(found.ok);
      assert.deepEqual(found.value, [
        {
          id: doc.id,
          status: 'Open',
          type: 'DANFE',
          supplier,
          documentNumber: '1245',
          series: '1',
          accessKey,
        },
      ]);
    });

    it('não devolve DANFE de outra chave', async () => {
      const { reader, repo } = makeImpl();
      await saveOpen(repo, {
        supplier: freshSupplier(),
        type: 'DANFE',
        documentNumber: '1',
        accessKey: freshAccessKey(),
      });

      const found = await reader.findByIdentities([
        { kind: 'access-key', accessKey: freshAccessKey() },
      ]);

      assert.deepEqual(found, { ok: true, value: [] });
    });

    it('acha pelo fornecedor e tipo qualquer que seja o número, incluindo rascunho', async () => {
      const { reader, repo } = makeImpl();
      const supplier = freshSupplier();
      const open = await saveOpen(repo, {
        supplier,
        type: 'NFS-e',
        documentNumber: '14',
        series: '70000',
      });
      const draft = await saveDraft(repo, {
        supplier,
        type: 'NFS-e',
        documentNumber: '15',
        series: '70000',
      });

      const found = await reader.findByIdentities([
        numberIdentity(supplier, 'NFS-e', '14', '70000'),
      ]);

      assert.ok(found.ok);
      assert.deepEqual(found.value.map((d) => d.id).sort(), [open.id, draft.id].sort());
    });

    it('número gravado com espaço à esquerda volta como candidato e é duplicata', async () => {
      const { reader, repo } = makeImpl();
      const supplier = freshSupplier();
      const stored = await saveOpen(repo, { supplier, type: 'Recibo', documentNumber: ' 14' });
      const candidate = candidateOf(supplier, 'Recibo', '14');

      const found = await reader.findByIdentities(identitiesOf(candidate));

      assert.ok(found.ok);
      assert.deepEqual(
        found.value.map((d) => d.id),
        [stored.id],
      );
      assert.equal(findDuplicate(candidate, found.value)?.existingId, stored.id);
    });

    it('número gravado com caixa diferente volta como candidato e é duplicata', async () => {
      const { reader, repo } = makeImpl();
      const supplier = freshSupplier();
      const stored = await saveOpen(repo, {
        supplier,
        type: 'Fatura',
        documentNumber: 'ab-14',
        series: 'x',
      });
      const candidate = candidateOf(supplier, 'Fatura', 'AB-14', 'X');

      const found = await reader.findByIdentities(identitiesOf(candidate));

      assert.ok(found.ok);
      assert.deepEqual(
        found.value.map((d) => d.id),
        [stored.id],
      );
      assert.equal(findDuplicate(candidate, found.value)?.existingId, stored.id);
    });

    it('não devolve documento de outro fornecedor ou tipo', async () => {
      const { reader, repo } = makeImpl();
      const supplier = freshSupplier();
      await saveOpen(repo, { supplier: freshSupplier(), type: 'NFS-e', documentNumber: '14' });
      await saveOpen(repo, { supplier, type: 'RPA', documentNumber: '14' });

      const found = await reader.findByIdentities([numberIdentity(supplier, 'NFS-e', '14', '')]);

      assert.deepEqual(found, { ok: true, value: [] });
    });

    it('com várias identidades devolve os candidatos de cada uma', async () => {
      const { reader, repo } = makeImpl();
      const supplier = freshSupplier();
      const accessKey = freshAccessKey();
      const byKey = await saveOpen(repo, {
        supplier: freshSupplier(),
        type: 'DANFE',
        documentNumber: '1',
        accessKey,
      });
      const byNumber = await saveOpen(repo, {
        supplier,
        type: 'DANFE',
        documentNumber: '2',
        accessKey: freshAccessKey(),
      });

      const found = await reader.findByIdentities([
        { kind: 'access-key', accessKey },
        numberIdentity(supplier, 'DANFE', '2', ''),
      ]);

      assert.ok(found.ok);
      assert.deepEqual(found.value.map((d) => d.id).sort(), [byKey.id, byNumber.id].sort());
    });

    it('sem identidades não devolve documento algum', async () => {
      const { reader, repo } = makeImpl();
      await saveOpen(repo, { supplier: freshSupplier(), type: 'NFS-e', documentNumber: '14' });

      const found = await reader.findByIdentities([]);

      assert.deepEqual(found, { ok: true, value: [] });
    });
  });
};
