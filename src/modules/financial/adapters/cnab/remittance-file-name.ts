import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { MAX as NSA_MAX, MIN as NSA_MIN } from '../../domain/cedente/nsa.ts';

export const MAX_FILE_NAME_LENGTH = 128;

export const REMITTANCE_EXTENSION = '.REM';

const PREFIX = 'PAG_';
const NSA_WIDTH = 6;

const SAFE_NAME = /^[A-Z0-9._]+$/;
const DIGITS_ONLY = /^\d+$/;

export type RemittanceFileNameError =
  | 'file-name-convenio-invalid'
  | 'file-name-nsa-out-of-range'
  | 'file-name-too-long'
  | 'file-name-unsafe-characters';

export type RemittanceFileNameInput = Readonly<{
  convenio: string;
  nsa: number;
  generatedAt: Date;
}>;

const two = (value: number): string => String(value).padStart(2, '0');

const stamp = (at: Date): string =>
  `${two(at.getUTCDate())}${two(at.getUTCMonth() + 1)}${String(at.getUTCFullYear())}` +
  `${two(at.getUTCHours())}${two(at.getUTCMinutes())}${two(at.getUTCSeconds())}`;

export const buildRemittanceFileName = (
  input: RemittanceFileNameInput,
): Result<string, RemittanceFileNameError> => {
  if (!DIGITS_ONLY.test(input.convenio)) return err('file-name-convenio-invalid');

  if (!Number.isInteger(input.nsa) || input.nsa < NSA_MIN || input.nsa > NSA_MAX) {
    return err('file-name-nsa-out-of-range');
  }

  const name =
    `${PREFIX}${input.convenio}.${stamp(input.generatedAt)}` +
    `_${String(input.nsa).padStart(NSA_WIDTH, '0')}${REMITTANCE_EXTENSION}`;

  if (name.length > MAX_FILE_NAME_LENGTH) return err('file-name-too-long');
  if (!SAFE_NAME.test(name)) return err('file-name-unsafe-characters');

  return ok(name);
};
