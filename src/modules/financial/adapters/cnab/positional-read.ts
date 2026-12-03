/** O tamanho de todo registro CNAB 240. Linha diferente disso não é registro. */
export const RECORD_LENGTH = 240;

/**
 * O trecho `[from, to]` da linha, 1-indexed e inclusivo, **sem trim**.
 *
 * O trim é decisão de quem lê o campo, não deste helper: campo `Alfa` do layout é preenchido com
 * brancos à direita e quase sempre quer trim; campo `Num` com zeros à esquerda quase nunca quer,
 * porque `00123` e `123` são o mesmo número mas nem sempre a mesma chave.
 */
export const at = (line: string, from: number, to: number): string => line.slice(from - 1, to);

/** Posição 008: `0` header de arquivo, `1` header de lote, `3` detalhe, `5` trailer de lote, `9` trailer de arquivo. */
export const recordType = (line: string): string => at(line, 8, 8);

/** Posição 014, só em registro de detalhe: `A`, `B`, `C`, `J`, `O`, `Z`, `5`… */
export const segment = (line: string): string => at(line, 14, 14);

/** Posições 004-007 — o lote a que o registro pertence. `0000` no header/trailer de ARQUIVO. */
export const batchNumber = (line: string): string => at(line, 4, 7);

/** Posições 009-013 — o sequencial do registro DENTRO do lote (reinicia a cada lote). */
export const detailSequence = (line: string): number => Number(at(line, 9, 13));

/**
 * Quebra o conteúdo em linhas de registro, descartando as vazias.
 *
 * Aceita `\r\n` e `\n` porque o arquivo vem de uma máquina Windows e atravessa um bucket: quem
 * grava e quem lê estão em sistemas diferentes, e recusar o retorno inteiro por causa do terminador
 * seria falhar por um byte que não decide nada.
 */
export const toRecords = (content: string): readonly string[] =>
  content.split(/\r?\n/).filter((line) => line.trim() !== '');
