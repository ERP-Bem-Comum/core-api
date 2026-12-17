import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomInt, randomUUID } from 'node:crypto';
import type { preHandlerAsyncHookHandler } from 'fastify';

import { buildApp } from '#src/shared/http/app.ts';
import { readHttpConfig } from '#src/shared/http/config.ts';
import { ClockFixed } from '#src/shared/adapters/clock-fixed.ts';
import { ok, err } from '#src/shared/primitives/result.ts';
import { createInMemoryContractCategorizationReadStore } from '#src/modules/contracts/public-api/index.ts';
import {
  financialHttpPlugin,
  buildFinancialHttpDeps,
} from '#src/modules/financial/public-api/http.ts';
import {
  updateDraftBodySchema,
  type DocumentResponseDto,
} from '#src/modules/financial/adapters/http/schemas.ts';
import { createInMemoryCedenteAccountStore } from '#src/modules/financial/adapters/persistence/repos/cedente-account-store.in-memory.ts';
import * as CedenteAccount from '#src/modules/financial/domain/cedente/cedente-account.ts';
import * as CedenteAccountId from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import type { CedenteAccountStatus } from '#src/modules/financial/domain/cedente/types.ts';
import type { DocumentRepository } from '#src/modules/financial/domain/document/repository.ts';
import type { DocumentReaderResult } from '#src/modules/financial/domain/document-reader/types.ts';
import {
  generate as newDocumentId,
  type DocumentId,
} from '#src/modules/financial/domain/shared/document-id.ts';
import { createMockDocumentReader } from '#src/modules/financial/adapters/document-reader/mock.ts';
import { createInMemorySourceFileStorage } from '#src/modules/financial/adapters/storage/source-file-storage.in-memory.ts';
import type { CedenteAccountStore } from '#src/modules/financial/application/ports/cedente-account-store.ts';
import type { DocumentIdentityReader } from '#src/modules/financial/application/ports/document-identity-reader.ts';
import { cancelDocument } from '#src/modules/financial/application/use-cases/cancel-document.ts';
import { findDuplicateDocument } from '#src/modules/financial/application/use-cases/find-duplicate-document.ts';
import { ingestDocument } from '#src/modules/financial/application/use-cases/ingest-document.ts';
import { saveDocument } from '#src/modules/financial/application/use-cases/save-document.ts';
import { saveDraft } from '#src/modules/financial/application/use-cases/save-draft.ts';
import { submitDraft } from '#src/modules/financial/application/use-cases/submit-draft.ts';
import { updateDraft } from '#src/modules/financial/application/use-cases/update-draft.ts';

/** O armazenamento de documentos sobre o qual a suíte roda. */
export type DraftLifecycleBackend = Readonly<{
  repo: DocumentRepository;
  documentIdentityReader: DocumentIdentityReader;
  /** Executa `run` com a gravação de documento falhando no meio. */
  withFailingWrites: <T>(run: () => Promise<T>) => Promise<T>;
  close: () => Promise<void>;
}>;

const CLERK = 'fiscal-document:write,fiscal-document:read,fiscal-document:cancel';
const CLERK_ID = '99999999-9999-4999-8999-999999999999';
const ACTIVE_ACCOUNT = '22222222-2222-4222-8222-222222222222';
const CLOSED_ACCOUNT = '33333333-3333-4333-8333-333333333333';
const CLOCK = ClockFixed(new Date('2026-12-02T12:00:00Z'));
const XML_BASE64 = Buffer.from('<nfse><n>1</n></nfse>', 'utf8').toString('base64');

const requireAuth: preHandlerAsyncHookHandler = async (req, reply) => {
  if (req.headers.authorization === undefined) {
    return reply.code(401).send({ error: { code: 'unauthorized', message: 'sem token' } });
  }
  (req as unknown as { userId: string }).userId = CLERK_ID;
  return undefined;
};

const authorize =
  (permission: string): preHandlerAsyncHookHandler =>
  async (req, reply) =>
    (req.headers.authorization ?? '').replace('Bearer ', '').split(',').includes(permission)
      ? undefined
      : reply.code(403).send({ error: { code: 'forbidden', message: 'sem permissão' } });

