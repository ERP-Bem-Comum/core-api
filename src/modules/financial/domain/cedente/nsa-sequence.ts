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

/**
 * Consome o número corrente e devolve a sequência já apontando para o próximo.
 *
 * Não persiste nada: a ATOMICIDADE entre ler e gravar é do adapter (lock da linha do convênio), e
 * não pode ser simulada aqui. Duas gerações concorrentes que leiam o mesmo número produzem arquivos
 * com NSA repetido — e repetição, para o banco, é retransmissão.
 *
 * A sequência pode terminar apontando para fora da faixa, e isso é deliberado: o último número é
 * entregue normalmente e só a alocação SEGUINTE falha, em vez de recusar uma remessa legítima por
 * antecipação. Mesmo desenho do `allocateNsa` da conta, que este substitui.
 */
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

/**
 * A sequência de um convênio que ainda não tem linha.
 *
 * ⚠️ SÓ para convênio genuinamente novo. Uma sequência que já emitiu números NUNCA nasce daqui — o
 * backfill da migration parte do `MAX(next_nsa)` das contas daquele convênio, e reiniciar em `MIN`
 * reemitiria a faixa inteira. Reemissão é exatamente o que esta issue existe para impedir, e o
 * `your_number` já gravado colidiria no UNIQUE mesmo que o banco não reclamasse.
 */
export const start = (convenio: string): ConvenioNsaSequence =>
  immutable<ConvenioNsaSequence>({ convenio, nextNsa: Nsa.MIN });
