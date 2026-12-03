/** O tamanho de todo registro CNAB 240. */
export const RECORD_LENGTH = 240;

/** O trecho `[from, to]` da linha, 1-indexed e inclusivo, **sem trim**. */
export const at = (line: string, from: number, to: number): string => line.slice(from - 1, to);

/** Posição 008: `0` header de arquivo, `1` header de lote, `3` detalhe, `5` trailer de lote, `9` trailer de arquivo. */
export const recordType = (line: string): string => at(line, 8, 8);

/** Posição 014, só em registro de detalhe: `A`, `B`, `C`, `J`, `O`, `Z`, `5`… */
export const segment = (line: string): string => at(line, 14, 14);

/** Posições 004-007 — o lote a que o registro pertence. */
export const batchNumber = (line: string): string => at(line, 4, 7);

/** Posições 009-013 — o sequencial do registro DENTRO do lote (reinicia a cada lote). */
export const detailSequence = (line: string): number => Number(at(line, 9, 13));

/** Quebra o conteúdo em linhas de registro, descartando as vazias. */
export const toRecords = (content: string): readonly string[] =>
  content.split(/\r?\n/).filter((line) => line.trim() !== '');
