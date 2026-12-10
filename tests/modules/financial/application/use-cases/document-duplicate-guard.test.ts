import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { err, ok } from '#src/shared/primitives/result.ts';
import { ClockFixed } from '#src/shared/adapters/clock-fixed.ts';
import { createInMemoryDocumentRepository } from '#src/modules/financial/adapters/persistence/repos/document-repository.in-memory.ts';
import { createInMemoryOutbox } from '#src/modules/financial/adapters/outbox/outbox.in-memory.ts';
import { createInMemoryCedenteAccountStore } from '#src/modules/financial/adapters/persistence/repos/cedente-account-store.in-memory.ts';
import { createInMemoryContractCategorizationReadStore } from '#src/modules/contracts/public-api/index.ts';
import { saveDocument } from '#src/modules/financial/application/use-cases/save-document.ts';
import { saveDraft } from '#src/modules/financial/application/use-cases/save-draft.ts';
import { submitDraft } from '#src/modules/financial/application/use-cases/submit-draft.ts';
import type { DocumentIdentityReader } from '#src/modules/financial/application/ports/document-identity-reader.ts';
import type { DocumentRepository } from '#src/modules/financial/domain/document/repository.ts';
import type { Document } from '#src/modules/financial/domain/document/types.ts';
import type { DocumentIdentity } from '#src/modules/financial/domain/document/document-identity.ts';
import { noDuplicateDocuments } from '#tests/support/no-duplicate-documents.ts';
import * as DocumentId from '#src/modules/financial/domain/shared/document-id.ts';

const AUDITAR = '0b6f3c1e-8d2a-4c5b-9e7f-1a2b3c4d5e6f';
const ALESSANDRA = '7c9d2e4f-1a3b-4d5c-8e6f-2b3c4d5e6f7a';
const ACCESS_KEY = '35261200000000000100550010000012451000012459';
const CLOCK = ClockFixed(new Date('2026-12-02T12:00:00Z'));

const danfeCommand = () => ({
  type: 'DANFE' as const,
  documentNumber: '1245',
  series: '1',
  supplierRef: AUDITAR,
  accessKey: ACCESS_KEY,
  paymentMethod: 'TED' as const,
  grossValueCents: 842000,
  dueDate: new Date('2026-12-30'),
});

const nfseCommand = () => ({
  type: 'NFS-e' as const,
  documentNumber: '14',
  series: '70000',
  supplierRef: ALESSANDRA,
  paymentMethod: 'PIX' as const,
  grossValueCents: 150000,
  dueDate: new Date('2026-12-30'),
});

const setup = () => {
  const outbox = createInMemoryOutbox();
  const inner = createInMemoryDocumentRepository(undefined, undefined, outbox.port);
  const stored = new Map<string, Document>();
  const asked: DocumentIdentity[] = [];

  const repo: DocumentRepository = {
    ...inner,
    save: async (aggregate, timelineEntries, expectedVersion, events) => {
      const saved = await inner.save(aggregate, timelineEntries, expectedVersion, events);
      if (saved.ok) stored.set(aggregate.document.id, aggregate.document);
      return saved;
    },
  };

  const reader: DocumentIdentityReader = {
    findByIdentities: (identities) => {
      asked.push(...identities);
      return Promise.resolve(ok([...stored.values()]));
    },
  };

  const failingReader: DocumentIdentityReader = {
    findByIdentities: () => Promise.resolve(err('document-identity-read-failure')),
  };

  const base = {
    repo,
    clock: CLOCK,
    contractCategorizationReader: createInMemoryContractCategorizationReadStore(),
    cedenteAccountStore: createInMemoryCedenteAccountStore(),
  };

  return { outbox, stored, asked, repo, reader, failingReader, base };
};

const savedEvents = (outbox: ReturnType<typeof createInMemoryOutbox>) =>
  outbox.all().filter((e) => e.type === 'DocumentSaved').length;

