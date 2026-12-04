/**
 * Chave da marca nominal de {@link Brand}.
 * @see tests/cleanup/lint-gaps.test.ts
 */
declare const __brand: unique symbol;

/**
 * Tipo `T` marcado com a identidade nominal `K`, sem efeito em runtime: o valor marcado é o próprio
 * valor de origem, e um objeto marcado não ganha chave nem símbolo adicional.
 * @typeParam T - Tipo de origem que recebe a marca.
 * @typeParam K - Identidade nominal: qualquer subtipo de `string` (literal, união de literais,
 *   template literal) ou o próprio `string`.
 * @example
 * ```ts
 * type ContractIdLike = Brand<string, 'ContractId'>;
 * const id = 'CTR-001' as ContractIdLike;
 * const plain: string = id;
 * ```
 */
export type Brand<T, K extends string> = T & { readonly [__brand]: K };

/**
 * Identidade `K` de um tipo marcado com {@link Brand}.
 * @typeParam B - Tipo do qual a identidade da marca é extraída.
 * @example
 * ```ts
 * const kind: BrandOf<Money> = 'Money';
 * ```
 */
export type BrandOf<B> = B extends { readonly [__brand]: infer K } ? K : never;
