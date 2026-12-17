import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { immutable } from '#src/shared/primitives/immutable.ts';
import type { DocumentId } from '#src/modules/financial/domain/shared/document-id.ts';
import type { Document } from '#src/modules/financial/domain/document/types.ts';
import type {
  DocumentListFilter,
  DocumentListItem,
  Page,
} from '#src/modules/financial/domain/document/query.ts';
import type {
  DocumentCreateError,
  DocumentRepository,
  LoadedDocument,
  StoredDocument,
  DocumentRepositoryError,
} from '#src/modules/financial/domain/document/repository.ts';
import type { FinancialTimelineEntry } from '#src/modules/financial/domain/timeline/types.ts';
import type { DocumentEvent } from '#src/modules/financial/domain/document/events.ts';
import {
  findDuplicate,
  identityReservationsOf,
} from '#src/modules/financial/domain/document/document-identity.ts';
import type { SupplierViewStore } from '#src/modules/financial/application/ports/supplier-view-store.ts';
import type { FinancialOutbox } from '#src/modules/financial/application/ports/outbox.ts';
import { createInMemoryOutbox } from '#src/modules/financial/adapters/outbox/outbox.in-memory.ts';
import type { TimelineStore } from './timeline-repository.in-memory.ts';
import { inDateWindow } from './in-date-window.ts';

const enrichWithSupplierView = async (
  items: readonly DocumentListItem[],
  store: SupplierViewStore | undefined,
): Promise<DocumentListItem[]> => {
  if (store === undefined) return [...items];
  return Promise.all(
    items.map(async (item) => {
      if (item.supplierRef === null) return item;
      const view = await store.get(item.supplierRef);
      if (!view.ok || view.value === null) return item;
      return { ...item, supplierName: view.value.name, supplierDocument: view.value.document };
    }),
  );
};

const matchesFilter = (doc: Document, f: DocumentListFilter): boolean => {
  if (f.status !== undefined && doc.status !== f.status) return false;
  if (f.types === undefined && f.type !== undefined && doc.type !== f.type) return false;
  if (f.supplierRefs === undefined && f.supplierRef !== undefined) {
    if (doc.supplier === null || String(doc.supplier) !== f.supplierRef) return false;
  }
  if (!inDateWindow(doc.dueDate, f.dueFrom, f.dueTo)) return false;
  if (!inDateWindow(doc.issueDate, f.issuedFrom, f.issuedTo)) return false;
  if (f.q !== undefined) {
    const needle = f.q.toUpperCase();
    if (!(doc.documentNumber ?? '').toUpperCase().includes(needle)) return false;
  }
  if (f.supplierRefs !== undefined) {
    if (doc.supplier === null || !f.supplierRefs.includes(String(doc.supplier))) return false;
  }
  if (f.types !== undefined) {
    if (doc.type === null || !f.types.includes(doc.type)) return false;
  }
  if (f.contractRef !== undefined) {
    if (doc.contractRef === null || String(doc.contractRef) !== f.contractRef) return false;
  }
  if (f.programRef !== undefined) {
    if (doc.programRef === null || String(doc.programRef) !== f.programRef) return false;
  }
  if (f.valorMin !== undefined || f.valorMax !== undefined) {
    const net = 'netValue' in doc ? doc.netValue.cents : null;
    if (net === null) return false;
    if (f.valorMin !== undefined && net < f.valorMin) return false;
    if (f.valorMax !== undefined && net > f.valorMax) return false;
  }
  return true;
};

const toListItem = (entry: StoreEntry): DocumentListItem => ({
  id: entry.aggregate.document.id,
  status: entry.aggregate.document.status,
  documentNumber: entry.aggregate.document.documentNumber ?? null,
  type: entry.aggregate.document.type ?? null,
  supplierRef:
    entry.aggregate.document.supplier === null ? null : String(entry.aggregate.document.supplier),
  series: entry.aggregate.document.series,
  grossValue: entry.aggregate.document.grossValue,
  paymentMethod: entry.aggregate.document.paymentMethod,
  contractRef:
    entry.aggregate.document.contractRef === null
      ? null
      : String(entry.aggregate.document.contractRef),
  netValue: entry.aggregate.document.status === 'Draft' ? null : entry.aggregate.document.netValue,
  dueDate: entry.aggregate.document.dueDate ?? null,
  issueDate: entry.aggregate.document.issueDate ?? null,
  version: entry.version,
  supplierName: null,
  supplierDocument: null,
});

export type StoreEntry = Readonly<{
  aggregate: StoredDocument;
  version: number;
  submittedVersion: number | null;
}>;

export type DocumentStore = Map<string, StoreEntry>;

