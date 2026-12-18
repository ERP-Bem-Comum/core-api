import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { ClockFixed } from '#src/shared/adapters/clock-fixed.ts';
import { createInMemoryCedenteAccountStore } from '#src/modules/financial/adapters/persistence/repos/cedente-account-store.in-memory.ts';
import { createInMemoryDocumentRepository } from '#src/modules/financial/adapters/persistence/repos/document-repository.in-memory.ts';
import type { DocumentRepository } from '#src/modules/financial/domain/document/repository.ts';
import { cancelDocument } from '#src/modules/financial/application/use-cases/cancel-document.ts';
import { saveDraft } from '#src/modules/financial/application/use-cases/save-draft.ts';
import { submitDraft } from '#src/modules/financial/application/use-cases/submit-draft.ts';
import { updateDraft } from '#src/modules/financial/application/use-cases/update-draft.ts';
import { noDuplicateDocuments } from '#tests/support/no-duplicate-documents.ts';

const ACTOR = '99999999-9999-4999-8999-999999999999';

const FIELDS = {
  type: 'NFS-e',
  documentNumber: '1245',
  supplierRef: '11111111-1111-4111-8111-111111111111',
  paymentMethod: 'PIX',
  grossValueCents: 100000,
  dueDate: new Date('2026-12-30'),
} as const;

const depsOn = (repo: DocumentRepository) => ({
  repo,
  clock: ClockFixed(new Date('2026-12-02T12:00:00Z')),
  documentIdentityReader: noDuplicateDocuments,
  cedenteAccountStore: createInMemoryCedenteAccountStore(),
});

type Attempt = (repo: DocumentRepository, documentId: string) => Promise<string>;

const attempts: Readonly<Record<'salvar' | 'concluir' | 'excluir', Attempt>> = {
  salvar: async (repo, documentId) => {
    const r = await updateDraft(depsOn(repo))({
      documentId,
      expectedVersion: 0,
      actor: ACTOR,
      fields: { ...FIELDS, description: 'meu texto' },
    });
    return r.ok ? 'ok' : r.error;
  },
  concluir: async (repo, documentId) => {
    const r = await submitDraft(depsOn(repo))({ documentId, expectedVersion: 0 });
    return r.ok ? 'ok' : r.error.error;
  },
  excluir: async (repo, documentId) => {
    const r = await cancelDocument(depsOn(repo))({ documentId, expectedVersion: 0 });
    return r.ok ? 'ok' : r.error;
  },
};

const colleague = [
  { action: 'salvar', motive: 'document-version-conflict' },
  { action: 'concluir', motive: 'document-already-submitted' },
  { action: 'excluir', motive: 'document-not-found' },
] as const;

/** Repositório em que o colega age logo depois da primeira leitura. */
const racedBy = (inner: DocumentRepository, act: () => Promise<void>): DocumentRepository => {
  let raced = false;
  return {
    ...inner,
    findById: async (id) => {
      const read = await inner.findById(id);
      if (!raced) {
        raced = true;
        await act();
      }
      return read;
    },
  };
};

describe('colega age entre a minha leitura e a minha gravação', () => {
  for (const mine of ['salvar', 'concluir', 'excluir'] as const) {
    for (const { action, motive } of colleague) {
      it(`${mine} depois de o colega ${action} → ${motive}, e o que ele fez fica`, async () => {
        const inner = createInMemoryDocumentRepository();
        const draft = await saveDraft(depsOn(inner))(FIELDS);
        assert.ok(draft.ok);
        const id = draft.value.documentId;
        const raced = racedBy(inner, async () => {
          assert.equal(await attempts[action](inner, id), 'ok');
        });

        const outcome = await attempts[mine](raced, id);

        assert.equal(outcome, motive);
        const stored = await inner.findById(id);
        assert.equal(
          stored.ok ? stored.value.document.status : stored.error,
          { salvar: 'Draft', concluir: 'Open', excluir: 'document-not-found' }[action],
        );
        if (stored.ok) assert.equal(stored.value.version, 1);
      });
    }
  }
});
