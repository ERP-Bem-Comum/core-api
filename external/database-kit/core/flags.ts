import { type Result, err, ok } from './result.ts';

/** Conjunto de nomes guardado num número: cada nome é um bit. */
export type Flags<N extends string> = Readonly<{
  names: readonly N[];
  all: number;
  add: (mask: number, name: N) => number;
  remove: (mask: number, name: N) => number;
  has: (mask: number, name: N) => boolean;
}>;

const MAX_BITS = 32;

/** Define até 32 nomes distintos; além disso, devolve erro. */
export const define = <const N extends string>(names: readonly N[]): Result<Flags<N>, string> => {
  if (names.length > MAX_BITS) return err('too-many-flags');
  if (new Set(names).size !== names.length) return err('repeated-flag');
  const bit = (name: N): number => {
    const position = names.indexOf(name);
    return position === -1 ? 0 : (1 << position) >>> 0;
  };
  return ok({
    names,
    all: names.reduce((mask, name) => (mask | bit(name)) >>> 0, 0),
    add: (mask, name) => (mask | bit(name)) >>> 0,
    remove: (mask, name) => (mask & ~bit(name)) >>> 0,
    has: (mask, name) => (mask & bit(name)) !== 0,
  });
};

export const isEmpty = (mask: number): boolean => mask === 0;
