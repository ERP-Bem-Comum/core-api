import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import * as Document from '#src/modules/contracts/domain/document/document.ts';
import type {
  ContractDocument,
  CreateContractDocumentInput,
} from '#src/modules/contracts/domain/document/types.ts';
import * as DocumentId from '#src/modules/contracts/domain/shared/document-id.ts';
import * as ContractId from '#src/modules/contracts/domain/shared/contract-id.ts';
import {
  createBucketName,
  createStorageKey,
} from '#src/modules/contracts/application/ports/document-storage.types.ts';
import * as UserRef from '#src/shared/kernel/user-ref.ts';

const fromOk = <T>(r: { ok: true; value: T } | { ok: false; error: unknown }, label: string): T => {
  if (!r.ok) throw new Error(`fixture ${label} invalida: ${JSON.stringify(r.error)}`);
  return r.value;
};

const VALID_HASH = 'a'.repeat(64);
const VALID_UUID = '11111111-1111-4111-8111-111111111111';

const baseInput = (): CreateContractDocumentInput => ({
  id: DocumentId.generate(),
  parentType: 'Contract',
  parentId: fromOk(ContractId.rehydrate(VALID_UUID), 'contractId'),
  categoria: 'signed_contract',
  fileName: 'contrato-001.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 12_345,
  hashSha256: VALID_HASH,
  bucket: fromOk(createBucketName('contracts-documents'), 'bucket'),
  storageKey: fromOk(createStorageKey('contracts/2026/contrato-001.pdf'), 'key'),
  signedElectronically: true,
  version: 1,
  uploadedAt: new Date('2026-05-22T10:00:00.000Z'),
  uploadedBy: fromOk(UserRef.rehydrate(VALID_UUID), 'userRef'),
  retentionUntil: null,
});

describe('Document.create', () => {
  it("CA-T39: input valido retorna ok(ContractDocument) status='Active'", () => {
    const r = Document.create(baseInput());

    assert.equal(r.ok, true);
    if (r.ok) {
      const doc: ContractDocument = r.value.document;
      assert.equal(doc.status, 'Active');
      assert.equal(doc.fileName, 'contrato-001.pdf');
      assert.equal(doc.version, 1);
      assert.equal(doc.signedElectronically, true);
      assert.equal(doc.retentionUntil, null);
    }
  });

  it('CA-T40: create retorna evento ContractDocumentAnexado com campos completos (shape de domain)', () => {
    const input = baseInput();

    const r = Document.create(input);

    assert.equal(r.ok, true);
    if (r.ok) {
      const event = r.value.event;
      assert.equal(event.type, 'ContractDocumentAttached');
      assert.equal(event.documentId, input.id);
      assert.equal(event.parentType, 'Contract');
      assert.equal(event.parentId, input.parentId);
      assert.equal(event.categoria, 'signed_contract');
      assert.equal(event.fileName, 'contrato-001.pdf');
      assert.equal(event.mimeType, 'application/pdf');
      assert.equal(event.sizeBytes, 12_345);
      assert.equal(event.hashSha256, VALID_HASH);
      assert.equal(event.bucket, input.bucket);
      assert.equal(event.storageKey, input.storageKey);
      assert.equal(event.signedElectronically, true);
      assert.equal(event.version, 1);
      assert.equal(event.uploadedBy, input.uploadedBy);
      assert.equal(event.retentionUntil, null);
      assert.equal(event.occurredAt.toISOString(), input.uploadedAt.toISOString());
    }
  });

  it('CA-T41: fileName vazio retorna err document-invalid-file-name', () => {
    const input = { ...baseInput(), fileName: '' };

    const r = Document.create(input);

    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'document-invalid-file-name');
  });

  it('CA-T42: fileName > 255 chars retorna err document-invalid-file-name', () => {
    const input = { ...baseInput(), fileName: 'a'.repeat(256) };

    const r = Document.create(input);

    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'document-invalid-file-name');
  });

  it('CA-T43: mimeType vazio retorna err document-empty-mime-type', () => {
    const input = { ...baseInput(), mimeType: '' };

    const r = Document.create(input);

    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'document-empty-mime-type');
  });

  it('CA-T44: sizeBytes < 0 retorna err document-negative-size', () => {
    const input = { ...baseInput(), sizeBytes: -1 };

    const r = Document.create(input);

    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'document-negative-size');
  });

  it('CA-T45: hashSha256 invalido retorna err document-invalid-hash-sha256', () => {
    const input = { ...baseInput(), hashSha256: 'A'.repeat(64) };

    const r = Document.create(input);

    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'document-invalid-hash-sha256');
  });

  it('CA-T46: version < 1 retorna err document-invalid-version', () => {
    const input = { ...baseInput(), version: 0 };

    const r = Document.create(input);

    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'document-invalid-version');
  });

  it('CA-T47: retentionUntil < uploadedAt retorna err document-retention-before-upload', () => {
    const input = {
      ...baseInput(),
      uploadedAt: new Date('2026-05-22T10:00:00.000Z'),
      retentionUntil: new Date('2026-05-20T10:00:00.000Z'),
    };

    const r = Document.create(input);

    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'document-retention-before-upload');
  });

  it('CA-T48: retentionUntil null retorna ok (sem retencao)', () => {
    const input = { ...baseInput(), retentionUntil: null };

    const r = Document.create(input);

    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.value.document.retentionUntil, null);
  });
});
