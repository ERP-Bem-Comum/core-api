import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { ClockReal } from '#src/shared/adapters/clock-real.ts';
import * as CedenteAccountId from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import { create as createCedente } from '#src/modules/financial/domain/cedente/cedente-account.ts';
import * as Fitid from '#src/modules/financial/domain/statement/fitid.ts';
import { importStatement } from '#src/modules/financial/domain/statement/bank-statement.ts';
import type { ParsedTransaction } from '#src/modules/financial/domain/statement/types.ts';
import {
  createInMemoryBankStatementRepository,
  type BankStatementStore,
} from '#src/modules/financial/adapters/persistence/repos/bank-statement-repository.in-memory.ts';
import { createInMemoryReconciliationRepository } from '#src/modules/financial/adapters/persistence/repos/reconciliation-repository.in-memory.ts';
import { createInMemoryExpectedCounterpartStore } from '#src/modules/financial/adapters/persistence/repos/expected-counterpart-store.in-memory.ts';
import { createInMemoryCedenteAccountStore } from '#src/modules/financial/adapters/persistence/repos/cedente-account-store.in-memory.ts';
import { createInMemoryReconciliationPeriodStore } from '#src/modules/financial/adapters/persistence/repos/reconciliation-period-store.in-memory.ts';
import { createInMemoryOutbox } from '#src/modules/financial/adapters/outbox/outbox.in-memory.ts';
import { recordManualEntry } from '#src/modules/financial/application/use-cases/record-manual-entry.ts';

const BUDGET = 'b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1';
const SUBCATEGORY = '5abca7e9-0000-4000-8000-000000000001';
const CATEGORY = 'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1';
const COSTCENTER = 'cc000000-0000-4000-8000-000000000002';
const PROGRAM = 'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2';

const fitidOf = (raw: string) => {
  const f = Fitid.fromNative(raw);
  if (!f.ok) throw new Error('setup: fitid');
  return f.value;
};

const D = new Date('2024-05-18T00:00:00.000Z');
const txOf = (raw: string, valueCents: number): ParsedTransaction => ({
  fitid: fitidOf(raw),
  date: D,
  movement: 'Debit',
  entryType: 'Fee',
  payeeName: 'BANCO',
  memo: 'tarifa',
  valueCents,
  balanceAfterCents: 0,
});

const buildWorld = (txs: readonly ParsedTransaction[]) => {
  const cedenteId = CedenteAccountId.generate();
  const account = createCedente({
    id: cedenteId,
    bankCode: '237',
    agency: '1234',
    accountNumber: '567890',
    accountDigit: '1',
    convenio: '9999999',
    document: '12345678000190',
  });
  if (!account.ok) throw new Error('setup: cedente');

  const imported = importStatement(
    {
      debitAccountRef: String(cedenteId),
      period: { start: D, end: D },
      file: { name: 'e.ofx', format: 'OFX', hash: 'h1' },
      openingBalanceCents: 0,
      closingBalanceCents: 0,
      transactions: txs,
      occurredAt: D,
    },
    new Set(),
  );
  if (!imported.ok) throw new Error('setup: importStatement');
  const statement = imported.value.statement;

  const statementStore: BankStatementStore = new Map([[statement.id, statement]]);
  const statementRepo = createInMemoryBankStatementRepository(statementStore);
  const cedenteStore = createInMemoryCedenteAccountStore();
  const outbox = createInMemoryOutbox();
  const reconRepo = createInMemoryReconciliationRepository(
    { payables: new Map(), statements: statementStore },
    outbox.port,
  );
  const record = recordManualEntry({
    reconciliationRepo: reconRepo,
    statements: statementRepo,
    cedenteStore,
    periods: createInMemoryReconciliationPeriodStore(),
    clock: ClockReal(),
    expectedCounterpartStore: createInMemoryExpectedCounterpartStore(),
  });
  return {
    account: account.value,
    cedenteStore,
    reconRepo,
    record,
    transactionIds: statement.transactions.map((t) => String(t.id)),
  };
};

type ManualEntryRefs = Readonly<{
  budgetPlanRef: string | null;
  subcategoryRef: string | null;
  categoryRef: string | null;
  costCenterRef: string | null;
  programRef: string | null;
}>;