type Fields = Readonly<Record<string, unknown>>;

type ErrorBody = Readonly<{
  code: string;
  message: string;
  conflictReason?: string;
  duplicateReason?: string;
  existingDocumentId?: string;
  rejectionReason?: string;
  missingFields?: readonly string[];
}>;

type Answer = Readonly<{ status: number; raw: string; document: DocumentResponseDto }>;

type Opened = Readonly<{ id: string; version: number }>;

type IncomingFile = Readonly<{
  content: DocumentReaderResult;
  supplierRef: string | null;
  lookupIsDown: boolean;
}>;

type IngestAnswer = Readonly<{
  documentId: string;
  duplicate: Readonly<{ reason: string; existingDocumentId: string; message: string }> | null;
}>;

const EDITABLE_FIELDS: readonly string[] = Object.keys(updateDraftBodySchema.shape).filter(
  (field) => field !== 'version',
);

const freshNumber = (): string => String(randomInt(1_000_000, 999_999_999));

const freshAccessKey = (): string =>
  Array.from({ length: 44 }, () => String(randomInt(10))).join('');

const completeFields = (over: Fields = {}): Fields => ({
  type: 'NFS-e',
  documentNumber: freshNumber(),
  series: '1',
  supplierRef: randomUUID(),
  paymentMethod: 'PIX',
  grossValueCents: '10000',
  dueDate: '2026-12-30',
  ...over,
});

const everyField = (): Fields => ({
  type: 'NFS-e',
  documentNumber: freshNumber(),
  series: 'A1',
  supplierRef: randomUUID(),
  payeeKind: 'financier',
  approverRef: randomUUID(),
  contractRef: randomUUID(),
  budgetPlanRef: randomUUID(),
  categoryRef: randomUUID(),
  subcategoryRef: randomUUID(),
  costCenterRef: randomUUID(),
  programRef: randomUUID(),
  paymentMethod: 'PIX',
  grossValueCents: '100000',
  sourceDiscountsCents: '1000',
  discountsCents: '2000',
  penaltyCents: '300',
  interestCents: '400',
  retentions: [
    { type: 'IRRF', baseCents: '100000', rateBps: 150, valueCents: '1500' },
    { type: 'ISS', baseCents: '100000', rateBps: 500, valueCents: '5000' },
  ],
  registeredTaxes: [
    { type: 'CBS', baseCents: '100000', rateBps: 90, valueCents: '900' },
    { type: 'IBS_Estadual', baseCents: '100000', rateBps: 10, valueCents: '100' },
  ],
  dueDate: '2026-12-30',
  issueDate: '2026-12-01',
  description: 'Consultoria de novembro',
  accessKey: freshAccessKey(),
  competencia: '2026-11',
  contaDebitoRef: ACTIVE_ACCOUNT,
  paymentDetail: 'financeiro@example.org',
});

const without = (fields: Fields, ...names: readonly string[]): Fields =>
  Object.fromEntries(Object.entries(fields).filter(([name]) => !names.includes(name)));

const byType = (a: Readonly<{ type: string }>, b: Readonly<{ type: string }>): number =>
  a.type.localeCompare(b.type);

const editableOf = (source: Fields): Fields =>
  Object.fromEntries(
    EDITABLE_FIELDS.map((field) => {
      const value = source[field];
      return [
        field,
        Array.isArray(value) ? [...(value as { type: string }[])].sort(byType) : value,
      ];
    }),
  );

const errorOf = (answer: Answer): ErrorBody =>
  (JSON.parse(answer.raw) as Readonly<{ error: ErrorBody }>).error;

type Motive =
  | 'nota já lançada'
  | 'dados incompletos'
  | 'alterado por outro'
  | 'já concluído'
  | 'excluído'
  | 'falha do sistema'
  | 'conta encerrada'
  | 'conta inexistente'
  | 'versão não informada'
  | 'nunca foi rascunho';

