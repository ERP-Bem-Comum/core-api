export type Variation = Readonly<{ absoluteCents: number }>;

export type Percentage =
  | Readonly<{ kind: 'value'; percent: number }>
  | Readonly<{ kind: 'no-change' }>
  | Readonly<{ kind: 'new' }>;

export const calculateVariation = (currentCents: number, previousCents: number): Variation => ({
  absoluteCents: currentCents - previousCents,
});

export const calculatePercentage = (currentCents: number, previousCents: number): Percentage => {
  if (previousCents === 0) {
    return currentCents === 0 ? { kind: 'no-change' } : { kind: 'new' };
  }
  return { kind: 'value', percent: ((currentCents - previousCents) / previousCents) * 100 };
};

export type PeriodWindow = Readonly<{ start: Date; end: Date }>;

export const monthWindow = (reference: Date, monthsAgo: number): PeriodWindow => {
  const year = reference.getUTCFullYear();
  const month = reference.getUTCMonth() - monthsAgo;
  return {
    start: new Date(Date.UTC(year, month, 1)),
    end: new Date(Date.UTC(year, month + 1, 1)),
  };
};

export const comparisonWindows = (
  reference: Date,
): Readonly<{ m1: PeriodWindow; m2: PeriodWindow }> => ({
  m1: monthWindow(reference, 1),
  m2: monthWindow(reference, 2),
});
