const checkDigit = (base: string, factorStart: number): string => {
  let sum = 0;
  let factor = factorStart;
  for (const ch of base) {
    sum += Number(ch) * factor;
    factor -= 1;
  }
  const rest = sum % 11;
  return String(rest < 2 ? 0 : 11 - rest);
};

const allDigitsEqual = (digits: string): boolean => /^(\d)\1*$/.test(digits);

/**
 * CPF valido e estavel para um `seed` inteiro: o mesmo seed devolve sempre o mesmo cpf, e seeds
 * diferentes devolvem cpfs diferentes (os 9 digitos base sao o proprio seed, zero-padded).
 *
 * Determinismo e deliberado: fixture com valor aleatorio torna a falha irreproduzivel, e um teste
 * que falha so as vezes e indistinguivel de flake.
 *
 * ⚠️ Base com os 9 digitos IGUAIS e descartada, e nao por estetica: para `d` repetido nove vezes
 * os dois DVs tambem saem `d` (a soma ponderada da sempre resto 11 - d), produzindo exatamente as
 * sequencias que o VO rejeita como `cpf-invalid-checksum` — `11111111111` e irmas. O seed e
 * entao deslocado em 1. Sem este guard, 9 seeds da faixa gerariam cpf invalido.
 */
export const syntheticCpf = (seed: number): string => {
  let normalized = (Math.trunc(Math.abs(seed)) % 999_999_999) + 1;
  if (allDigitsEqual(String(normalized).padStart(9, '0'))) normalized += 1;

  const base = String(normalized).padStart(9, '0');
  const dv1 = checkDigit(base, 10);
  return base + dv1 + checkDigit(base + dv1, 11);
};
