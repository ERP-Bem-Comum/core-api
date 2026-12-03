export const formatAmendmentNumber = (seq: number, year: number): string =>
  `${String(seq).padStart(2, '0')}/${String(year)}`;
