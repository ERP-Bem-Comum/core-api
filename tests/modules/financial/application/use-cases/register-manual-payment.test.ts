import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import * as Money from '#src/shared/kernel/money.ts';
import * as UserRef from '#src/shared/kernel/user-ref.ts';
import { ClockFixed } from '#src/shared/adapters/clock-fixed.ts';
import { SupplierRef } from '#src/modules/partners/public-api/refs.ts';
import { DocumentId } from '#src/modules/financial/domain/shared/ids.ts';
import * as Retention from '#src/modules/financial/domain/shared/retention.ts';
import * as Document from '#src/modules/financial/domain/document/document.ts';
import {
  createInMemoryDocumentRepository,
  type DocumentStore,
} from '#src/modules/financial/adapters/persistence/repos/document-repository.in-memory.ts';
import { createInMemoryPayableRepository } from '#src/modules/financial/adapters/persistence/repos/payable-repository.in-memory.ts';
import type { DocumentRepository } from '#src/modules/financial/domain/document/repository.ts';
import type { PayableRepository } from '#src/modules/financial/domain/payable/repository.ts';
import { registerManualPayment } from '#src/modules/financial/application/use-cases/register-manual-payment.ts';
import type { DocumentEvent } from '#src/modules/financial/domain/document/events.ts';

const SUP = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const CLOCK = ClockFixed(new Date('2026-07-15T12:00:00Z'));

const money = (n: number): Money.Money => {
  const r = Money.fromCents(n);
  if (!r.ok) throw new Error('setup: money');
  return r.value;
};
const supplier = (): SupplierRef => {
  const r = SupplierRef.rehydrate(SUP);
  if (!r.ok) throw new Error('setup: supplier');
  return r.value;
};
const ret = (type: 'ISS' | 'IRRF', valueCents: number): Retention.Retention => {
  const r = Retention.create({ type, baseCents: valueCents * 10, rateBps: 1000, valueCents });
  if (!r.ok) throw new Error('setup: retention');
  return r.value;
};
const createdNfse = (): Document.CreateDocumentOutput => {
  const r = Document.create({
    id: DocumentId.generate(),
    documentNumber: 'NFS-1',
    type: 'NFS-e',
    supplier: supplier(),
    paymentMethod: 'TED',
    grossValue: money(1000000),
    sourceDiscounts: Money.ZERO,
    discounts: Money.ZERO,
    penalty: Money.ZERO,
    interest: Money.ZERO,
    retentions: [ret('ISS', 35000), ret('IRRF', 15000)],
    registeredTaxes: [],
    dueDate: new Date('2026-07-01'),
  });
  if (!r.ok) throw new Error('setup: create');
  return r.value;
};

type Repos = Readonly<{
  repo: DocumentRepository;
  payableRepo: PayableRepository;
  store: DocumentStore;
}>;

const makeRepos = (): Repos => {
  const store: DocumentStore = new Map();
  const repo = createInMemoryDocumentRepository(undefined, undefined, undefined, store);
  return { repo, payableRepo: createInMemoryPayableRepository(store), store };
};

const transmitPayable = (store: DocumentStore, documentId: string, payableId: string): void => {
  const entry = store.get(documentId);
  if (entry === undefined) throw new Error('setup: documento nao semeado');
  const payables = entry.aggregate.payables;
  if (payables === null) throw new Error('setup: documento sem titulos');

  const move = <P extends { id: unknown }>(p: P): P =>
    String(p.id) === payableId ? { ...p, status: 'Transmitted' as const } : p;

  store.set(documentId, {
    version: entry.version,
    aggregate: {
      document: entry.aggregate.document,
      payables: {
        parent: move(payables.parent),
        children: payables.children.map(move),
      },
    },
  });
};

const seedApproved = async (
  repo: DocumentRepository,
): Promise<{ documentId: string; parentId: string; childId: string }> => {
  const c = createdNfse();
  const by = UserRef.rehydrate(USER);
  if (!by.ok) throw new Error('setup: user');
  const a = Document.approve({
    document: c.document,
    payables: c.payables,
    by: by.value,
    at: new Date('2026-07-10'),
  });
  if (!a.ok) throw new Error('setup: approve');
  await repo.save({ document: a.value.document, payables: a.value.payables }, []);
  const child = a.value.payables.children[0];
  if (child === undefined) throw new Error('setup: NFS-e com retencao deve gerar filho');
  return {
    documentId: String(a.value.document.id),
    parentId: String(a.value.payables.parent.id),
    childId: String(child.id),
  };
};
const seedOpen = async (repo: DocumentRepository): Promise<string> => {
  const c = createdNfse();
  await repo.save({ document: c.document, payables: c.payables }, []);
  return String(c.document.id);
};

