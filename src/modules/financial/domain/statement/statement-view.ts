import type { EntryType } from './entry-type.ts';
import type { Movement, ReconciliationStatus, StatementTransaction } from './types.ts';

export type StatementFilter = 'all' | 'in' | 'out' | 'reconciled' | 'pending';

export type StatementViewLine = Readonly<{
  id: string;
  date: Date;
  movement: Movement;
  entryType: EntryType;
  payeeName: string;
  memo: string;
  valueCents: number;
  runningBalanceCents: number;
  reconciliationStatus: ReconciliationStatus;
}>;

export type StatementViewDay = Readonly<{
  date: string;
  lines: readonly StatementViewLine[];
  inCents: number;
  outCents: number;
  dayBalanceCents: number;
}>;

export type StatementCounters = Readonly<{
  all: number;
  in: number;
  out: number;
  reconciled: number;
  pending: number;
}>;

export type StatementView = Readonly<{
  openingBalanceCents: number;
  days: readonly StatementViewDay[];
  counters: StatementCounters;
  closingBalanceCents: number;
}>;

const signedCents = (t: StatementTransaction): number =>
  t.movement === 'Credit' ? t.valueCents : -t.valueCents;

const isReconciled = (s: ReconciliationStatus): boolean => s !== 'Pending';

const dayKey = (d: Date): string => d.toISOString().slice(0, 10);

const matchesFilter = (line: StatementViewLine, filter: StatementFilter): boolean => {
  switch (filter) {
    case 'all':
      return true;
    case 'in':
      return line.movement === 'Credit';
    case 'out':
      return line.movement === 'Debit';
    case 'reconciled':
      return isReconciled(line.reconciliationStatus);
    case 'pending':
      return line.reconciliationStatus === 'Pending';
    default: {
      const _: never = filter;
      return _;
    }
  }
};

export const buildStatementView = (
  openingBalanceCents: number,
  transactions: readonly StatementTransaction[],
  filter: StatementFilter = 'all',
): StatementView => {
  const ordered = transactions.toSorted((a, b) => a.date.getTime() - b.date.getTime());

  const allLines: StatementViewLine[] = [];
  let balance = openingBalanceCents;
  for (const t of ordered) {
    balance += signedCents(t);
    allLines.push({
      id: String(t.id),
      date: t.date,
      movement: t.movement,
      entryType: t.entryType,
      payeeName: t.payeeName,
      memo: t.memo,
      valueCents: t.valueCents,
      runningBalanceCents: balance,
      reconciliationStatus: t.reconciliationStatus,
    });
  }

  const counters: StatementCounters = {
    all: allLines.length,
    in: allLines.filter((l) => l.movement === 'Credit').length,
    out: allLines.filter((l) => l.movement === 'Debit').length,
    reconciled: allLines.filter((l) => isReconciled(l.reconciliationStatus)).length,
    pending: allLines.filter((l) => l.reconciliationStatus === 'Pending').length,
  };

  const orderedDayKeys = [...new Set(allLines.map((l) => dayKey(l.date)))];
  const days: StatementViewDay[] = orderedDayKeys.flatMap((key) => {
    const dayLines = allLines.filter((l) => dayKey(l.date) === key);
    const shown = dayLines.filter((l) => matchesFilter(l, filter));
    if (shown.length === 0) return [];
    const inCents = dayLines
      .filter((l) => l.movement === 'Credit')
      .reduce((s, l) => s + l.valueCents, 0);
    const outCents = dayLines
      .filter((l) => l.movement === 'Debit')
      .reduce((s, l) => s + l.valueCents, 0);
    const lastOfDay = dayLines[dayLines.length - 1];
    return [
      {
        date: key,
        lines: shown,
        inCents,
        outCents,
        dayBalanceCents: lastOfDay?.runningBalanceCents ?? openingBalanceCents,
      },
    ];
  });

  return { openingBalanceCents, days, counters, closingBalanceCents: balance };
};
