import { createHash } from 'node:crypto';

import type { Clock } from '../../../../shared/ports/clock.ts';
import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type {
  QuarantineObservation,
  VanReturnQuarantineStore,
} from '../ports/van-return-quarantine-store.ts';
import type { VanStatus, VanStatusReader } from '../ports/van-status-reader.ts';
import type { VanStoragePort } from '../ports/van-storage.ts';
import {
  triageVanReturns,
  type ReturnObject,
  type QuarantinedReturn,
  type VanReturnTriage,
} from '../van-return-triage.ts';

export type ScanVanReturnsDeps = Readonly<{
  storage: VanStoragePort;
  statusReader: VanStatusReader;
  quarantine: VanReturnQuarantineStore;
  clock: Clock;
}>;

export type ScanVanReturnsOutput = Readonly<{
  processable: readonly string[];
  quarantined: readonly QuarantinedReturn[];
  missingObjects: readonly string[];
  unlogged: readonly string[];
  /** Listado no prefixo e ilegível na hora de ler. */
  unreadable: readonly string[];
}>;

export type ScanVanReturnsError =
  | 'van-returns-unavailable'
  | 'van-status-unavailable'
  | 'van-quarantine-persist-failed';

const sha256OfBytes = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

type QuarantineWrites = Readonly<{
  record: readonly QuarantineObservation[];
  release: readonly string[];
}>;

/** A política de ESCRITA da varredura — o que a triagem manda gravar e o que manda soltar. */
const planQuarantineWrites = (
  triage: VanReturnTriage,
  observed: ReadonlyMap<string, string>,
  at: string,
): QuarantineWrites => {
  const record = triage.quarantined.map(
    (q): QuarantineObservation => ({
      key: q.key,
      reason: q.reason,
      observedSha256: observed.get(q.key) ?? '',
      ...(q.expectedSha256 !== undefined ? { expectedSha256: q.expectedSha256 } : {}),
      seenAt: at,
    }),
  );

  const release = triage.processable.map((p) => p.key);

  return { record, release };
};

/** A VARREDURA do prefixo de retorno. */
export const scanVanReturns =
  (deps: ScanVanReturnsDeps) =>
  async (): Promise<Result<ScanVanReturnsOutput, ScanVanReturnsError>> => {
    const returnKeys = await deps.storage.listReturns();
    if (!returnKeys.ok) return err('van-returns-unavailable');

    const statusKeys = await deps.storage.listStatus();
    if (!statusKeys.ok) return err('van-status-unavailable');

    const objects: ReturnObject[] = [];
    const unreadable: string[] = [];
    const observed = new Map<string, string>();

    for (const key of returnKeys.value) {
      const bytes = await deps.storage.getBytes(key);
      if (!bytes.ok) {
        unreadable.push(key);
        continue;
      }
      const sha256 = sha256OfBytes(bytes.value);
      observed.set(key, sha256);
      objects.push({ key, sha256 });
    }

    const receptions: VanStatus[] = [];
    for (const key of statusKeys.value) {
      const content = await deps.storage.getText(key);
      if (!content.ok) continue;
      const parsed = deps.statusReader.parse(key, content.value);
      if (!parsed.ok) continue;
      if (parsed.value.kind === 'reception') receptions.push(parsed.value);
    }

    const triage = triageVanReturns(objects, receptions);
    const writes = planQuarantineWrites(triage, observed, deps.clock.now().toISOString());

    const recorded = await deps.quarantine.record(writes.record);
    if (!recorded.ok) return err('van-quarantine-persist-failed');

    if (writes.release.length > 0) {
      const released = await deps.quarantine.release(
        writes.release,
        deps.clock.now().toISOString(),
      );
      if (!released.ok) return err('van-quarantine-persist-failed');
    }

    return ok({
      processable: triage.processable.map((p) => p.key),
      quarantined: triage.quarantined,
      missingObjects: triage.missingObjects,
      unlogged: triage.unlogged,
      unreadable,
    });
  };