const MOTIVES: Readonly<Record<Motive, Readonly<{ status: number; reason: Fields }>>> = {
  'nota já lançada': { status: 409, reason: { conflictReason: 'duplicate' } },
  'alterado por outro': { status: 409, reason: { conflictReason: 'changed-by-other' } },
  'já concluído': { status: 409, reason: { conflictReason: 'already-submitted' } },
  excluído: { status: 404, reason: {} },
  'dados incompletos': { status: 422, reason: { rejectionReason: 'incomplete' } },
  'conta encerrada': { status: 422, reason: { rejectionReason: 'debit-account-closed' } },
  'conta inexistente': { status: 422, reason: { rejectionReason: 'debit-account-not-found' } },
  'falha do sistema': { status: 503, reason: {} },
  'versão não informada': { status: 400, reason: {} },
  'nunca foi rascunho': { status: 409, reason: {} },
};

const assertRefused = (answer: Answer, motive: Motive): ErrorBody => {
  const expected = MOTIVES[motive];
  assert.equal(answer.status, expected.status, answer.raw);
  const error = errorOf(answer);
  const { conflictReason, rejectionReason } = error;
  assert.deepEqual(
    {
      ...(conflictReason === undefined ? {} : { conflictReason }),
      ...(rejectionReason === undefined ? {} : { rejectionReason }),
    },
    expected.reason,
    answer.raw,
  );
  return error;
};

const assertAccepted = (answer: Answer, status: 200 | 201 | 204): DocumentResponseDto => {
  assert.equal(answer.status, status, answer.raw);
  return answer.document;
};

const seedAccount = async (
  store: CedenteAccountStore,
  rawId: string,
  accountNumber: string,
  status: CedenteAccountStatus,
): Promise<void> => {
  const id = CedenteAccountId.rehydrate(rawId);
  if (!id.ok) throw new Error(`test setup: account id ${id.error}`);
  const account = CedenteAccount.create({
    id: id.value,
    bankCode: '237',
    agency: '0001',
    accountNumber,
    accountDigit: '1',
    convenio: '000000',
    document: '12345678000190',
    status,
  });
  if (!account.ok) throw new Error(`test setup: account ${account.error}`);
  const created = await store.create(account.value);
  if (!created.ok) throw new Error(`test setup: account store ${created.error}`);
};

