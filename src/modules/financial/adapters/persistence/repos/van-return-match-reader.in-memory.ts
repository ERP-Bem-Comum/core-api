import { type Result, ok } from '../../../../../shared/primitives/result.ts';
import type {
  RemittanceDocumentRef,
  VanReturnMatchError,
  VanReturnMatchReader,
} from '../../../application/ports/van-return-match-reader.ts';

export const createInMemoryVanReturnMatchReader = (
  seed: readonly RemittanceDocumentRef[] = [],
): VanReturnMatchReader & Readonly<{ add: (ref: RemittanceDocumentRef) => void }> => {
  const refs = new Map<string, RemittanceDocumentRef>(seed.map((r) => [r.yourNumber, r]));

  return {
    findByYourNumbers: async (
      yourNumbers,
    ): Promise<Result<readonly RemittanceDocumentRef[], VanReturnMatchError>> => {
      const wanted = new Set(yourNumbers);

      return Promise.resolve(ok([...refs.values()].filter((r) => wanted.has(r.yourNumber))));
    },

    add: (ref) => {
      refs.set(ref.yourNumber, ref);
    },
  };
};
