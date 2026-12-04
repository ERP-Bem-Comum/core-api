export const isBlank = (s: string): boolean => s.trim().length === 0;

const LAST_C0_CONTROL = 0x1f;
const DELETE = 0x7f;

const isAsciiControlCode = (code: number): boolean => code <= LAST_C0_CONTROL || code === DELETE;

/**
 * Diz se `s` contém algum caractere de controle ASCII: de U+0000 a U+001F, ou U+007F.
 *
 * @param s - texto inspecionado.
 * @see tests/shared/utils/string.test.ts
 */
export const hasAsciiControl = (s: string): boolean => {
  for (let i = 0; i < s.length; i += 1) {
    if (isAsciiControlCode(s.charCodeAt(i))) return true;
  }
  return false;
};

/**
 * Troca cada caractere de controle ASCII de `s` por `replacement` e mantém os demais.
 *
 * @param s - texto de entrada.
 * @param replacement - texto posto no lugar de cada caractere de controle.
 * @see tests/shared/utils/string.test.ts
 */
export const replaceAsciiControl = (s: string, replacement: string): string => {
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    out += isAsciiControlCode(s.charCodeAt(i)) ? replacement : s.charAt(i);
  }
  return out;
};
