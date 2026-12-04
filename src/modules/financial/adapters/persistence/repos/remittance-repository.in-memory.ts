import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type { Remittance } from '../../../domain/remittance/types.ts';
import type { RemittanceId } from '../../../domain/remittance/remittance-id.ts';
import { holdsPayables } from '../../../domain/remittance/remittance.ts';
import type { DocumentStatus } from '../../../domain/document/types.ts';
import type {
  HeldPayable,
  RemittanceRepository,
  RemittanceRepositoryError,
  RemittanceSaveError,
  RemittanceSaveEvent,
} from '../../../application/ports/remittance-repository.ts';
import type { FinancialTimelineEntry } from '../../../domain/timeline/types.ts';
import type { TimelineStore } from './timeline-repository.in-memory.ts';

export const createInMemoryRemittanceRepository = (
  seed: Readonly<{
    payableStatuses?: Readonly<Record<string, DocumentStatus>>;
    timeline?: TimelineStore;
  }> = {},
): RemittanceRepository &
  Readonly<{
    published: () => readonly RemittanceSaveEvent[];
    payableStatus: (payableId: string) => DocumentStatus | undefined;
    setPayableStatus: (payableId: string, status: DocumentStatus) => void;
  }> => {
  const remittances = new Map<string, Remittance>();
  const published: RemittanceSaveEvent[] = [];
  const payableStatuses = new Map<string, DocumentStatus>(
    Object.entries(seed.payableStatuses ?? {}),
  );

  const repo: RemittanceRepository &
    Readonly<{
      published: () => readonly RemittanceSaveEvent[];
      payableStatus: (payableId: string) => DocumentStatus | undefined;
      setPayableStatus: (payableId: string, status: DocumentStatus) => void;
    }> = {
    saveAll: async (
      toSave: readonly Remittance[],
      events: readonly RemittanceSaveEvent[] = [],
      timeline: readonly FinancialTimelineEntry[] = [],
    ): Promise<Result<void, RemittanceSaveError>> => {
      const creating = toSave.filter((r) => !remittances.has(r.id));
      const updating = toSave.filter((r) => remittances.has(r.id));

      const creatingPayableIds = creating.flatMap((r) => r.payables.map((p) => p.payableId));
      const mine = new Set(creatingPayableIds);

      if (creating.length > 0) {
        for (const other of remittances.values()) {
          if (!holdsPayables(other)) continue;
          if (other.payables.some((p) => mine.has(p.payableId))) {
            return Promise.resolve(err('remittance-payables-already-held'));
          }
        }

        if (mine.size !== creatingPayableIds.length) {
          return Promise.resolve(err('remittance-payable-not-approved'));
        }
      }

      if (creatingPayableIds.some((id) => payableStatuses.get(id) !== 'Approved')) {
        return Promise.resolve(err('remittance-payable-not-approved'));
      }

      for (const payableId of creatingPayableIds) {
        payableStatuses.set(payableId, 'Transmitted');
      }

      for (const remittance of updating) {
        if (remittance.status !== 'Discarded') continue;
        for (const { payableId } of remittance.payables) {
          if (payableStatuses.get(payableId) === 'Transmitted') {
            payableStatuses.set(payableId, 'Approved');
          }
        }
      }

      for (const remittance of toSave) {
        remittances.set(remittance.id, remittance);
      }
      published.push(...events);
      if (seed.timeline !== undefined) {
        for (const entry of timeline) {
          const key = String(entry.documentId);
          seed.timeline.set(key, [...(seed.timeline.get(key) ?? []), entry]);
        }
      }
      return Promise.resolve(ok(undefined));
    },

    save: async (
      remittance: Remittance,
      events: readonly RemittanceSaveEvent[] = [],
    ): Promise<Result<void, RemittanceSaveError>> => repo.saveAll([remittance], events, []),

    published: () => [...published],

    payableStatus: (payableId: string) => payableStatuses.get(payableId),

    setPayableStatus: (payableId: string, status: DocumentStatus) => {
      payableStatuses.set(payableId, status);
    },

    findById: async (
      id: RemittanceId,
    ): Promise<Result<Remittance | null, RemittanceRepositoryError>> =>
      Promise.resolve(ok(remittances.get(id) ?? null)),

    findByFileName: async (
      fileName: string,
    ): Promise<Result<Remittance | null, RemittanceRepositoryError>> =>
      Promise.resolve(ok(remittances.values().find((r) => r.fileName === fileName) ?? null)),

    findHeldPayables: async (
      payableIds: readonly string[],
    ): Promise<Result<readonly HeldPayable[], RemittanceRepositoryError>> => {
      const wanted = new Set(payableIds);
      const held: HeldPayable[] = [];

      for (const remittance of remittances.values()) {
        if (!holdsPayables(remittance)) continue;
        for (const { payableId } of remittance.payables) {
          if (wanted.has(payableId)) {
            held.push({ payableId, remittanceId: remittance.id, nsa: remittance.nsa });
          }
        }
      }

      return Promise.resolve(ok(held.sort((a, b) => a.payableId.localeCompare(b.payableId))));
    },

    listByStatus: async (
      status: Remittance['status'],
    ): Promise<Result<readonly Remittance[], RemittanceRepositoryError>> =>
      Promise.resolve(ok([...remittances.values()].filter((r) => r.status === status))),

    listPaged: async (
      pagination: Readonly<{ limit: number; offset: number }>,
    ): Promise<
      Result<Readonly<{ items: readonly Remittance[]; total: number }>, RemittanceRepositoryError>
    > => {
      const ordered = [...remittances.values()].sort((a, b) => {
        if (a.generatedAt !== b.generatedAt) return a.generatedAt < b.generatedAt ? 1 : -1;
        return a.id < b.id ? 1 : -1;
      });
      const items = ordered.slice(pagination.offset, pagination.offset + pagination.limit);
      return Promise.resolve(ok({ items, total: ordered.length }));
    },
  };

  return repo;
};
