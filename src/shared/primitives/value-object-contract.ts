import type { Result } from './result.ts';

/**
 * Operações que o módulo de um objeto de valor do kernel oferece, conferidas por `satisfies`.
 * @typeParam T - O tipo do objeto de valor.
 * @typeParam E - A união de strings dos erros do smart constructor.
 * @typeParam Raw - O tipo da entrada do smart constructor.
 * @defaultValue `Raw` é `string`.
 * @example
 * ```ts
 * import * as Telephone from '#src/shared/kernel/telephone.ts';
 *
 * Telephone satisfies ValueObjectContract<Telephone.Telephone, Telephone.TelephoneError>;
 * ```
 */
export type ValueObjectContract<T, E extends string, Raw = string> = Readonly<{
  /** Smart constructor que devolve o objeto de valor ou o erro, sem lançar. */
  parse: (raw: Raw) => Result<T, E>;
  /** Igualdade por valor entre dois objetos de valor. */
  equals: (a: T, b: T) => boolean;
}>;