describe('financial/application — registerManualPayment (#223)', () => {
  it('paga o título pai (Aprovado→Pago); repo reflete e os filhos seguem Aprovados', async () => {
    const { repo, payableRepo } = makeRepos();
    const seed = await seedApproved(repo);
    const r = await registerManualPayment({ repo, payableRepo, clock: CLOCK })({
      documentId: seed.documentId,
      payableId: seed.parentId,
      paidBy: USER,
      expectedVersion: 0,
    });
    assert.equal(isOk(r), true, JSON.stringify(r));
    const found = await repo.findById(seed.documentId as never);
    if (found.ok) {
      assert.equal(found.value.payables?.parent.status, 'Paid');
      assert.ok(found.value.payables?.children.every((c) => c.status === 'Approved'));
    }
  });

  it('documento não-Aprovado (Open) → invalid-state-transition', async () => {
    const { repo, payableRepo } = makeRepos();
    const documentId = await seedOpen(repo);
    const found = await repo.findById(documentId as never);
    const payableId = found.ok ? String(found.value.payables?.parent.id) : '';
    const r = await registerManualPayment({ repo, payableRepo, clock: CLOCK })({
      documentId,
      payableId,
      paidBy: USER,
      expectedVersion: 0,
    });
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'invalid-state-transition');
  });

  it('payableId inexistente → payable-not-found', async () => {
    const { repo, payableRepo } = makeRepos();
    const seed = await seedApproved(repo);
    const r = await registerManualPayment({ repo, payableRepo, clock: CLOCK })({
      documentId: seed.documentId,
      payableId: '99999999-9999-4999-8999-999999999999',
      paidBy: USER,
      expectedVersion: 0,
    });
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'payable-not-found');
  });
});

describe('financial/application — registerManualPayment com origem VAN (ADR-0065 §6)', () => {
  it('título Transmitido vira Pago pela mesma rota, sem slug próprio', async () => {
    const { repo, payableRepo, store } = makeRepos();
    const seed = await seedApproved(repo);
    transmitPayable(store, seed.documentId, seed.parentId);

    const r = await registerManualPayment({ repo, payableRepo, clock: CLOCK })({
      documentId: seed.documentId,
      payableId: seed.parentId,
      paidBy: USER,
    });

    assert.equal(isOk(r), true, JSON.stringify(r));
    const found = await repo.findById(seed.documentId as never);
    assert.ok(found.ok);
    assert.equal(found.value.payables?.parent.status, 'Paid');
  });

  it('o irmão que ficou Aprovado continua pagável pelo caminho de sempre', async () => {
    const { repo, payableRepo, store } = makeRepos();
    const seed = await seedApproved(repo);
    transmitPayable(store, seed.documentId, seed.parentId);

    const pay = registerManualPayment({ repo, payableRepo, clock: CLOCK });
    assert.equal(
      isOk(await pay({ documentId: seed.documentId, payableId: seed.childId, paidBy: USER })),
      true,
    );

    const found = await repo.findById(seed.documentId as never);
    assert.ok(found.ok);
    assert.equal(found.value.payables?.parent.status, 'Transmitted', 'o pai não foi tocado');
    assert.equal(found.value.payables?.children[0]?.status, 'Paid');
  });

  it('Draft/Open seguem recusados pela guarda do DOCUMENTO', async () => {
    const { repo, payableRepo } = makeRepos();
    const documentId = await seedOpen(repo);
    const found = await repo.findById(documentId as never);
    const payableId = found.ok ? String(found.value.payables?.parent.id) : '';

    const r = await registerManualPayment({ repo, payableRepo, clock: CLOCK })({
      documentId,
      payableId,
      paidBy: USER,
    });

    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'invalid-state-transition');
  });

  it('segunda baixa de um título vindo da VAN conflita igual', async () => {
    const { repo, payableRepo, store } = makeRepos();
    const seed = await seedApproved(repo);
    transmitPayable(store, seed.documentId, seed.parentId);
    const pay = registerManualPayment({ repo, payableRepo, clock: CLOCK });

    assert.equal(
      isOk(await pay({ documentId: seed.documentId, payableId: seed.parentId, paidBy: USER })),
      true,
    );
    const segunda = await pay({
      documentId: seed.documentId,
      payableId: seed.parentId,
      paidBy: USER,
    });
    assert.equal(isErr(segunda), true, 'pagar duas vezes o mesmo título continua sendo conflito');
  });
});