describe('saveDocument — documento duplicado', () => {
  it('DANFE com chave já lançada não é salva e não publica evento', async () => {
    const t = setup();
    const save = saveDocument({ ...t.base, documentIdentityReader: t.reader });
    const first = await save(danfeCommand());
    assert.equal(first.ok, true);
    const eventsBefore = savedEvents(t.outbox);

    const second = await save(danfeCommand());

    assert.deepEqual(second, { ok: false, error: 'document-duplicate-access-key' });
    assert.equal(t.stored.size, 1);
    assert.equal(savedEvents(t.outbox), eventsBefore);
  });

  it('NFS-e com mesmo fornecedor, tipo, número e série não é salva', async () => {
    const t = setup();
    const save = saveDocument({ ...t.base, documentIdentityReader: t.reader });
    await save(nfseCommand());

    const second = await save({ ...nfseCommand(), paymentMethod: 'TED' });

    assert.deepEqual(second, { ok: false, error: 'document-duplicate-number' });
    assert.equal(t.stored.size, 1);
  });

  it('NFS-e com série diferente é salva normalmente', async () => {
    const t = setup();
    const save = saveDocument({ ...t.base, documentIdentityReader: t.reader });
    await save(nfseCommand());

    const second = await save({ ...nfseCommand(), series: '70001' });

    assert.equal(second.ok, true);
    assert.equal(t.stored.size, 2);
  });

  it('pergunta ao leitor pelas identidades do documento candidato', async () => {
    const t = setup();
    await saveDocument({ ...t.base, documentIdentityReader: t.reader })(danfeCommand());

    assert.deepEqual(t.asked, [
      { kind: 'access-key', accessKey: ACCESS_KEY },
      {
        kind: 'supplier-number',
        supplier: AUDITAR,
        type: 'DANFE',
        documentNumber: '1245',
        series: '1',
      },
    ]);
  });

  it('a checagem prévia cega (corrida) ainda esbarra na reserva do repositório', async () => {
    const t = setup();
    const blind = saveDocument({ ...t.base, documentIdentityReader: noDuplicateDocuments });
    assert.equal((await blind(danfeCommand())).ok, true);

    const second = await blind(danfeCommand());

    assert.deepEqual(second, { ok: false, error: 'document-duplicate-access-key' });
    assert.equal(t.stored.size, 1);
  });

  it('falha do leitor impede o lançamento, sem gravar nada', async () => {
    const t = setup();

    const result = await saveDocument({ ...t.base, documentIdentityReader: t.failingReader })(
      danfeCommand(),
    );

    assert.deepEqual(result, { ok: false, error: 'document-identity-read-failure' });
    assert.equal(t.stored.size, 0);
  });
});

describe('saveDraft — documento duplicado', () => {
  it('rascunho com a chave de um documento já lançado não é salvo', async () => {
    const t = setup();
    await saveDocument({ ...t.base, documentIdentityReader: t.reader })(danfeCommand());

    const draft = await saveDraft({
      repo: t.repo,
      clock: CLOCK,
      documentIdentityReader: t.reader,
    })(danfeCommand());

    assert.deepEqual(draft, { ok: false, error: 'document-duplicate-access-key' });
    assert.equal(t.stored.size, 1);
  });

  it('atualizar o próprio rascunho não acusa duplicidade com ele mesmo', async () => {
    const t = setup();
    const save = saveDraft({ repo: t.repo, clock: CLOCK, documentIdentityReader: t.reader });
    const first = await save(danfeCommand());
    assert.ok(first.ok);

    const again = await save({
      ...danfeCommand(),
      id: first.value.documentId,
      description: 'revisado',
    });

    assert.equal(again.ok, true);
    assert.equal(t.stored.size, 1);
  });

  it('rascunho sem fornecedor ainda não tem identidade e é salvo', async () => {
    const t = setup();
    await saveDocument({ ...t.base, documentIdentityReader: t.reader })(nfseCommand());

    const draft = await saveDraft({
      repo: t.repo,
      clock: CLOCK,
      documentIdentityReader: t.reader,
    })({ ...nfseCommand(), supplierRef: null });

    assert.equal(draft.ok, true);
  });
});

describe('submitDraft — documento duplicado', () => {
  it('rascunho que virou duplicata de outro lançamento não é promovido', async () => {
    const t = setup();
    const draft = await saveDraft({
      repo: t.repo,
      clock: CLOCK,
      documentIdentityReader: noDuplicateDocuments,
    })(danfeCommand());
    assert.ok(draft.ok);
    const stored = t.stored.get(draft.value.documentId);
    assert.ok(stored !== undefined);
    const otherLaunch: DocumentIdentityReader = {
      findByIdentities: () =>
        Promise.resolve(ok([{ ...stored, id: DocumentId.generate(), status: 'Open' as const }])),
    };

    const submitted = await submitDraft({
      repo: t.repo,
      clock: CLOCK,
      documentIdentityReader: otherLaunch,
    })({ documentId: draft.value.documentId });

    assert.deepEqual(submitted, { ok: false, error: 'document-duplicate-access-key' });
    assert.equal(t.stored.get(draft.value.documentId)?.status, 'Draft');
  });

  it('rascunho sem duplicata é promovido normalmente', async () => {
    const t = setup();
    const draft = await saveDraft({
      repo: t.repo,
      clock: CLOCK,
      documentIdentityReader: t.reader,
    })(danfeCommand());
    assert.ok(draft.ok);

    const submitted = await submitDraft({
      repo: t.repo,
      clock: CLOCK,
      documentIdentityReader: t.reader,
    })({ documentId: draft.value.documentId });

    assert.equal(submitted.ok, true);
    assert.equal(t.stored.get(draft.value.documentId)?.status, 'Open');
  });
});
