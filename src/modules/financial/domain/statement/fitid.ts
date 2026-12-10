import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { sha256HexOfText } from '../../../../shared/utils/hash.ts';
import type { Brand } from '../../../../shared/primitives/brand.ts';

export type Fitid = Brand<string, 'Fitid'>;
export type FitidError = 'invalid-fitid';

const MAX_LENGTH = 64;

const validate = (raw: string): Result<Fitid, FitidError> =>
  raw.length > 0 && raw.length <= MAX_LENGTH ? ok(raw as Fitid) : err('invalid-fitid');

export const fromNative = (raw: string): Result<Fitid, FitidError> => validate(raw);

export const rehydrate = (raw: string): Result<Fitid, FitidError> => validate(raw);

export type SynthesizeInput = Readonly<{
  debitAccountRef: string;
  dateIso: string;
  valueCents: number;
  memo: string;
  seq: number;
}>;

export const synthesize = (input: SynthesizeInput): Fitid => {
  const material = [
    input.debitAccountRef,
    input.dateIso,
    String(input.valueCents),
    input.memo,
    String(input.seq),
  ].join('|');
  return sha256HexOfText(material) as Fitid;
};