const buildHarness = async (backend: DraftLifecycleBackend) => {
  const base = await buildFinancialHttpDeps({ driver: 'memory' });
  const cedenteAccountStore = createInMemoryCedenteAccountStore();
  await seedAccount(cedenteAccountStore, ACTIVE_ACCOUNT, '111111', 'Active');
  await seedAccount(cedenteAccountStore, CLOSED_ACCOUNT, '222222', 'Closed');

  const documents = {
    repo: backend.repo,
    documentIdentityReader: backend.documentIdentityReader,
    cedenteAccountStore,
    contractCategorizationReader: createInMemoryContractCategorizationReadStore(),
    clock: CLOCK,
  };

  const reading: { current: IncomingFile | null } = { current: null };
  const readIncomingFile: (typeof base)['ingestDocument'] = async (cmd) => {
    const file = reading.current;
    if (file === null) throw new Error('test setup: nenhum arquivo em leitura');
    return ingestDocument({
      reader: createMockDocumentReader({ result: file.content }),
      storage: createInMemorySourceFileStorage(),
      saveDraft: saveDraft(documents),
      idGen: newDocumentId,
      resolveSupplierByCnpj: async () => Promise.resolve(ok(file.supplierRef)),
      findDuplicateDocument: file.lookupIsDown
        ? async () => Promise.resolve(err('document-identity-read-failure'))
        : findDuplicateDocument(documents),
    })(cmd);
  };

  const app = await buildApp({
    config: readHttpConfig({ RATE_LIMIT_MAX: '10000' }),
    routes: [
      financialHttpPlugin(
        {
          ...base,
          ingestDocument: readIncomingFile,
          saveDocument: saveDocument(documents),
          saveDraft: saveDraft(documents),
          updateDraft: updateDraft(documents),
          submitDraft: submitDraft(documents),
          cancelDocument: cancelDocument(documents),
          findDuplicateDocument: findDuplicateDocument(documents),
          findDocumentById: backend.repo.findById,
          listDocuments: backend.repo.findPaged,
        },
        { requireAuth, authorize },
      ),
    ],
  });

  const call = async (
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    payload?: Fields,
  ): Promise<Answer> => {
    const res = await app.inject({
      method,
      url: `/api/v2/financial${path}`,
      headers: { authorization: `Bearer ${CLERK}` },
      ...(payload === undefined ? {} : { payload }),
    });
    return {
      status: res.statusCode,
      raw: res.body,
      document: (res.body === '' ? null : JSON.parse(res.body)) as DocumentResponseDto,
    };
  };

  const list = async (query: string): Promise<number> => {
    const res = await call('GET', `/documents?${query}`);
    assert.equal(res.status, 200, res.raw);
    return (JSON.parse(res.raw) as { total: number }).total;
  };

  const sendFile = async (file: IncomingFile): Promise<IngestAnswer> => {
    reading.current = file;
    const res = await app.inject({
      method: 'POST',
      url: '/api/v2/financial/documents/ingest?fileName=nota.xml&mimeType=text%2Fxml',
      headers: {
        authorization: `Bearer ${CLERK}`,
        'content-type': 'application/octet-stream',
      },
      payload: Buffer.from(XML_BASE64, 'base64'),
    });
    assert.equal(res.statusCode, 201, res.body);
    return res.json() as IngestAnswer;
  };

  return {
    call,
    sendFile,
    launch: async (fields: Fields) => call('POST', '/documents', { ...fields, asDraft: false }),
    draft: async (fields: Fields) => call('POST', '/documents', { ...fields, asDraft: true }),
    draftWithReceipt: async (fields: Fields) =>
      call('POST', '/documents/with-source-file', {
        ...fields,
        asDraft: true,
        sourceFile: { fileName: 'nota.xml', mimeType: 'text/xml', base64: XML_BASE64 },
      }),
    save: async (at: Opened, fields: Fields) =>
      call('PUT', `/documents/${at.id}/draft`, { ...fields, version: at.version }),
    submit: async (at: Opened, fields: Fields = {}) =>
      call('POST', `/documents/${at.id}/submit`, { ...fields, version: at.version }),
    remove: async (at: Opened) => call('DELETE', `/documents/${at.id}`, { version: at.version }),
    reopen: async (id: string) => call('GET', `/documents/${id}`),
    countDrafts: async (supplierRef: unknown) =>
      list(`status=Draft&supplierRef=${String(supplierRef)}`),
    countDocuments: async (supplierRef: unknown) => list(`supplierRef=${String(supplierRef)}`),
    close: async () => {
      await app.close();
      await base.shutdown();
    },
  };
};

type Harness = Awaited<ReturnType<typeof buildHarness>>;

/**
 * Suíte de aceitação do ciclo de vida do rascunho, pela porta HTTP.
 * @param makeBackend - abre o armazenamento de documentos a exercitar
 */
