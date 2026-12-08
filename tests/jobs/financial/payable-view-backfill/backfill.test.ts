import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { createInMemoryPayableViewStore } from '#src/modules/financial/adapters/persistence/repos/payable-view-store.in-memory.ts';
import type { PayableView } from '#src/modules/financial/domain/payable-view/types.ts';
import { backfillPayableViews } from '#src/jobs/financial/payable-view-backfill/backfill.ts';

const BACKFILL_AT = new Date('2026-01-01T00:00:00.000Z');

const record = (payableId: string, status: PayableView['status'] = 'Open'): PayableView => ({
  payableId,
  documentId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  kind: 'Parent',
  retentionType: null,
  supplierRef: '11111111-1111-4111-8111-111111111111',
  contractRef: null,
  categoryRef: null,
  budgetPlanRef: null,
  subcategoryRef: null,
  costCenterRef: null,
  programRef: null,
  valueCents: 77500,
  dueDate: '2026-07-01',
  status,
  debitAccountRef: null,
  paidAt: null,
});

describe('jobs/payable-view-backfill — backfillPayableViews (#236)', () => {
  it('CA1: aplica os records e conta applied', async () => {
    const store = createInMemoryPayableViewStore();
    const r = await backfillPayableViews([record('p1'), record('p2')], store, BACKFILL_AT);
    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value.applied, 2);
      assert.equal(r.value.failed, 0);
    }
    const list = await store.list();
    if (list.ok) assert.equal(list.value.length, 2);
  });

  it('CA2: idempotente — rerodar não duplica', async () => {
    const store = createInMemoryPayableViewStore();
    await backfillPayableViews([record('p1'), record('p2')], store, BACKFILL_AT);
    await backfillPayableViews([record('p1'), record('p2')], store, BACKFILL_AT);
    const list = await store.list();
    if (list.ok) assert.equal(list.value.length, 2);
  });

  it('CA3: vazio → {0,0}, sem escrita', async () => {
    const store = createInMemoryPayableViewStore();
    const r = await backfillPayableViews([], store, BACKFILL_AT);
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.value.applied, 0);
    const list = await store.list();
    if (list.ok) assert.equal(list.value.length, 0);
  });
});
