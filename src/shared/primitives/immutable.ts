/**
 * Congela o objeto raiz in-place com `Object.freeze`, sem copiar, e o tipa como `Readonly<T>`.
 * @typeParam T - Tipo do objeto; qualquer `object` é aceito pelo compilador.
 * @param value - Objeto a congelar; os valores das propriedades são preservados.
 * @returns A mesma referência recebida, congelada, tipada como `Readonly<T>` — o compilador recusa
 *   atribuição a propriedade dela.
 * @throws `TypeError` quando `value` é TypedArray não vazio, inclusive `Buffer`.
 * @see {@link deepImmutable | deepImmutable, para congelar todos os níveis}
 * @example
 * ```ts
 * const raw = { id: 1, nested: { inner: 'a' } };
 * const frozen = immutable(raw);
 * frozen === raw; // true
 * Object.isFrozen(frozen.nested); // false
 * ```
 */
export const immutable = <T extends object>(value: T): Readonly<T> => Object.freeze(value);

/**
 * Congela recursivamente, in-place e sem copiar, um valor e cada objeto alcançável pelas suas
 * chaves próprias, enumeráveis e de tipo string (`Object.keys`), inclusive arrays e os objetos
 * dentro deles.
 * @typeParam T - Tipo do valor; o retorno tem exatamente o tipo `T`, sem `Readonly`.
 * @param value - Objeto ou array a congelar em profundidade, ou primitivo (`number`, `string`,
 *   `boolean`, `null`, `undefined`, `bigint`, `symbol`), devolvido sem alteração.
 * @returns A mesma referência recebida, tipada como `T` — o compilador aceita atribuição a
 *   propriedade, que só falha em runtime com `TypeError`.
 * @throws `TypeError` quando um TypedArray não vazio, inclusive `Buffer`, é alcançado.
 * @see {@link immutable | immutable, para congelar só a raiz com tipo `Readonly<T>`}
 * @example
 * ```ts
 * const frozen = deepImmutable({ a: { b: { c: 1 } } });
 * Object.isFrozen(frozen.a.b); // true
 * ```
 */
export const deepImmutable = <T>(value: T): T => {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) {
    deepImmutable((value as Record<string, unknown>)[key]);
  }
  return Object.freeze(value);
};
