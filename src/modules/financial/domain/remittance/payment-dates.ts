const utcDay = (at: Date): string => {
  const y = String(at.getUTCFullYear()).padStart(4, '0');
  const m = String(at.getUTCMonth() + 1).padStart(2, '0');
  const d = String(at.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const distinctPaymentDays = (dates: readonly Date[]): readonly string[] =>
  [...new Set(dates.map(utcDay))].toSorted();
