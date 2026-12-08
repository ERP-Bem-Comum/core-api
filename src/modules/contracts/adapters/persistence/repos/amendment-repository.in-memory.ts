import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type { AmendmentId } from '../../../domain/shared/ids.ts';
import type { Amendment } from '../../../domain/amendment/types.ts';
import type {
  AmendmentRepository,
  AmendmentRepositoryError,
} from '../../../domain/amendment/repository.ts';
import type { ContractId } from '../../../domain/shared/ids.ts';
import type { OutboxPort } from '../../../application/ports/outbox.ts';
import type { ContractsModuleEvent } from '../../../application/ports/event-bus.ts';
import { InMemoryOutbox } from '../../outbox/outbox.in-memory.ts';
import { formatAmendmentNumber } from '../../../domain/amendment/amendment-number.ts';

export type InMemoryAmendmentRepositoryHandle = Readonly<{
  repo: AmendmentRepository;
  store: () => readonly Amendment[];
  clear: () => void;
}>;

export const InMemoryAmendmentRepository = (
  outbox: OutboxPort = InMemoryOutbox().port,
): InMemoryAmendmentRepositoryHandle => {
  const map = new Map<AmendmentId, Amendment>();
  const seqByContract = new Map<ContractId, number>();

  const persist = async (
    amendment: Amendment,
    events: readonly ContractsModuleEvent[],
  ): Promise<Result<void, AmendmentRepositoryError>> => {
    map.set(amendment.id, amendment);
    if (events.length > 0) {
      const r = await outbox.append(events);
      if (!r.ok) return err(r.error);
    }
    return ok(undefined);
  };

  const repo: AmendmentRepository = {
    findById: async (id) => ok(map.get(id) ?? null),
    nextAmendmentNumber: async (contractId, year) => {
      const next = (seqByContract.get(contractId) ?? 0) + 1;
      seqByContract.set(contractId, next);
      return ok(formatAmendmentNumber(next, year));
    },
    findByContractId: async (contractId) => {
      const matches = [...map.values()].filter((a) => a.contractId === contractId);
      matches.sort((a, b) => a.amendmentNumber.localeCompare(b.amendmentNumber));
      return ok(matches);
    },
    create: async (amendment: Amendment, events: readonly ContractsModuleEvent[]) => {
      if (map.has(amendment.id)) return err('amendment-repo-duplicate');
      return persist(amendment, events);
    },
    save: async (amendment: Amendment, events: readonly ContractsModuleEvent[]) => {
      if (!map.has(amendment.id)) return err('amendment-repo-not-found');
      return persist(amendment, events);
    },
  };

  return {
    repo,
    store: () => [...map.values()],
    clear: () => {
      map.clear();
    },
  };
};
