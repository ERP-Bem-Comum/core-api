import { ok, err } from '#src/shared/primitives/result.ts';
import type { SupplierRepository } from '#src/modules/partners/domain/supplier/repository.ts';
import * as SupplierDocument from '#src/modules/partners/domain/supplier/supplier-document.ts';
import type { SupplierId } from '#src/modules/partners/domain/supplier/supplier-id.ts';
import type { Supplier } from '#src/modules/partners/domain/supplier/types.ts';
import type { InMemoryOutbox } from '#src/modules/partners/adapters/outbox/outbox.in-memory.ts';
import { supplierEventsToOutboxMessages } from '../mappers/supplier-outbox.mapper.ts';

export type InMemorySupplierStore = Readonly<{
  repository: SupplierRepository;
  clear: () => void;
}>;

/** Outbox in-memory injetado (para inspeção em testes). `append` é a única operação usada. */
type InjectableOutbox = Readonly<{ port: ReturnType<typeof InMemoryOutbox>['port'] }>;

const sameDocument = (s: Supplier, document: SupplierDocument.SupplierDocument): boolean =>
  SupplierDocument.toRaw(s.identity.document) === SupplierDocument.toRaw(document);

export const makeInMemorySupplierStore = (outbox?: InjectableOutbox): InMemorySupplierStore => {
  const map = new Map<SupplierId, Supplier>();

  const repository: SupplierRepository = {
    findById: async (id) => ok(map.get(id) ?? null),
    findByDocument: async (document) =>
      ok(map.values().find((s) => sameDocument(s, document)) ?? null),
    list: async () => ok([...map.values()]),
    save: async (supplier, events) => {
      for (const existing of map.values()) {
        if (sameDocument(existing, supplier.identity.document) && existing.id !== supplier.id) {
          return err('supplier-document-duplicate');
        }
      }
      map.set(supplier.id, supplier);

      if (outbox !== undefined) {
        const messages = supplierEventsToOutboxMessages(events, supplier);
        if (messages.length > 0) {
          const appended = await outbox.port.append(messages);
          if (!appended.ok) return err('supplier-repo-unavailable');
        }
      }
      return ok(undefined);
    },
  };

  return {
    repository,
    clear: () => {
      map.clear();
    },
  };
};
