export const parseAmountCents = (raw: string): number | null => {
  const s = raw.trim().replace(',', '.');
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return null;
  const negative = s.startsWith('-');
  const [intPart = '0', fracPart = ''] = s.replace('-', '').split('.');
  const cents = Number(intPart) * 100 + Number(`${fracPart}00`.slice(0, 2));
  return negative ? -cents : cents;
};
