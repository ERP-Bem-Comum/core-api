import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type {
  VanObjectKey,
  VanStorageError,
  VanStoragePort,
} from '../../application/ports/van-storage.ts';

export const createInMemoryVanStorage = (
  prefixes: Readonly<{
    outbound: string;
    processed: string;
    failed: string;
    returns: string;
    status: string;
    sandbox: string;
  }> = {
    outbound: 'saida/',
    processed: 'processados/',
    failed: 'falhas/',
    returns: 'retorno/',
    status: 'status/',
    sandbox: 'sandbox/',
  },
): VanStoragePort &
  Readonly<{
    seed: (key: string, content: string) => void;
    // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
    seedBytes: (key: string, bytes: Uint8Array) => void;
  }> => {
  const objects = new Map<string, Uint8Array>();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8');

  const put = (
    prefix: string,
    fileName: string,
    content: string,
  ): Result<VanObjectKey, VanStorageError> => {
    if (fileName === '' || fileName.includes('/')) return err('van-storage-invalid-file-name');
    const key = `${prefix}${fileName}`;
    objects.set(key, encoder.encode(content));
    return ok(key);
  };

  const listByPrefix = (prefix: string): readonly VanObjectKey[] =>
    [...objects.keys()].filter((k) => k.startsWith(prefix)).sort();

  return {
    putRemittance: async (fileName, content) =>
      Promise.resolve(put(prefixes.outbound, fileName, content)),

    putSandbox: async (fileName, content) =>
      Promise.resolve(put(prefixes.sandbox, fileName, content)),

    listReturns: async () => Promise.resolve(ok(listByPrefix(prefixes.returns))),

    listStatus: async () => Promise.resolve(ok(listByPrefix(prefixes.status))),

    getText: async (key) => {
      const bytes = objects.get(key);
      return Promise.resolve(
        bytes === undefined ? err('van-storage-object-not-found') : ok(decoder.decode(bytes)),
      );
    },

    getBytes: async (key) => {
      const bytes = objects.get(key);
      return Promise.resolve(bytes === undefined ? err('van-storage-object-not-found') : ok(bytes));
    },

    findRemittance: async (fileName) => {
      if (fileName === '' || fileName.includes('/'))
        return Promise.resolve(err('van-storage-invalid-file-name'));

      for (const prefix of [prefixes.outbound, prefixes.processed, prefixes.failed]) {
        const key = `${prefix}${fileName}`;
        const bytes = objects.get(key);
        if (bytes !== undefined) return Promise.resolve(ok({ key, bytes }));
      }

      const known = new Set<string>(Object.values(prefixes));
      const seen = new Set(
        [...objects.keys()]
          .map((k) => k.slice(0, k.indexOf('/') + 1))
          .filter((p) => p !== '' && !known.has(p)),
      );

      return Promise.resolve(
        err(seen.size > 0 ? 'van-storage-prefix-drift' : 'van-storage-object-not-found'),
      );
    },

    seed: (key, content) => {
      objects.set(key, encoder.encode(content));
    },

    seedBytes: (key, bytes) => {
      objects.set(key, bytes);
    },
  };
};
