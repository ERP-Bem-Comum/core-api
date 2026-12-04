import { type Result, err, ok } from '../../../../shared/primitives/result.ts';

export type DigitableLineError = 'unknown-length' | 'field-check-digit-mismatch';

const digitAt = (value: string, index: number): number => Number(value[index] ?? '0');

const mod10 = (block: string): number => {
  let sum = 0;
  let weight = 2;
  for (let i = block.length - 1; i >= 0; i--) {
    const product = digitAt(block, i) * weight;
    sum += product > 9 ? Math.floor(product / 10) + (product % 10) : product;
    weight = weight === 2 ? 1 : 2;
  }
  const rest = sum % 10;
  return rest === 0 ? 0 : 10 - rest;
};

const mod11Arrecadacao = (block: string): number => {
  let sum = 0;
  let weight = 2;
  for (let i = block.length - 1; i >= 0; i--) {
    sum += digitAt(block, i) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const rest = sum % 11;
  if (rest === 0 || rest === 1) return 0;
  if (rest === 10) return 1;
  return 11 - rest;
};

const fromCobrancaLine = (line: string): Result<string, DigitableLineError> => {
  const block1 = line.slice(0, 9);
  const block2 = line.slice(10, 20);
  const block3 = line.slice(21, 31);

  const checksMatch =
    mod10(block1) === digitAt(line, 9) &&
    mod10(block2) === digitAt(line, 20) &&
    mod10(block3) === digitAt(line, 31);

  if (!checksMatch) return err('field-check-digit-mismatch');

  const bankAndCurrency = line.slice(0, 4);
  const generalCheckDigit = line.slice(32, 33);
  const dueFactorAndValue = line.slice(33, 47);
  const freeField = block1.slice(4) + block2 + block3;

  return ok(bankAndCurrency + generalCheckDigit + dueFactorAndValue + freeField);
};

const fromArrecadacaoLine = (line: string): Result<string, DigitableLineError> => {
  const valueId = line[2];
  const checkDigitOf = valueId === '8' || valueId === '9' ? mod11Arrecadacao : mod10;

  let barcode = '';
  for (let i = 0; i < 4; i++) {
    const start = i * 12;
    const block = line.slice(start, start + 11);
    if (checkDigitOf(block) !== digitAt(line, start + 11)) return err('field-check-digit-mismatch');
    barcode += block;
  }
  return ok(barcode);
};

export const resolveBarcode = (digitsOnly: string): Result<string, DigitableLineError> => {
  switch (digitsOnly.length) {
    case 44:
      return ok(digitsOnly);
    case 47:
      return fromCobrancaLine(digitsOnly);
    case 48:
      return fromArrecadacaoLine(digitsOnly);
    default:
      return err('unknown-length');
  }
};