const persistedRefs = async (
  w: ReturnType<typeof buildWorld>,
  reconciliationId: unknown,
): Promise<ManualEntryRefs> => {
  const found = await w.reconRepo.findById(reconciliationId as never);
  assert.equal(found.ok, true);
  if (!found.ok) throw new Error('unreachable');
  const rec = found.value;
  assert.ok(rec !== null, 'conciliação não encontrada no repo');
  assert.ok(rec.manualEntry !== null, 'manualEntry ausente na conciliação');
  return rec.manualEntry as unknown as ManualEntryRefs;
};

describe('financial/use-cases/record-manual-entry — taxonomia planejável (#502 · S2)', () => {
  it('CA2/CA3: Payment com os 2 refs novos → persistem convivendo com os 3 irmãos', async () => {
    const w = buildWorld([txOf('f0', 2500)]);
    await w.cedenteStore.create(w.account);
    const txId = w.transactionIds[0];
    if (txId === undefined) throw new Error('setup');

    const r = await w.record({
      transactionId: txId,
      type: 'Payment',
      budgetPlanRef: BUDGET,
      subcategoryRef: SUBCATEGORY,
      categoryRef: CATEGORY,
      costCenterRef: COSTCENTER,
      programRef: PROGRAM,
      reconciledBy: 'u1',
    } as never);
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;

    const refs = await persistedRefs(w, r.value.reconciliationId);
    assert.equal(refs.budgetPlanRef, BUDGET);
    assert.equal(refs.subcategoryRef, SUBCATEGORY);
    assert.equal(refs.categoryRef, CATEGORY);
    assert.equal(refs.costCenterRef, COSTCENTER);
    assert.equal(refs.programRef, PROGRAM);
  });

  it('CA6: Receipt (recebimento) com os 2 refs novos → persistem (agnóstico de direção)', async () => {
    const w = buildWorld([txOf('f0', 2500)]);
    await w.cedenteStore.create(w.account);
    const txId = w.transactionIds[0];
    if (txId === undefined) throw new Error('setup');

    const r = await w.record({
      transactionId: txId,
      type: 'Receipt',
      budgetPlanRef: BUDGET,
      subcategoryRef: SUBCATEGORY,
      categoryRef: CATEGORY,
      costCenterRef: COSTCENTER,
      reconciledBy: 'u1',
    } as never);
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;

    const refs = await persistedRefs(w, r.value.reconciliationId);
    assert.equal(refs.budgetPlanRef, BUDGET);
    assert.equal(refs.subcategoryRef, SUBCATEGORY);
  });

  it('CA4: sem os refs de PLANO (budgetPlan/subcategory) → nascem null; categoria/centro seguem obrigatórios', async () => {
    const w = buildWorld([txOf('f0', 2500)]);
    await w.cedenteStore.create(w.account);
    const txId = w.transactionIds[0];
    if (txId === undefined) throw new Error('setup');

    const r = await w.record({
      transactionId: txId,
      type: 'Payment',
      categoryRef: CATEGORY,
      costCenterRef: COSTCENTER,
      reconciledBy: 'u1',
    } as never);
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;

    const refs = await persistedRefs(w, r.value.reconciliationId);
    assert.equal(refs.budgetPlanRef, null);
    assert.equal(refs.subcategoryRef, null);
  });

  it('CA5: budgetPlanRef malformado → o use-case rehidrata e devolve financial-ref-invalid', async () => {
    const w = buildWorld([txOf('f0', 2500)]);
    await w.cedenteStore.create(w.account);
    const txId = w.transactionIds[0];
    if (txId === undefined) throw new Error('setup');

    const r = await w.record({
      transactionId: txId,
      type: 'Payment',
      budgetPlanRef: 'not-a-uuid',
      reconciledBy: 'u1',
    } as never);
    assert.equal(r.ok, false, 'ref malformado deve ser rejeitado pelo use-case');
    if (!r.ok) assert.equal(r.error, 'financial-ref-invalid');
  });

  it('CA5: subcategoryRef malformado → o use-case rehidrata e devolve financial-ref-invalid', async () => {
    const w = buildWorld([txOf('f0', 2500)]);
    await w.cedenteStore.create(w.account);
    const txId = w.transactionIds[0];
    if (txId === undefined) throw new Error('setup');

    const r = await w.record({
      transactionId: txId,
      type: 'Receipt',
      subcategoryRef: 'not-a-uuid',
      reconciledBy: 'u1',
    } as never);
    assert.equal(r.ok, false, 'ref malformado deve ser rejeitado pelo use-case');
    if (!r.ok) assert.equal(r.error, 'financial-ref-invalid');
  });
});
