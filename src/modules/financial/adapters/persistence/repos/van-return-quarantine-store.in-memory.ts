import { type Result, ok } from '../../../../../shared/primitives/result.ts';
import type {
  QuarantinedObject,
  VanReturnQuarantineError,
  VanReturnQuarantineStore,
} from '../../../application/ports/van-return-quarantine-store.ts';

export const createInMemoryVanReturnQuarantine = (): VanReturnQuarantineStore => {
  const rows = new Map<string, QuarantinedObject>();

  return {
    record: async (observations): Promise<Result<void, VanReturnQuarantineError>> => {
      for (const o of observations) {
        const existing = rows.get(o.key);
        rows.set(o.key, {
          key: o.key,
          reason: o.reason,
          observedSha256: o.observedSha256,
          ...(o.expectedSha256 !== undefined ? { expectedSha256: o.expectedSha256 } : {}),
          firstSeenAt: existing?.firstSeenAt ?? o.seenAt,
          lastSeenAt: o.seenAt,
        });
      }
      return Promise.resolve(ok(undefined));
    },

    release: async (keys, at): Promise<Result<void, VanReturnQuarantineError>> => {
      for (const key of keys) {
        const existing = rows.get(key);
        if (existing === undefined) continue;
        rows.set(key, { ...existing, releasedAt: at });
      }
      return Promise.resolve(ok(undefined));
    },

    list: async (filter): Promise<Result<readonly QuarantinedObject[], VanReturnQuarantineError>> =>
      Promise.resolve(
        ok(
          [...rows.values()]
            .filter((r) => filter?.includeReleased === true || r.releasedAt === undefined)
            .sort((a, b) => a.key.localeCompare(b.key)),
        ),
      ),
  };
};