describe('financial/application — registerManualPayment por título (Fatia 1)', () => {
  it('segunda baixa do MESMO título → conflito (CAS por estado)', async () => {
    const { repo, payableRepo } = makeRepos();
    const seed = await seedApproved(repo);
    const pay = registerManualPayment({ repo, payableRepo, clock: CLOCK });

    const first = await pay({
      documentId: seed.documentId,
      payableId: seed.parentId,
      paidBy: USER,
    });
    assert.equal(isOk(first), true, JSON.stringify(first));

    const second = await pay({
      documentId: seed.documentId,
      payableId: seed.parentId,
      paidBy: USER,
    });
    assert.equal(isErr(second), true, 'a segunda baixa do mesmo titulo nao pode passar');
  });

  it('baixar títulos IRMÃOS em sequência: as duas passam (sem conflito de versão)', async () => {
    const { repo, payableRepo } = makeRepos();
    const seed = await seedApproved(repo);
    const pay = registerManualPayment({ repo, payableRepo, clock: CLOCK });

    const first = await pay({
      documentId: seed.documentId,
      payableId: seed.parentId,
      paidBy: USER,
      expectedVersion: 0,
    });
    const second = await pay({
      documentId: seed.documentId,
      payableId: seed.childId,
      paidBy: USER,
      expectedVersion: 0,
    });

    assert.equal(isOk(first), true, JSON.stringify(first));
    assert.equal(
      isOk(second),
      true,
      `titulos irmaos nao disputam entre si: ${JSON.stringify(second)}`,
    );
  });

  it('a baixa não move a version do documento', async () => {
    const { repo, payableRepo } = makeRepos();
    const seed = await seedApproved(repo);

    const before = await repo.findById(seed.documentId as never);
    const versionBefore = before.ok ? before.value.version : -1;

    const r = await registerManualPayment({ repo, payableRepo, clock: CLOCK })({
      documentId: seed.documentId,
      payableId: seed.parentId,
      paidBy: USER,
    });
    assert.equal(isOk(r), true, JSON.stringify(r));

    const after = await repo.findById(seed.documentId as never);
    if (after.ok) {
      assert.equal(
        after.value.version,
        versionBefore,
        'escrever o documento que nao mudou e o defeito que esta fatia remove',
      );
    }
  });
});

describe('financial/application — registerManualPayment paidAt (#232)', () => {
  const captureEvents = (
    payableRepo: PayableRepository,
  ): { payableRepo: PayableRepository; events: DocumentEvent[] } => {
    const events: DocumentEvent[] = [];
    const spy: PayableRepository = {
      ...payableRepo,
      markPaid: (input) => {
        events.push(...input.events);
        return payableRepo.markPaid(input);
      },
    };
    return { payableRepo: spy, events };
  };

  it('CA1: `paidAt` retroativo do command é gravado no evento PayableManuallyPaid', async () => {
    const { repo, payableRepo: base } = makeRepos();
    const seed = await seedApproved(repo);
    const { payableRepo, events } = captureEvents(base);
    const r = await registerManualPayment({ repo, payableRepo, clock: CLOCK })({
      documentId: seed.documentId,
      payableId: seed.parentId,
      paidBy: USER,
      expectedVersion: 0,
      paidAt: '2026-07-12',
    });
    assert.equal(isOk(r), true, JSON.stringify(r));
    const ev = events.find((e) => e.type === 'PayableManuallyPaid');
    assert.ok(ev, 'evento PayableManuallyPaid emitido');
    if (ev?.type === 'PayableManuallyPaid') {
      assert.equal(ev.paidAt.toISOString().slice(0, 10), '2026-07-12');
    }
  });

  it('CA2: sem `paidAt` → fallback clock.now()', async () => {
    const { repo, payableRepo: base } = makeRepos();
    const seed = await seedApproved(repo);
    const { payableRepo, events } = captureEvents(base);
    const r = await registerManualPayment({ repo, payableRepo, clock: CLOCK })({
      documentId: seed.documentId,
      payableId: seed.parentId,
      paidBy: USER,
      expectedVersion: 0,
    });
    assert.equal(isOk(r), true, JSON.stringify(r));
    const ev = events.find((e) => e.type === 'PayableManuallyPaid');
    if (ev?.type === 'PayableManuallyPaid') {
      assert.equal(ev.paidAt.toISOString(), '2026-07-15T12:00:00.000Z');
    }
  });

  it('CA3: `paidAt` futura → paid-at-in-future', async () => {
    const { repo, payableRepo } = makeRepos();
    const seed = await seedApproved(repo);
    const r = await registerManualPayment({ repo, payableRepo, clock: CLOCK })({
      documentId: seed.documentId,
      payableId: seed.parentId,
      paidBy: USER,
      expectedVersion: 0,
      paidAt: '2026-08-01',
    });
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'paid-at-in-future');
  });
});