export const draftLifecycleSuite = (makeBackend: () => Promise<DraftLifecycleBackend>): void => {
  const suite = {} as { backend: DraftLifecycleBackend; api: Harness };

  before(async () => {
    suite.backend = await makeBackend();
    suite.api = await buildHarness(suite.backend);
  });

  after(async () => {
    await suite.api?.close();
    await suite.backend?.close();
  });

  const newDraft = async (fields: Fields): Promise<DocumentResponseDto> =>
    assertAccepted(await suite.api.draft(fields), 201);

  const newLaunch = async (fields: Fields): Promise<DocumentResponseDto> =>
    assertAccepted(await suite.api.launch(fields), 201);

  const colleagueChanges = async (mine: Opened, fields: Fields): Promise<void> => {
    assertAccepted(await suite.api.save(mine, { ...fields, description: 'texto do colega' }), 200);
  };
  const colleagueSubmits = async (mine: Opened): Promise<void> => {
    assertAccepted(await suite.api.submit(mine), 200);
  };
  const colleagueRemoves = async (mine: Opened): Promise<void> => {
    assertAccepted(await suite.api.remove(mine), 204);
  };

  describe('Regra: Reabrir devolve tudo o que foi salvo', () => {
    it('nenhum campo se perde ao reabrir', async () => {
      const fields = everyField();
      assert.deepEqual(Object.keys(fields).sort(), [...EDITABLE_FIELDS].sort());
      const { id } = await newDraft(fields);

      const reopened = assertAccepted(await suite.api.reopen(id), 200);

      assert.equal(reopened.status, 'Draft');
      assert.deepEqual(editableOf(reopened), editableOf(fields));
    });

    it('salvar sem mudar nada não perde nada', async () => {
      const fields = everyField();
      const { id } = assertAccepted(await suite.api.draftWithReceipt(fields), 201);
      const received = assertAccepted(await suite.api.reopen(id), 200);

      assertAccepted(await suite.api.save(received, received), 200);

      const reopened = assertAccepted(await suite.api.reopen(id), 200);
      assert.deepEqual(editableOf(reopened), editableOf(fields));
      assert.notEqual(reopened.attachment, null);
      assert.deepEqual(reopened.attachment, received.attachment);
    });
  });

  describe('Regra: Salvar de novo atualiza o mesmo rascunho', () => {
    it('continuar um rascunho', async () => {
      const fields = completeFields();
      const mine = await newDraft(without(fields, 'dueDate'));
      assert.equal(mine.dueDate, null);

      const saved = assertAccepted(
        await suite.api.save(mine, { ...fields, dueDate: '2026-12-31' }),
        200,
      );

      assert.equal(saved.id, mine.id);
      assert.equal(saved.status, 'Draft');
      const reopened = assertAccepted(await suite.api.reopen(mine.id), 200);
      assert.equal(reopened.dueDate, '2026-12-31');
      assert.equal(await suite.api.countDrafts(fields['supplierRef']), 1);
    });

    it('salvar duas vezes seguidas usa a versão devolvida pela primeira', async () => {
      const fields = completeFields();
      const mine = await newDraft(fields);

      const first = assertAccepted(
        await suite.api.save(mine, { ...fields, description: 'um' }),
        200,
      );
      const second = assertAccepted(
        await suite.api.save(first, { ...fields, description: 'dois' }),
        200,
      );

      assert.equal(second.description, 'dois');
    });

    for (const [how, erased] of [
      ['campo ausente', {}],
      ['campo nulo', { description: null }],
    ] as const) {
      it(`apagar um campo — ${how}`, async () => {
        const fields = completeFields({ description: 'apagar isto' });
        const mine = await newDraft(fields);

        assertAccepted(
          await suite.api.save(mine, { ...without(fields, 'description'), ...erased }),
          200,
        );

        const reopened = assertAccepted(await suite.api.reopen(mine.id), 200);
        assert.equal(reopened.description, null);
        assert.equal(reopened.documentNumber, fields['documentNumber']);
      });
    }

    it('nota já lançada não impede salvar', async () => {
      const fields = completeFields();
      await newLaunch(fields);

      const mine = await newDraft(fields);
      const saved = assertAccepted(
        await suite.api.save(mine, { ...fields, description: 'segue' }),
        200,
      );

      assert.equal(saved.status, 'Draft');
      assert.equal(saved.description, 'segue');
    });

    it('a conta-débito só é conferida ao concluir', async () => {
      const fields = completeFields({ contaDebitoRef: CLOSED_ACCOUNT });

      const mine = await newDraft(fields);
      const saved = assertAccepted(await suite.api.save(mine, fields), 200);

      assert.equal(saved.contaDebitoRef, CLOSED_ACCOUNT);
    });
  });

  describe('Regra: Ler o arquivo de uma nota já lançada avisa, sem impedir', () => {
    const noteWithoutSeries = (): Fields => without(completeFields(), 'series');

    const fileOf = (fields: Fields, over: Partial<IncomingFile> = {}): IncomingFile => ({
      content: {
        resolvedVia: 'xml',
        type: 'NFS-e',
        documentNumber: String(fields['documentNumber']),
        supplier: { legalName: 'Fornecedor do arquivo', taxId: '12345678000190' },
      },
      supplierRef: String(fields['supplierRef']),
      lookupIsDown: false,
      ...over,
    });

    const draftFrom = async (answer: IngestAnswer, fields: Fields): Promise<void> => {
      const created = assertAccepted(await suite.api.reopen(answer.documentId), 200);
      assert.equal(created.status, 'Draft');
      assert.equal(created.documentNumber, fields['documentNumber']);
    };

    it('a nota do arquivo já foi lançada', async () => {
      const fields = noteWithoutSeries();
      const existing = await newLaunch(fields);

      const answer = await suite.api.sendFile(fileOf(fields));

      await draftFrom(answer, fields);
      assert.deepEqual(answer.duplicate, {
        reason: 'number',
        existingDocumentId: existing.id,
        message: 'Já existe um documento lançado com este fornecedor, tipo, número e série.',
      });
    });

    it('só existe um rascunho da nota do arquivo', async () => {
      const fields = noteWithoutSeries();
      await newDraft(fields);

      const answer = await suite.api.sendFile(fileOf(fields));

      await draftFrom(answer, fields);
      assert.equal(answer.duplicate, null);
    });

    for (const [situation, over] of [
      ['o fornecedor do arquivo não está cadastrado', { supplierRef: null }],
      ['a consulta aos documentos lançados está fora do ar', { lookupIsDown: true }],
    ] as const) {
      it(`sem como conferir, o rascunho é criado sem aviso — ${situation}`, async () => {
        const fields = noteWithoutSeries();
        await newLaunch(fields);

        const answer = await suite.api.sendFile(fileOf(fields, over));

        await draftFrom(answer, fields);
        assert.equal(answer.duplicate, null);
      });
    }
  });

  describe('Regra: Concluir transforma o rascunho em documento Aberto', () => {
    it('concluir com correções', async () => {
      const fields = completeFields();
      const mine = await newDraft(fields);

      const open = assertAccepted(
        await suite.api.submit(mine, { ...fields, grossValueCents: '15000' }),
        200,
      );

      assert.equal(open.id, mine.id);
      assert.equal(open.status, 'Open');
      assert.equal(open.grossValueCents, '15000');
      assert.deepEqual(
        open.payables.map((p) => [p.kind, p.valueCents]),
        [['Parent', '15000']],
      );
      assert.equal(await suite.api.countDrafts(fields['supplierRef']), 0);
      assert.equal(await suite.api.countDocuments(fields['supplierRef']), 1);
    });

    it('nenhum campo se perde ao concluir', async () => {
      const fields = everyField();
      const mine = assertAccepted(await suite.api.draftWithReceipt(fields), 201);

      assertAccepted(await suite.api.submit(mine), 200);

      const open = assertAccepted(await suite.api.reopen(mine.id), 200);
      assert.equal(open.status, 'Open');
      assert.deepEqual(editableOf(open), editableOf(fields));
      assert.notEqual(open.attachment, null);
      assert.deepEqual(open.attachment, mine.attachment);
    });

    it('concluir com correções mantém o comprovante', async () => {
      const fields = completeFields();
      const mine = assertAccepted(await suite.api.draftWithReceipt(fields), 201);

      const open = assertAccepted(await suite.api.submit(mine, fields), 200);

      assert.notEqual(open.attachment, null);
      assert.deepEqual(open.attachment, mine.attachment);
    });

    it('concluir sem conta-débito', async () => {
      const mine = await newDraft(completeFields());

      const open = assertAccepted(await suite.api.submit(mine), 200);

      assert.equal(open.status, 'Open');
      assert.equal(open.contaDebitoRef, null);
    });
  });

  describe('Regra: Só o documento concluído ocupa a nota', () => {
    it('rascunho de um colega não me impede', async () => {
      const fields = completeFields();
      await newDraft(fields);

      const launched = await newLaunch(fields);

      assert.equal(launched.status, 'Open');
    });

    it('dois rascunhos da mesma nota', async () => {
      const fields = completeFields();
      const mine = await newDraft(fields);
      const theirs = await newDraft(fields);
      assertAccepted(await suite.api.submit(theirs), 200);

      const error = assertRefused(await suite.api.submit(mine), 'nota já lançada');

      assert.equal(error.duplicateReason, 'number');
      assert.equal(error.existingDocumentId, theirs.id);
    });

    for (const [launched, mine] of [
      [
        { number: '123', series: '1' },
        { number: '00123', series: '1' },
      ],
      [
        { number: '123', series: '1' },
        { number: '123', series: '001' },
      ],
    ] as const) {
      it(`zeros à esquerda não diferenciam — ${mine.number}/${mine.series}`, async () => {
        const fields = completeFields();
        const existing = await newLaunch({
          ...fields,
          documentNumber: launched.number,
          series: launched.series,
        });
        const draft = await newDraft({
          ...fields,
          documentNumber: mine.number,
          series: mine.series,
        });

        const error = assertRefused(await suite.api.submit(draft), 'nota já lançada');

        assert.equal(error.duplicateReason, 'number');
        assert.equal(error.existingDocumentId, existing.id);
      });
    }
  });

  describe('Regra: Na recusa, nada é gravado', () => {
    type Situation = Readonly<{
      name: string;
      motive: Motive;
      prepare: () => Promise<Readonly<{ mine: Opened; fields: Fields }>>;
      systemFails?: true;
    }>;

    const draftOf = async (
      fields: Fields,
      then: (mine: Opened) => Promise<unknown> = async () => Promise.resolve(),
    ) => {
      const mine = await newDraft(fields);
      await then(mine);
      return { mine, fields };
    };

    const situations: readonly Situation[] = [
      {
        name: 'a nota dele já foi lançada',
        motive: 'nota já lançada',
        prepare: async () => {
          const fields = completeFields();
          await newLaunch(fields);
          return draftOf(fields);
        },
      },
      {
        name: 'falta o vencimento',
        motive: 'dados incompletos',
        prepare: async () => draftOf(without(completeFields(), 'dueDate')),
      },
      {
        name: 'um colega o alterou depois que eu abri',
        motive: 'alterado por outro',
        prepare: async () => {
          const fields = completeFields();
          return draftOf(fields, async (mine) => colleagueChanges(mine, fields));
        },
      },
      {
        name: 'um colega já o concluiu',
        motive: 'já concluído',
        prepare: async () => draftOf(completeFields(), colleagueSubmits),
      },
      {
        name: 'um colega o excluiu',
        motive: 'excluído',
        prepare: async () => draftOf(completeFields(), colleagueRemoves),
      },
      {
        name: 'o banco falha no meio da gravação',
        motive: 'falha do sistema',
        prepare: async () => draftOf(completeFields()),
        systemFails: true,
      },
      {
        name: 'a conta-débito dele foi encerrada',
        motive: 'conta encerrada',
        prepare: async () => draftOf(completeFields({ contaDebitoRef: CLOSED_ACCOUNT })),
      },
      {
        name: 'a conta-débito dele não existe',
        motive: 'conta inexistente',
        prepare: async () => draftOf(completeFields({ contaDebitoRef: randomUUID() })),
      },
    ];

    for (const situation of situations) {
      it(`concluir é recusado — ${situation.name}`, async () => {
        const { mine, fields } = await situation.prepare();
        const stored = await suite.api.reopen(mine.id);
        const submit = async () => suite.api.submit(mine, { ...fields, grossValueCents: '15000' });

        const answer =
          situation.systemFails === true
            ? await suite.backend.withFailingWrites(submit)
            : await submit();

        assertRefused(answer, situation.motive);
        const afterwards = await suite.api.reopen(mine.id);
        assert.equal(afterwards.status, stored.status);
        if (stored.status === 200) {
          assert.equal(afterwards.document.grossValueCents, '10000');
          assert.deepEqual(afterwards.document, stored.document);
        }
        if (stored.document.status === 'Draft') {
          assert.deepEqual(afterwards.document.payables, []);
        }
      });
    }

    it('dados incompletos dizem quais campos faltam', async () => {
      const mine = await newDraft(
        without(completeFields({ type: 'DANFE' }), 'dueDate', 'supplierRef'),
      );

      const error = assertRefused(await suite.api.submit(mine), 'dados incompletos');

      assert.deepEqual([...(error.missingFields ?? [])].sort(), [
        'accessKey',
        'dueDate',
        'supplierRef',
      ]);
    });

    it('alterado por outro vem antes de dados incompletos', async () => {
      const fields = completeFields();
      const mine = await newDraft(fields);
      await colleagueChanges(mine, fields);

      assertRefused(await suite.api.submit(mine, without(fields, 'dueDate')), 'alterado por outro');
    });

    const colleagueActions = [
      { name: 'o alterou', motive: 'alterado por outro', act: colleagueChanges },
      { name: 'o concluiu', motive: 'já concluído', act: colleagueSubmits },
      { name: 'o excluiu', motive: 'excluído', act: colleagueRemoves },
    ] as const;

    const attempts = [
      {
        name: 'salvar',
        attempt: async (mine: Opened, fields: Fields) =>
          suite.api.save(mine, { ...fields, description: 'meu texto' }),
      },
      { name: 'excluir', attempt: async (mine: Opened) => suite.api.remove(mine) },
    ] as const;

    for (const { name: what, attempt } of attempts) {
      for (const action of colleagueActions) {
        it(`${what} é recusado — um colega ${action.name}`, async () => {
          const fields = completeFields();
          const mine = await newDraft(fields);
          await action.act(mine, fields);
          const theirs = await suite.api.reopen(mine.id);

          assertRefused(await attempt(mine, fields), action.motive);

          const afterwards = await suite.api.reopen(mine.id);
          assert.equal(afterwards.status, theirs.status);
          if (theirs.status === 200) assert.deepEqual(afterwards.document, theirs.document);
        });
      }
    }

    it('excluir distingue quem abriu o rascunho de quem abriu o documento já concluído', async () => {
      const mine = await newDraft(completeFields());
      const open = assertAccepted(await suite.api.submit(mine), 200);
      const { repo } = suite.backend;
      const stored = await repo.findById(open.id as DocumentId);
      assert.ok(stored.ok);
      assert.deepEqual(await repo.save(stored.value, [], stored.value.version), {
        ok: true,
        value: undefined,
      });

      assertRefused(await suite.api.remove(mine), 'já concluído');
      assertRefused(await suite.api.remove(open), 'alterado por outro');

      const current = assertAccepted(await suite.api.reopen(open.id), 200);
      assertAccepted(await suite.api.remove(current), 204);
    });

    it('dois cliques em Concluir', async () => {
      const fields = everyField();
      const mine = await newDraft(fields);

      const answers = await Promise.all([suite.api.submit(mine), suite.api.submit(mine)]);

      assert.deepEqual(
        answers.map((a) => a.status).sort((a, b) => a - b),
        [200, 409],
        answers.map((a) => a.raw).join('\n'),
      );
      for (const refused of answers.filter((a) => a.status === 409)) {
        assertRefused(refused, 'já concluído');
      }
      const open = assertAccepted(await suite.api.reopen(mine.id), 200);
      assert.deepEqual(open.payables.map((p) => p.kind).sort(), ['Child', 'Child', 'Parent']);
    });

    const withoutVersion = [
      { name: 'salvar', method: 'PUT', path: '/draft', payload: { description: 'meu texto' } },
      {
        name: 'concluir',
        method: 'POST',
        path: '/submit',
        payload: { description: 'meu texto' },
      },
      { name: 'concluir, sem corpo', method: 'POST', path: '/submit', payload: undefined },
      { name: 'excluir', method: 'DELETE', path: '', payload: {} },
    ] as const;

    for (const { name, method, path, payload } of withoutVersion) {
      it(`mexer no rascunho sem dizer a versão que abri — ${name}`, async () => {
        const mine = await newDraft(completeFields());

        const answer = await suite.api.call(method, `/documents/${mine.id}${path}`, payload);

        assertRefused(answer, 'versão não informada');
        assert.deepEqual(assertAccepted(await suite.api.reopen(mine.id), 200), mine);
      });
    }

    for (const { name, attempt } of [
      {
        name: 'salvar',
        attempt: async (at: Opened, fields: Fields) => suite.api.save(at, fields),
      },
      {
        name: 'concluir',
        attempt: async (at: Opened, fields: Fields) => suite.api.submit(at, fields),
      },
    ] as const) {
      it(`tratar como rascunho um documento que nunca foi rascunho — ${name}`, async () => {
        const fields = completeFields();
        const launched = await newLaunch(fields);

        const error = assertRefused(
          await attempt(launched, { ...fields, description: 'meu texto' }),
          'nunca foi rascunho',
        );

        assert.doesNotMatch(error.message, /rascunho/);
        assert.deepEqual(assertAccepted(await suite.api.reopen(launched.id), 200), launched);
      });
    }
  });
};
