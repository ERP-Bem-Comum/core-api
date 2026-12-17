import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import * as Money from '#src/shared/kernel/money.ts';
import * as Competencia from '#src/modules/financial/domain/document/competencia.ts';
import * as Retention from '#src/modules/financial/domain/shared/retention.ts';
import * as SourceFileRef from '#src/modules/financial/domain/document/source-file-ref.ts';
import * as DocumentId from '#src/modules/financial/domain/shared/document-id.ts';
import { createMockDocumentReader } from '#src/modules/financial/adapters/document-reader/mock.ts';
import { createInMemorySourceFileStorage } from '#src/modules/financial/adapters/storage/source-file-storage.in-memory.ts';
import type { DocumentReaderResult } from '#src/modules/financial/domain/document-reader/types.ts';
import { readerResultToDraft } from '#src/modules/financial/application/document-reader-to-draft.ts';
import type { FindDuplicateDocumentQuery } from '#src/modules/financial/application/use-cases/find-duplicate-document.ts';
import {
  ingestDocument,
  type IngestDocumentDeps,
} from '#src/modules/financial/application/use-cases/ingest-document.ts';
import type {
  SourceFileStoragePort,
  SourceFileUploadInput,
} from '#src/modules/financial/application/ports/source-file-storage.ts';
import type {
  SaveDraftCommand,
  SaveDraftOutput,
  SaveDraftError,
} from '#src/modules/financial/application/use-cases/save-draft.ts';

const must = <T, E>(r: Result<T, E>): T => {
  if (!r.ok) throw new Error(`esperava ok, veio err: ${JSON.stringify(r.error)}`);
  return r.value;
};

const SEED: DocumentReaderResult = {
  resolvedVia: 'xml',
  type: 'NFS-e',
  documentNumber: '2024-0537',
  competence: must(Competencia.fromString('2026-04')),
  issueDate: new Date('2026-04-28T00:00:00.000Z'),
  supplier: { legalName: 'RAZAO SOCIAL LTDA', taxId: '12345678000199' },
  grossValue: must(Money.fromCents(100000)),
  retentions: [
    must(Retention.create({ type: 'ISS', baseCents: 100000, rateBps: 500, valueCents: 5000 })),
  ],
};

const STORED = must(
  SourceFileRef.create({
    bucket: 'fin-documents',
    key: 'financial/doc/nota.pdf',
    hashSha256: 'a'.repeat(64),
    sizeBytes: 2048,
    mimeType: 'application/pdf',
  }),
);

const storageSpy = (behavior: Result<SourceFileRef.SourceFileRef, 'source-file-upload-failed'>) => {
  const calls: SourceFileUploadInput[] = [];
  const removeCalls: SourceFileRef.SourceFileRef[] = [];
  const port: SourceFileStoragePort = {
    upload: (input) => {
      calls.push(input);
      return Promise.resolve(behavior);
    },
    remove: (ref) => {
      removeCalls.push(ref);
      return Promise.resolve(ok(undefined));
    },
    download: (ref) => Promise.resolve(ok({ bytes: new Uint8Array(), mimeType: ref.mimeType })),
  };
  return { calls, removeCalls, port };
};

const saveDraftSpy = () => {
  const commands: SaveDraftCommand[] = [];
  const fn = (cmd: SaveDraftCommand): Promise<Result<SaveDraftOutput, SaveDraftError>> => {
    commands.push(cmd);
    return Promise.resolve(ok({ documentId: cmd.id ?? DocumentId.generate() }));
  };
  return { commands, fn };
};

const nothingLaunched: IngestDocumentDeps['findDuplicateDocument'] = () =>
  Promise.resolve(ok(null));

const INPUT = {
  bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
  fileName: 'nota.pdf',
  mimeType: 'application/pdf',
  uploadedBy: '00000000-0000-4000-8000-000000000001',
};

