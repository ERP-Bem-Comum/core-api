import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { immutable } from '../../../../shared/primitives/immutable.ts';
import * as Nsa from './nsa.ts';

export type ConvenioNsaSequence = Readonly<{
  convenio: string;
  nextNsa: number;
}>;

export type NsaSequenceError = 'nsa-exhausted';

export type NsaAllocation = Readonly<{
  nsa: Nsa.Nsa;
  sequence: ConvenioNsaSequence;
}>;

/** Consome o número corrente e devolve a sequência já apontando para o próximo. */
export const allocate = (
  sequence: ConvenioNsaSequence,
): Result<NsaAllocation, NsaSequenceError> => {
  const current = Nsa.rehydrate(sequence.nextNsa);
  if (!current.ok) return err('nsa-exhausted');

  return ok(
    immutable<NsaAllocation>({
      nsa: current.value,
      sequence: { convenio: sequence.convenio, nextNsa: sequence.nextNsa + 1 },
    }),
  );
};

/** A sequência de um convênio que ainda não tem linha. */
export const start = (convenio: string): ConvenioNsaSequence =>
  immutable<ConvenioNsaSequence>({ convenio, nextNsa: Nsa.MIN });
