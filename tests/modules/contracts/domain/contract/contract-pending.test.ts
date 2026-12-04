import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import * as Money from '#src/shared/kernel/money.ts';
import * as Period from '#src/shared/kernel/period.ts';
import * as PlainDate from '#src/shared/kernel/plain-date.ts';
import * as ContractId from '#src/modules/contracts/domain/shared/contract-id.ts';
import * as ContractorRef from '#src/modules/contracts/domain/shared/contractor.ts';
import { Contract } from '#src/modules/contracts/domain/contract/contract.ts';
import type { CreatePendingContractInput } from '#src/modules/contracts/domain/contract/types.ts';

const D = (iso: string): Date => new Date(iso);
const INVALID_DATE = new Date('not-a-date');

const pd = (iso: string): PlainDate.PlainDate => {
  const r = PlainDate.from(iso.slice(0, 10));
  if (!r.ok) throw new Error(`test fixture broken: ${r.error}`);
  return r.value;
};

const money = (cents: number) => {
  const r = Money.fromCents(cents);
  if (!r.ok) throw new Error(`test fixture broken: ${r.error}`);
  return r.value;
};

const fixedPeriod = (startISO: string, endISO: string) => {
  const r = Period.create(pd(startISO), pd(endISO));
  if (!r.ok) throw new Error(`test fixture broken: ${r.error}`);
  return r.value;
};

const someContractor = (() => {
  const r = ContractorRef.make('supplier', '55555555-5555-4555-8555-555555555555');
  if (!r.ok) throw new Error('test fixture broken: contractor');
  return r.value;
})();

const validPendingInput = (
  overrides: Partial<CreatePendingContractInput> = {},
): CreatePendingContractInput => ({
  id: ContractId.generate(),
  sequentialNumber: '001/2026',
  title: 'Cooperativa Bem Comum — equipamentos',
  objective: 'Aquisição de notebooks e periféricos',
  originalValue: money(10000000),
  originalPeriod: fixedPeriod('2026-01-01', '2026-12-31'),
  contractor: someContractor,
  createdAt: D('2026-01-01'),
  ...overrides,
});

describe('Contract.createPending — nasce Pendente (ADR-0023)', () => {
  it('CA-P1: retorna PendingContract sem vigência efetiva nem signedAt', () => {
    const input = validPendingInput();
    const r = Contract.createPending(input);

    assert.equal(isOk(r), true);
    if (!r.ok) return;
    const { contract } = r.value;

    assert.equal(contract.status, 'Pending');
    assert.equal('signedAt' in contract, false, 'PendingContract não deve expor signedAt');
    assert.equal('currentValue' in contract, false, 'PendingContract não deve expor currentValue');
    assert.equal(
      'currentPeriod' in contract,
      false,
      'PendingContract não deve expor currentPeriod',
    );
    assert.equal(
      'homologatedAmendmentIds' in contract,
      false,
      'PendingContract não acumula aditivos',
    );
    assert.equal(contract.id, input.id);
    assert.equal(contract.sequentialNumber, input.sequentialNumber);
    assert.equal(contract.originalValue.cents, input.originalValue.cents);
  });

  it('CA-P2: emite ContractCreated com occurredAt = createdAt (não signedAt)', () => {
    const input = validPendingInput({ createdAt: D('2026-03-10') });
    const r = Contract.createPending(input);

    assert.equal(isOk(r), true);
    if (!r.ok) return;
    const { contract, event } = r.value;
    assert.equal(event.type, 'ContractCreated');
    if (event.type === 'ContractCreated') {
      assert.equal(event.contractId, contract.id);
      assert.equal(event.occurredAt.getTime(), D('2026-03-10').getTime());
    }
  });
});

describe('Contract.createPending — validações de cadastro', () => {
  it('CA-P3a: rejeita sequentialNumber em branco', () => {
    const r = Contract.createPending(validPendingInput({ sequentialNumber: '' }));
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error.tag, 'ContractSequentialNumberRequired');
  });

  it('CA-P3b: rejeita sequentialNumber fora do formato NNN/AAAA', () => {
    const r = Contract.createPending(validPendingInput({ sequentialNumber: 'ABC' }));
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error.tag, 'ContractSequentialNumberInvalidFormat');
  });

  it('CA-P3c: rejeita title em branco', () => {
    const r = Contract.createPending(validPendingInput({ title: '   ' }));
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error.tag, 'ContractTitleRequired');
  });

  it('CA-P3d: rejeita objective em branco', () => {
    const r = Contract.createPending(validPendingInput({ objective: '' }));
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error.tag, 'ContractObjectiveRequired');
  });

  it('CA-P3e: rejeita originalValue zero', () => {
    const r = Contract.createPending(validPendingInput({ originalValue: money(0) }));
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error.tag, 'ContractOriginalValueZero');
  });
});

describe('Contract.create — Active preservado (regressão CA3)', () => {
  it('CA-P5: create com signedAt segue produzindo ActiveContract', () => {
    const r = Contract.create({
      id: ContractId.generate(),
      sequentialNumber: '002/2026',
      title: 'Contrato já assinado',
      objective: 'Objeto qualquer',
      signedAt: D('2026-01-01'),
      originalValue: money(5000000),
      originalPeriod: fixedPeriod('2026-01-01', '2026-12-31'),
      contractor: someContractor,
    });
    assert.equal(isOk(r), true);
    if (!r.ok) return;
    assert.equal(r.value.contract.status, 'Active');
    assert.equal('signedAt' in r.value.contract, true);
  });
});

describe('Contract.activate — Pending → Active (ADR-0023)', () => {
  const buildPending = () => {
    const r = Contract.createPending(validPendingInput());
    if (!r.ok) throw new Error(`fixture broken: ${JSON.stringify(r.error)}`);
    return r.value.contract;
  };

  it('CA-A1: ativa com signedAt → ActiveContract com vigência = original', () => {
    const pending = buildPending();
    const signedAt = D('2026-02-01');

    const r = Contract.activate(pending, signedAt);

    assert.equal(isOk(r), true);
    if (!r.ok) return;
    const { contract } = r.value;
    assert.equal(contract.status, 'Active');
    assert.equal(contract.signedAt.getTime(), signedAt.getTime());
    assert.equal(contract.currentValue.cents, pending.originalValue.cents);
    assert.equal(Period.equals(contract.currentPeriod, pending.originalPeriod), true);
    assert.equal(contract.homologatedAmendmentIds.length, 0);
    assert.equal(contract.id, pending.id);
    assert.equal(contract.sequentialNumber, pending.sequentialNumber);
  });

  it('CA-A2: signedAt inválido → ContractInvalidSignedAt', () => {
    const r = Contract.activate(buildPending(), INVALID_DATE);
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error.tag, 'ContractInvalidSignedAt');
  });

  it('CA-A3: emite ContractActivated com occurredAt = signedAt', () => {
    const signedAt = D('2026-03-15');
    const r = Contract.activate(buildPending(), signedAt);

    assert.equal(isOk(r), true);
    if (!r.ok) return;
    assert.equal(r.value.event.type, 'ContractActivated');
    if (r.value.event.type === 'ContractActivated') {
      assert.equal(r.value.event.contractId, r.value.contract.id);
      assert.equal(r.value.event.occurredAt.getTime(), signedAt.getTime());
    }
  });
});
