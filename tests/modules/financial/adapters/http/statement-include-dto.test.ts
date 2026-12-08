import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { accountStatementToDto } from '#src/modules/financial/adapters/http/dto.ts';
import { accountStatementResponseSchema } from '#src/modules/financial/adapters/http/schemas.ts';
import type { StatementView } from '#src/modules/financial/domain/statement/statement-view.ts';
import type { TransactionReconciledTitles } from '#src/modules/financial/application/use-cases/get-statement-reconciled-titles.ts';

const RECONCILED_ID = 'tx-reconciled';
const PENDING_ID = 'tx-pending';

const view: StatementView = {
  openingBalanceCents: 100_000,
  closingBalanceCents: 85_000,
  counters: { all: 2, in: 0, out: 2, reconciled: 1, pending: 1 },
  days: [
    {
      date: '2026-01-10',
      inCents: 0,
      outCents: 15_000,
      dayBalanceCents: 85_000,
      lines: [
        {
          id: RECONCILED_ID,
          date: new Date('2026-01-10T12:00:00.000Z'),
          movement: 'Debit',
          entryType: 'PIX',
          payeeName: 'FORNECEDOR SINTETICO LTDA',
          memo: 'PAGAMENTO',
          valueCents: 10_000,
          runningBalanceCents: 90_000,
          reconciliationStatus: 'Reconciled',
        },
        {
          id: PENDING_ID,
          date: new Date('2026-01-10T13:00:00.000Z'),
          movement: 'Debit',
          entryType: 'TED',
          payeeName: 'OUTRO FORNECEDOR',
          memo: 'TED',
          valueCents: 5_000,
          runningBalanceCents: 85_000,
          reconciliationStatus: 'Pending',
        },
      ],
    },
  ],
};

const titlesByTransaction = new Map<string, TransactionReconciledTitles>([
  [
    RECONCILED_ID,
    {
      reconciliationId: 'rec-1',
      titles: [
        {
          payableId: 'pay-resolved',
          documentNumber: '123',
          payeeName: 'FORNECEDOR SINTETICO LTDA',
          retentionType: 'ISS',
          dueDate: new Date('2026-01-09T00:00:00.000Z'),
          reconciledValueCents: 9_500,
        },
        {
          payableId: 'pay-unresolved',
          documentNumber: null,
          payeeName: null,
          retentionType: null,
          dueDate: null,
          reconciledValueCents: 500,
        },
      ],
    },
  ],
]);

describe('financial/adapters/http/dto — extrato com include=reconciliation', () => {
  it('a resposta com títulos conciliados passa no schema estrito da rota', () => {
    const dto = accountStatementToDto(view, {
      companyName: 'EMPRESA SINTETICA',
      titlesByTransaction,
    });
    const parsed = accountStatementResponseSchema.safeParse(dto);
    assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
  });

  it('a linha conciliada traz os títulos com valor em string e vencimento em data ISO', () => {
    const dto = accountStatementToDto(view, {
      companyName: 'EMPRESA SINTETICA',
      titlesByTransaction,
    });
    const line = dto.days[0]?.lines.find((l) => l.id === RECONCILED_ID);
    assert.deepEqual(line?.reconciliation, {
      reconciliationId: 'rec-1',
      titles: [
        {
          payableId: 'pay-resolved',
          documentNumber: '123',
          payeeName: 'FORNECEDOR SINTETICO LTDA',
          retentionType: 'ISS',
          dueDate: '2026-01-09',
          reconciledValueCents: '9500',
        },
        {
          payableId: 'pay-unresolved',
          documentNumber: null,
          payeeName: null,
          retentionType: null,
          dueDate: null,
          reconciledValueCents: '500',
        },
      ],
    });
  });

  it('a linha sem conciliação ativa traz reconciliation null', () => {
    const dto = accountStatementToDto(view, {
      companyName: 'EMPRESA SINTETICA',
      titlesByTransaction,
    });
    const line = dto.days[0]?.lines.find((l) => l.id === PENDING_ID);
    assert.equal(line?.reconciliation, null);
  });

  it('sem include, a resposta não ganha campo novo e segue válida no schema', () => {
    const dto = accountStatementToDto(view);
    assert.equal('companyName' in dto, false);
    for (const line of dto.days.flatMap((day) => day.lines)) {
      assert.equal('reconciliation' in line, false);
    }
    assert.equal(accountStatementResponseSchema.safeParse(dto).success, true);
  });
});
