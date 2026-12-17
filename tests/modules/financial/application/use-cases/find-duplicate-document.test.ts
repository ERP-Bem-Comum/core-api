import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { err, ok } from '#src/shared/primitives/result.ts';
import {
  duplicateQueryOf,
  findDuplicateDocument,
} from '#src/modules/financial/application/use-cases/find-duplicate-document.ts';
import type { DocumentIdentityReader } from '#src/modules/financial/application/ports/document-identity-reader.ts';
import type { DocumentIdentityInput } from '#src/modules/financial/domain/document/document-identity.ts';
import * as DocumentId from '#src/modules/financial/domain/shared/document-id.ts';
import { SupplierRef } from '#src/modules/partners/public-api/refs.ts';

const AUDITAR = '0b6f3c1e-8d2a-4c5b-9e7f-1a2b3c4d5e6f';
const ACCESS_KEY = '35261200000000000100550010000012451000012459';

const supplier = (raw: string) => {
  const r = SupplierRef.rehydrate(raw);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

const existing: DocumentIdentityInput = {
  id: DocumentId.generate(),
  status: 'Open',
  type: 'DANFE',
  supplier: supplier(AUDITAR),
  documentNumber: '1245',
  series: '1',
  accessKey: ACCESS_KEY,
};

const readerOf = (docs: readonly DocumentIdentityInput[]): DocumentIdentityReader => ({
  findByIdentities: () => Promise.resolve(ok(docs)),
});

describe('duplicateQueryOf', () => {
  it('leva só os campos preenchidos, com o documento que não conta como duplicata', () => {
    assert.deepEqual(
      duplicateQueryOf({ type: 'NFS-e', supplierRef: null, documentNumber: '14' }, existing.id),
      { type: 'NFS-e', documentNumber: '14', documentId: existing.id },
    );
    assert.deepEqual(
      duplicateQueryOf({
        type: 'DANFE',
        supplierRef: AUDITAR,
        documentNumber: '1245',
        series: '1',
        accessKey: ACCESS_KEY,
      }),
      {
        type: 'DANFE',
        supplierRef: AUDITAR,
        documentNumber: '1245',
        series: '1',
        accessKey: ACCESS_KEY,
      },
    );
  });

  it('sem o tipo do documento não há consulta', () => {
    assert.equal(duplicateQueryOf({ documentNumber: '14' }), null);
    assert.equal(duplicateQueryOf({ type: null, documentNumber: '14' }), null);
  });
});

describe('findDuplicateDocument', () => {
  it('aponta o documento já lançado com a mesma chave', async () => {
    const result = await findDuplicateDocument({ documentIdentityReader: readerOf([existing]) })({
      type: 'DANFE',
      accessKey: ACCESS_KEY,
    });

    assert.deepEqual(result, {
      ok: true,
      value: { error: 'document-duplicate-access-key', existingId: existing.id },
    });
  });

  it('chave mascarada é reconhecida como a mesma chave', async () => {
    const result = await findDuplicateDocument({ documentIdentityReader: readerOf([existing]) })({
      type: 'DANFE',
      accessKey: '3526 1200 0000 0000 0100 5500 1000 0012 4510 0001 2459',
    });

    assert.ok(result.ok);
    assert.equal(result.value?.existingId, existing.id);
  });

  it('DANFE sem chave casa com a DANFE já lançada pelo fornecedor, número e série', async () => {
    const result = await findDuplicateDocument({ documentIdentityReader: readerOf([existing]) })({
      type: 'DANFE',
      supplierRef: AUDITAR,
      documentNumber: '1245',
      series: '1',
    });

    assert.deepEqual(result, {
      ok: true,
      value: { error: 'document-duplicate-number', existingId: existing.id },
    });
  });

  it('sem documento igual, não há duplicata', async () => {
    const result = await findDuplicateDocument({ documentIdentityReader: readerOf([]) })({
      type: 'DANFE',
      accessKey: ACCESS_KEY,
    });

    assert.deepEqual(result, { ok: true, value: null });
  });

  it('o documento em edição não é duplicata de si mesmo', async () => {
    const result = await findDuplicateDocument({ documentIdentityReader: readerOf([existing]) })({
      documentId: existing.id,
      type: 'DANFE',
      accessKey: ACCESS_KEY,
    });

    assert.deepEqual(result, { ok: true, value: null });
  });

  it('dados insuficientes para identificar o documento não consultam o leitor', async () => {
    let asked = 0;
    const reader: DocumentIdentityReader = {
      findByIdentities: () => {
        asked += 1;
        return Promise.resolve(ok([existing]));
      },
    };

    const result = await findDuplicateDocument({ documentIdentityReader: reader })({
      type: 'NFS-e',
      documentNumber: '14',
    });

    assert.deepEqual(result, { ok: true, value: null });
    assert.equal(asked, 0);
  });

  it('fornecedor com formato inválido é recusado', async () => {
    const result = await findDuplicateDocument({ documentIdentityReader: readerOf([]) })({
      type: 'NFS-e',
      documentNumber: '14',
      supplierRef: 'nao-e-uuid',
    });

    assert.deepEqual(result, { ok: false, error: 'partner-ref-invalid' });
  });

  it('documentId com formato inválido é recusado', async () => {
    const result = await findDuplicateDocument({ documentIdentityReader: readerOf([]) })({
      documentId: 'nao-e-uuid',
      type: 'DANFE',
      accessKey: ACCESS_KEY,
    });

    assert.deepEqual(result, { ok: false, error: 'document-id-invalid' });
  });

  it('falha do leitor é devolvida como erro', async () => {
    const reader: DocumentIdentityReader = {
      findByIdentities: () => Promise.resolve(err('document-identity-read-failure')),
    };

    const result = await findDuplicateDocument({ documentIdentityReader: reader })({
      type: 'DANFE',
      accessKey: ACCESS_KEY,
    });

    assert.deepEqual(result, { ok: false, error: 'document-identity-read-failure' });
  });
});