describe('financial/application/document-reader-to-draft (mapper)', () => {
  it('CA4: mapeia DocumentReaderResult → rascunho (Money→cents, Competencia→string, retenções; #566)', () => {
    const draft = readerResultToDraft({ ...SEED, description: 'Serviço de consultoria' });
    assert.equal(draft.type, 'NFS-e');
    assert.equal(draft.documentNumber, '2024-0537');
    assert.equal(draft.competencia, '2026-04');
    assert.equal(draft.grossValueCents, 100000);
    assert.deepEqual(draft.retentions, [
      { type: 'ISS', baseCents: 100000, rateBps: 500, valueCents: 5000 },
    ]);
    assert.equal(draft.description, 'Serviço de consultoria');
    assert.doesNotMatch(draft.description ?? '', /Fornecedor lido|RAZAO SOCIAL/);
    assert.equal('supplierRef' in draft, false);
  });

  it('CA4b: sem descrição no reader → não polui `description` (#566)', () => {
    const draft = readerResultToDraft(SEED);
    assert.equal('description' in draft, false);
  });
});

describe('financial/application/use-cases/ingest-document', () => {
  it('CA1: sucesso → guarda o PDF + rascunho pré-preenchido + resolvedVia', async () => {
    const storage = storageSpy(ok(STORED));
    const save = saveDraftSpy();
    const ingest = ingestDocument({
      reader: createMockDocumentReader({ result: SEED }),
      storage: storage.port,
      saveDraft: save.fn,
      idGen: DocumentId.generate,
      findDuplicateDocument: nothingLaunched,
    });
    const r = await ingest(INPUT);
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.value.resolvedVia, 'xml');
    assert.equal(storage.calls.length, 1);
    assert.equal(save.commands.length, 1);
    assert.equal(save.commands[0]?.type, 'NFS-e');
    assert.notEqual(save.commands[0]?.sourceFile, undefined);
  });

  it('CA2: erro de LEITURA (scanned) → guarda o PDF + rascunho vazio + resolvedVia null', async () => {
    const storage = storageSpy(ok(STORED));
    const save = saveDraftSpy();
    const ingest = ingestDocument({
      reader: createMockDocumentReader({ error: 'scanned-unsupported' }),
      storage: storage.port,
      saveDraft: save.fn,
      idGen: DocumentId.generate,
      findDuplicateDocument: nothingLaunched,
    });
    const r = await ingest(INPUT);
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.value.resolvedVia, null);
    assert.equal(storage.calls.length, 1);
    assert.equal(save.commands[0]?.type, undefined);
    assert.notEqual(save.commands[0]?.sourceFile, undefined);
  });

  it('CA3: erro de RECURSO (bomb) → err, NÃO guarda o PDF nem cria rascunho', async () => {
    const storage = storageSpy(ok(STORED));
    const save = saveDraftSpy();
    const ingest = ingestDocument({
      reader: createMockDocumentReader({ error: 'decompression-limit-exceeded' }),
      storage: storage.port,
      saveDraft: save.fn,
      idGen: DocumentId.generate,
      findDuplicateDocument: nothingLaunched,
    });
    const r = await ingest(INPUT);
    assert.equal(r.ok, false);
    assert.equal(storage.calls.length, 0);
    assert.equal(save.commands.length, 0);
  });

  it('CA6: falha de upload → err (sem rascunho)', async () => {
    const storage = storageSpy(err('source-file-upload-failed'));
    const save = saveDraftSpy();
    const ingest = ingestDocument({
      reader: createMockDocumentReader({ result: SEED }),
      storage: storage.port,
      saveDraft: save.fn,
      idGen: DocumentId.generate,
      findDuplicateDocument: nothingLaunched,
    });
    const r = await ingest(INPUT);
    assert.equal(r.ok, false);
    assert.equal(save.commands.length, 0);
  });

  it('F1/F2: fileName com path-traversal → err e NÃO grava (validação antes do write)', async () => {
    const storage = createInMemorySourceFileStorage();
    const r = await storage.upload({
      documentId: DocumentId.generate(),
      bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
      mimeType: 'application/pdf',
      fileName: '../../evil',
    });
    assert.equal(r.ok, false);
  });

  it('F4: saveDraft falha após upload → remove o comprovante órfão (best-effort)', async () => {
    const storage = storageSpy(ok(STORED));
    const failingSaveDraft = (): Promise<Result<SaveDraftOutput, SaveDraftError>> =>
      Promise.resolve(err('document-repository-failure'));
    const ingest = ingestDocument({
      reader: createMockDocumentReader({ result: SEED }),
      storage: storage.port,
      saveDraft: failingSaveDraft,
      idGen: DocumentId.generate,
      findDuplicateDocument: nothingLaunched,
    });
    const r = await ingest(INPUT);
    assert.equal(r.ok, false);
    assert.equal(storage.calls.length, 1);
    assert.equal(storage.removeCalls.length, 1);
  });
});

