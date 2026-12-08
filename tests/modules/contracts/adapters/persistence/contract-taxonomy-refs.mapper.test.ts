import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isOk } from '#src/shared/index.ts';
import {
  contractFromRow,
  contractToInsert,
} from '#src/modules/contracts/adapters/persistence/mappers/contract.mapper.ts';
import type { ContractRow } from '#src/modules/contracts/adapters/persistence/mappers/contract.mapper.ts';
import { buildContract } from './fixtures.ts';

const COST_CENTER_REF = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CATEGORY_REF = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const SUBCATEGORY_REF = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

const PROGRAM_ID = '77777777-7777-4777-8777-777777777777';
const BUDGET_PLAN_ID = '88888888-8888-4888-8888-888888888888';

interface Refs {
  costCenterRef?: string | null;
  categoryRef?: string | null;
  subcategoryRef?: string | null;
  programId?: string | null;
  budgetPlanId?: string | null;
  categorizacao?: string | null;
  centroDeCusto?: string | null;
}
const asRefs = (o: unknown): Refs => o as Refs;

describe('contractToInsert — grava os 3 refs de taxonomia (CTR-TAXONOMY-REFS)', () => {
  it('CA2/CA3: row leva costCenterRef/categoryRef/subcategoryRef e mantém program/budget/texto livre', () => {
    const base = buildContract();
    const contract = {
      ...base,
      programId: PROGRAM_ID,
      budgetPlanId: BUDGET_PLAN_ID,
      categorizacao: 'Investimento',
      centroDeCusto: 'CC-100',
      costCenterRef: COST_CENTER_REF,
      categoryRef: CATEGORY_REF,
      subcategoryRef: SUBCATEGORY_REF,
    };
    const { row } = contractToInsert(contract as unknown as Parameters<typeof contractToInsert>[0]);
    const r = asRefs(row);
    assert.equal(r.costCenterRef, COST_CENTER_REF);
    assert.equal(r.categoryRef, CATEGORY_REF);
    assert.equal(r.subcategoryRef, SUBCATEGORY_REF);
    assert.equal(r.programId, PROGRAM_ID);
    assert.equal(r.budgetPlanId, BUDGET_PLAN_ID);
    assert.equal(r.categorizacao, 'Investimento');
    assert.equal(r.centroDeCusto, 'CC-100');
  });

  it('CA4: contrato sem os refs → row com os 3 campos null', () => {
    const contract = buildContract();
    const { row } = contractToInsert(contract);
    const r = asRefs(row);
    assert.equal(r.costCenterRef, null);
    assert.equal(r.categoryRef, null);
    assert.equal(r.subcategoryRef, null);
  });
});

const activeRowWithRefs = (): ContractRow =>
  ({
    id: '11111111-1111-4111-8111-111111111111',
    sequentialNumber: '001/2026',
    title: 'Contrato mapper refs',
    objective: 'Round-trip dos 3 refs de taxonomia',
    signedAt: new Date('2026-01-15T00:00:00.000Z'),
    originalValueCents: 10_000_000,
    originalPeriodKind: 'Fixed',
    originalPeriodStart: new Date('2026-01-15T00:00:00.000Z'),
    originalPeriodEnd: new Date('2026-12-31T00:00:00.000Z'),
    currentValueCents: 10_000_000,
    currentPeriodKind: 'Fixed',
    currentPeriodStart: new Date('2026-01-15T00:00:00.000Z'),
    currentPeriodEnd: new Date('2026-12-31T00:00:00.000Z'),
    status: 'Active',
    endedAt: null,
    terminationReason: null,
    contractorType: 'supplier',
    contractorId: '55555555-5555-4555-8555-555555555555',
    classification: 'CT',
    programId: PROGRAM_ID,
    budgetPlanId: BUDGET_PLAN_ID,
    categorizacao: 'Investimento',
    centroDeCusto: 'CC-100',
    costCenterRef: COST_CENTER_REF,
    categoryRef: CATEGORY_REF,
    subcategoryRef: SUBCATEGORY_REF,
    observations: null,
    email: null,
    telephone: null,
  }) as unknown as ContractRow;

describe('contractFromRow — lê os 3 refs de taxonomia (CTR-TAXONOMY-REFS)', () => {
  it('CA2/CA3: domínio reidratado expõe os 3 refs e mantém program/budget/texto livre', () => {
    const row = activeRowWithRefs();
    const r = contractFromRow(row, []);
    assert.equal(isOk(r), true);
    if (!r.ok) return;
    const c = asRefs(r.value);
    assert.equal(c.costCenterRef, COST_CENTER_REF);
    assert.equal(c.categoryRef, CATEGORY_REF);
    assert.equal(c.subcategoryRef, SUBCATEGORY_REF);
    assert.equal(c.programId, PROGRAM_ID);
    assert.equal(c.budgetPlanId, BUDGET_PLAN_ID);
    assert.equal(c.categorizacao, 'Investimento');
    assert.equal(c.centroDeCusto, 'CC-100');
  });

  it('CA4: row com os 3 refs null → domínio com os 3 refs null', () => {
    const row = {
      ...activeRowWithRefs(),
      costCenterRef: null,
      categoryRef: null,
      subcategoryRef: null,
    } as unknown as ContractRow;
    const r = contractFromRow(row, []);
    assert.equal(isOk(r), true);
    if (!r.ok) return;
    const c = asRefs(r.value);
    assert.equal(c.costCenterRef, null);
    assert.equal(c.categoryRef, null);
    assert.equal(c.subcategoryRef, null);
  });
});
