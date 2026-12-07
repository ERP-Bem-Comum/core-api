import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type { ContractId } from '../../../domain/shared/ids.ts';
import type { Contract, ActiveContract } from '../../../domain/contract/types.ts';
import type {
  ContractRepository,
  ContractRepositoryError,
  ListContractsQuery,
} from '../../../domain/contract/repository.ts';
import type { OutboxPort } from '../../../application/ports/outbox.ts';
import type { ContractsModuleEvent } from '../../../application/ports/event-bus.ts';
import { InMemoryOutbox } from '../../outbox/outbox.in-memory.ts';
import {
  formatSequentialNumber,
  sequentialNumberSpellings,
} from '../../../domain/contract/sequential-number.ts';
import { Contract as ContractAgg } from '../../../domain/contract/contract.ts';
import * as PlainDate from '../../../../../shared/kernel/plain-date.ts';
import type { PlainDate as PlainDateType } from '../../../../../shared/kernel/plain-date.ts';

export type InMemoryContractRepositoryHandle = Readonly<{
  repo: ContractRepository;
  store: () => readonly Contract[];
  clear: () => void;
}>;

const matchesQuery = (c: Contract, query: ListContractsQuery): boolean => {
  if (query.status !== undefined && c.status !== query.status) return false;
  if (query.contractorId !== undefined && String(c.contractor.id) !== String(query.contractorId))
    return false;
  if (query.contractorType !== undefined && c.contractor.type !== query.contractorType)
    return false;
  if (query.search !== undefined && query.search.length > 0) {
    const term = query.search.toLowerCase();
    const haystack = `${c.title}\n${c.objective}\n${c.sequentialNumber}`.toLowerCase();
    if (!haystack.includes(term)) return false;
  }
  return true;
};

export const InMemoryContractRepository = (
  outbox: OutboxPort = InMemoryOutbox().port,
): InMemoryContractRepositoryHandle => {
  const map = new Map<ContractId, Contract>();
  const seqByYear = new Map<number, number>();

  const persist = async (
    contract: Contract,
    events: readonly ContractsModuleEvent[],
  ): Promise<Result<void, ContractRepositoryError>> => {
    const clash = map
      .values()
      .some((c) => c.id !== contract.id && c.sequentialNumber === contract.sequentialNumber);
    if (clash) return err('contract-repo-conflict');
    map.set(contract.id, contract);
    if (events.length > 0) {
      const r = await outbox.append(events);
      if (!r.ok) return err(r.error);
    }
    return ok(undefined);
  };

  const repo: ContractRepository = {
    findById: async (id) => ok(map.get(id) ?? null),
    findBySequentialNumber: async (sequentialNumber) =>
      ok(map.values().find((c) => c.sequentialNumber === sequentialNumber) ?? null),
    nextSequentialNumber: async (year) => {
      const taken = new Set(map.values().map((c) => c.sequentialNumber));
      let next = (seqByYear.get(year) ?? 0) + 1;
      while (sequentialNumberSpellings(next, year).some((s) => taken.has(s))) next += 1;
      seqByYear.set(year, next);
      return ok(formatSequentialNumber(next, year));
    },
    list: async () => ok([...map.values()]),
    listPaged: async (query) => {
      const filtered = [...map.values()]
        .filter((c) => matchesQuery(c, query))
        .sort((a, b) =>
          query.order === 'DESC'
            ? b.sequentialNumber.localeCompare(a.sequentialNumber)
            : a.sequentialNumber.localeCompare(b.sequentialNumber),
        );
      const offset = (query.page - 1) * query.limit;
      const items = filtered.slice(offset, offset + query.limit);
      return ok({ items, total: filtered.length });
    },
    create: async (contract: Contract, events: readonly ContractsModuleEvent[]) => {
      if (map.has(contract.id)) return err('contract-repo-duplicate');
      return persist(contract, events);
    },
    save: async (contract: Contract, events: readonly ContractsModuleEvent[]) => {
      if (!map.has(contract.id)) return err('contract-repo-not-found');
      return persist(contract, events);
    },

    findExpirable: async (cutoff: PlainDateType, limit: number) => {
      type ActiveFixed = ActiveContract &
        Readonly<{ currentPeriod: { kind: 'Fixed'; end: PlainDateType; start: PlainDateType } }>;

      const activeFixed: ActiveFixed[] = [];
      for (const c of map.values()) {
        if (c.status !== 'Active') continue;
        if (c.currentPeriod.kind !== 'Fixed') continue;
        if (!PlainDate.isBefore(c.currentPeriod.end, cutoff)) continue;
        const r = ContractAgg.parseActive(c);
        if (!r.ok) continue;
        activeFixed.push(r.value as ActiveFixed);
      }
      activeFixed.sort((a, b) => {
        const cmpEnd = PlainDate.compare(a.currentPeriod.end, b.currentPeriod.end);
        if (cmpEnd !== 0) return cmpEnd;
        return String(a.id).localeCompare(String(b.id));
      });
      return ok({
        contracts: activeFixed.slice(0, limit) as readonly ActiveContract[],
        unreadable: [],
      });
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