describe('financial/application/use-cases/ingest-document — aviso de nota já lançada', () => {
  const SUPPLIER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const FINDING = {
    error: 'document-duplicate-number',
    existingId: DocumentId.generate(),
  } as const;

  const ingestWith = async (
    seed: Parameters<typeof createMockDocumentReader>[0],
    answer: Awaited<ReturnType<IngestDocumentDeps['findDuplicateDocument']>>,
  ) => {
    const save = saveDraftSpy();
    const queries: FindDuplicateDocumentQuery[] = [];
    const result = await ingestDocument({
      reader: createMockDocumentReader(seed),
      storage: storageSpy(ok(STORED)).port,
      saveDraft: save.fn,
      idGen: DocumentId.generate,
      resolveSupplierByCnpj: () => Promise.resolve(ok(SUPPLIER)),
      findDuplicateDocument: (query) => {
        queries.push(query);
        return Promise.resolve(answer);
      },
    })(INPUT);
    return { output: must(result), queries, saved: save.commands.length };
  };

  it('a nota lida já foi lançada → cria o rascunho e devolve a duplicidade encontrada', async () => {
    const { output, queries, saved } = await ingestWith({ result: SEED }, ok(FINDING));

    assert.deepEqual(output.duplicate, FINDING);
    assert.equal(saved, 1);
    assert.deepEqual(queries, [
      {
        documentId: String(output.documentId),
        type: 'NFS-e',
        supplierRef: SUPPLIER,
        documentNumber: '2024-0537',
      },
    ]);
  });

  it('a consulta falha → cria o rascunho sem aviso', async () => {
    const { output, saved } = await ingestWith(
      { result: SEED },
      err('document-identity-read-failure'),
    );

    assert.equal(output.duplicate, null);
    assert.equal(saved, 1);
  });

  it('o arquivo não diz o tipo → não consulta e não avisa', async () => {
    const { output, queries } = await ingestWith({ error: 'scanned-unsupported' }, ok(FINDING));

    assert.equal(output.duplicate, null);
    assert.deepEqual(queries, []);
  });
});

describe('financial/application/use-cases/ingest-document — auto-preenche fornecedor por CNPJ', () => {
  it('CNPJ do emitente casa um fornecedor cadastrado → rascunho leva supplierRef', async () => {
    const storage = storageSpy(ok(STORED));
    const save = saveDraftSpy();
    const SUP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const resolvedTaxIds: string[] = [];
    const ingest = ingestDocument({
      reader: createMockDocumentReader({ result: SEED }),
      storage: storage.port,
      saveDraft: save.fn,
      idGen: DocumentId.generate,
      findDuplicateDocument: nothingLaunched,
      resolveSupplierByCnpj: (taxId: string) => {
        resolvedTaxIds.push(taxId);
        return Promise.resolve(ok(taxId === '12345678000199' ? SUP : null));
      },
    });
    const r = await ingest(INPUT);
    assert.equal(r.ok, true);
    assert.deepEqual(resolvedTaxIds, ['12345678000199']);
    assert.equal(save.commands[0]?.supplierRef, SUP);
  });

  it('CNPJ do emitente NÃO casa → sem supplierRef (humano seleciona — back-compat)', async () => {
    const storage = storageSpy(ok(STORED));
    const save = saveDraftSpy();
    const ingest = ingestDocument({
      reader: createMockDocumentReader({ result: SEED }),
      storage: storage.port,
      saveDraft: save.fn,
      idGen: DocumentId.generate,
      findDuplicateDocument: nothingLaunched,
      resolveSupplierByCnpj: () => Promise.resolve(ok(null)),
    });
    const r = await ingest(INPUT);
    assert.equal(r.ok, true);
    assert.equal(save.commands[0]?.supplierRef, undefined);
  });

  it('sem o resolver (dep ausente) → sem supplierRef (comportamento atual intacto)', async () => {
    const storage = storageSpy(ok(STORED));
    const save = saveDraftSpy();
    const ingest = ingestDocument({
      reader: createMockDocumentReader({ result: SEED }),
      storage: storage.port,
      saveDraft: save.fn,
      idGen: DocumentId.generate,
      findDuplicateDocument: nothingLaunched,
    });
    const r = await ingest(INPUT);
    assert.equal(r.ok, true);
    assert.equal(save.commands[0]?.supplierRef, undefined);
  });
});
