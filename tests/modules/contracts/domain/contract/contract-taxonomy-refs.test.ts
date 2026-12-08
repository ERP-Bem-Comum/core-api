import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isOk } from '#src/shared/index.ts';
import * as Money from '#src/shared/kernel/money.ts';
import * as Period from '#src/shared/kernel/period.ts';
import * as PlainDate from '#src/shared/kernel/plain-date.ts';
import * as ContractId from '#src/modules/contracts/domain/shared/contract-id.ts';
import * as ContractorRef from '#src/modules/contracts/domain/shared/contractor.ts';
import { Contract } from '#src/modules/contracts/domain/contract/contract.ts';

const pd = (iso: string) => {
  const r = PlainDate.from(iso);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const money = (c: number) => {
  const r = Money.fromCents(c);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const period = () => {
  const r = Period.create(pd('2026-01-01'), pd('2026-12-31'));
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const contractor = () => {
  const r = ContractorRef.make('supplier', '55555555-5555-4555-8555-555555555555');
  if (!r.ok) throw new Error('contractor');
  return r.value;
};

const COST_CENTER_REF = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CATEGORY_REF = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const SUBCATEGORY_REF = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

const refsInput = () => ({
  id: ContractId.generate(),
  sequentialNumber: '001/2026',
  title: 'Contrato',
  objective: 'Objetivo',
  originalValue: money(10_000_000),
  originalPeriod: period(),
  contractor: contractor(),
  costCenterRef: COST_CENTER_REF,
  categoryRef: CATEGORY_REF,
  subcategoryRef: SUBCATEGORY_REF,
});

describe('Contract.create — refs de taxonomia do plano (CTR-TAXONOMY-REFS)', () => {
  it('CA2: carrega costCenterRef + categoryRef + subcategoryRef', () => {
    const input = { ...refsInput(), signedAt: new Date('2026-01-01') };
    const r = Contract.create(input);
    assert.equal(isOk(r), true);
    if (!r.ok) return;
    const c = r.value.contract as unknown as {
      costCenterRef: string | null;
      categoryRef: string | null;
      subcategoryRef: string | null;
    };
    assert.equal(c.costCenterRef, COST_CENTER_REF);
    assert.equal(c.categoryRef, CATEGORY_REF);
    assert.equal(c.subcategoryRef, SUBCATEGORY_REF);
  });

  it('CA3: os 3 refs convivem com programId/budgetPlanId e com o texto livre (categorizacao/centroDeCusto)', () => {
    const input = {
      ...refsInput(),
      signedAt: new Date('2026-01-01'),
      programId: '77777777-7777-4777-8777-777777777777',
      budgetPlanId: '88888888-8888-4888-8888-888888888888',
      categorizacao: 'Investimento',
      centroDeCusto: 'CC-100',
    };
    const r = Contract.create(input);
    assert.equal(isOk(r), true);
    if (!r.ok) return;
    const c = r.value.contract as unknown as {
      costCenterRef: string | null;
      categoryRef: string | null;
      subcategoryRef: string | null;
      programId: string | null;
      budgetPlanId: string | null;
      categorizacao: string | null;
      centroDeCusto: string | null;
    };
    assert.equal(c.costCenterRef, COST_CENTER_REF);
    assert.equal(c.categoryRef, CATEGORY_REF);
    assert.equal(c.subcategoryRef, SUBCATEGORY_REF);
    assert.equal(c.programId, '77777777-7777-4777-8777-777777777777');
    assert.equal(c.budgetPlanId, '88888888-8888-4888-8888-888888888888');
    assert.equal(c.categorizacao, 'Investimento');
    assert.equal(c.centroDeCusto, 'CC-100');
  });

  it('CA4: os 3 refs são opcionais — ausentes nascem null (back-compat)', () => {
    const { costCenterRef: _cc, categoryRef: _ca, subcategoryRef: _sc, ...rest } = refsInput();
    void _cc;
    void _ca;
    void _sc;
    const r = Contract.create({ ...rest, signedAt: new Date('2026-01-01') });
    assert.equal(isOk(r), true);
    if (!r.ok) return;
    const c = r.value.contract as unknown as {
      costCenterRef: string | null;
      categoryRef: string | null;
      subcategoryRef: string | null;
    };
    assert.equal(c.costCenterRef, null);
    assert.equal(c.categoryRef, null);
    assert.equal(c.subcategoryRef, null);
  });
});

describe('Contract.createPending — refs de taxonomia do plano (CTR-TAXONOMY-REFS)', () => {
  it('CA2: PendingContract carrega os 3 refs', () => {
    const input = { ...refsInput(), createdAt: new Date('2026-01-10') };
    const r = Contract.createPending(input);
    assert.equal(isOk(r), true);
    if (!r.ok) return;
    const c = r.value.contract as unknown as {
      costCenterRef: string | null;
      categoryRef: string | null;
      subcategoryRef: string | null;
    };
    assert.equal(c.costCenterRef, COST_CENTER_REF);
    assert.equal(c.categoryRef, CATEGORY_REF);
    assert.equal(c.subcategoryRef, SUBCATEGORY_REF);
  });

  it('CA4: PendingContract sem os refs → nascem null', () => {
    const { costCenterRef: _cc, categoryRef: _ca, subcategoryRef: _sc, ...rest } = refsInput();
    void _cc;
    void _ca;
    void _sc;
    const r = Contract.createPending({ ...rest, createdAt: new Date('2026-01-10') });
    assert.equal(isOk(r), true);
    if (!r.ok) return;
    const c = r.value.contract as unknown as {
      costCenterRef: string | null;
      categoryRef: string | null;
      subcategoryRef: string | null;
    };
    assert.equal(c.costCenterRef, null);
    assert.equal(c.categoryRef, null);
    assert.equal(c.subcategoryRef, null);
  });
});