export const createInMemoryDocumentRepository = (
  timelineStore?: TimelineStore,
  supplierViewStore?: SupplierViewStore,
  outbox: FinancialOutbox = createInMemoryOutbox().port,
  store: DocumentStore = new Map<string, StoreEntry>(),
): DocumentRepository => {
  const write = async (
    entry: StoreEntry,
    timelineEntries: readonly FinancialTimelineEntry[],
    events: readonly DocumentEvent[],
  ): Promise<Result<void, DocumentRepositoryError>> => {
    const { document } = entry.aggregate;
    const occupiesIdentity = identityReservationsOf(document).length > 0;
    const duplicate = occupiesIdentity
      ? findDuplicate(
          document,
          [...store.values()].map((stored) => stored.aggregate.document),
        )
      : null;
    if (duplicate !== null) return err(duplicate.error);

    if (events.length > 0) {
      const appended = await outbox.append(events);
      if (!appended.ok) return err('document-repository-failure');
    }

    store.set(document.id, entry);
    if (timelineStore !== undefined) {
      for (const timelineEntry of timelineEntries) {
        const key = timelineEntry.documentId as unknown as string;
        timelineStore.getOrInsert(key, []).push(timelineEntry);
      }
    }
    return ok(undefined);
  };

  return immutable<DocumentRepository>({
    create: async (
      aggregate: StoredDocument,
      timelineEntries: readonly FinancialTimelineEntry[],
      events: readonly DocumentEvent[] = [],
    ): Promise<Result<void, DocumentCreateError>> =>
      store.has(aggregate.document.id)
        ? err('document-already-exists')
        : write({ aggregate, version: 0, submittedVersion: null }, timelineEntries, events),
    save: async (
      aggregate: StoredDocument,
      timelineEntries: readonly FinancialTimelineEntry[],
      expectedVersion: number,
      events: readonly DocumentEvent[] = [],
    ): Promise<Result<void, DocumentRepositoryError>> => {
      const existing = store.get(aggregate.document.id);
      if (existing?.version !== expectedVersion) return err('document-version-conflict');

      const version = expectedVersion + 1;
      const submitsDraft =
        existing.aggregate.document.status === 'Draft' && aggregate.document.status !== 'Draft';
      const submittedVersion = submitsDraft ? version : existing.submittedVersion;
      return write({ aggregate, version, submittedVersion }, timelineEntries, events);
    },
    findById: async (id: DocumentId): Promise<Result<LoadedDocument, DocumentRepositoryError>> => {
      const entry = store.get(id);
      return Promise.resolve(
        entry !== undefined
          ? ok({
              ...entry.aggregate,
              version: entry.version,
              submittedVersion: entry.submittedVersion,
            })
          : err('document-not-found'),
      );
    },
    delete: async (
      id: DocumentId,
      expectedVersion: number,
      events?: readonly DocumentEvent[],
    ): Promise<Result<void, DocumentRepositoryError>> => {
      const entry = store.get(id);
      if (entry?.version !== expectedVersion) {
        return err('document-version-conflict');
      }
      if (events !== undefined && events.length > 0) {
        const appended = await outbox.append(events);
        if (!appended.ok) return err('document-repository-failure');
      }
      store.delete(id);
      if (timelineStore !== undefined) {
        timelineStore.delete(id as unknown as string);
      }
      return Promise.resolve(ok(undefined));
    },
    findPaged: async (
      filter: DocumentListFilter,
      page: number,
      pageSize: number,
    ): Promise<Result<Page<DocumentListItem>, DocumentRepositoryError>> => {
      const matched = [...store.values()].filter((e) =>
        matchesFilter(e.aggregate.document, filter),
      );

      const sortKey = filter.sort ?? 'dueDate';
      const orderMul = filter.order === 'desc' ? -1 : 1;
      const primaryOf = (d: Document): number | null =>
        sortKey === 'netValue'
          ? 'netValue' in d
            ? d.netValue.cents
            : null
          : d.dueDate === null
            ? null
            : d.dueDate.getTime();
      const sorted = [...matched].sort((a, b) => {
        const pa = primaryOf(a.aggregate.document);
        const pb = primaryOf(b.aggregate.document);
        const c = pa === null && pb === null ? 0 : pa === null ? -1 : pb === null ? 1 : pa - pb;
        if (c !== 0) return c * orderMul;
        const idA = a.aggregate.document.id;
        const idB = b.aggregate.document.id;
        return idA < idB ? -1 : idA > idB ? 1 : 0;
      });

      const start = (page - 1) * pageSize;
      const base = sorted.slice(start, start + pageSize).map(toListItem);
      const items = await enrichWithSupplierView(base, supplierViewStore);
      return ok({ items, page, pageSize, total: matched.length });
    },
  });
};
