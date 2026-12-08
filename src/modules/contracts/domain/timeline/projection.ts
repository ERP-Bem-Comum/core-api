import type { ContractId, AmendmentId } from '../shared/ids.ts';
import type { TimelineEntry, TimelineSourceEvent } from './types.ts';

const amendmentOfDoc = (
  e: Readonly<{ parentType: 'Contract' | 'Amendment'; parentId: ContractId | AmendmentId }>,
): AmendmentId | null => (e.parentType === 'Amendment' ? (e.parentId as AmendmentId) : null);

/** Mapeamento PURO evento de domínio → TimelineEntry. */
export const toTimelineEntry = (
  event: TimelineSourceEvent,
  eventId: string,
  contractId: ContractId,
): TimelineEntry => {
  const base = { eventId, contractId, kind: event.type, occurredAt: event.occurredAt } as const;

  switch (event.type) {
    case 'ContractCreated':
    case 'ContractActivated':
    case 'ContractCancelled':
    case 'ContractEnded':
      return { ...base, actor: null, subjectAmendmentId: null };
    case 'ContractStateUpdated':
      return { ...base, actor: null, subjectAmendmentId: event.amendmentId };
    case 'AmendmentCreated':
    case 'AmendmentDocumentAttached':
      return { ...base, actor: null, subjectAmendmentId: event.amendmentId };
    case 'AmendmentHomologated':
      return { ...base, actor: event.homologatedBy, subjectAmendmentId: event.amendmentId };
    case 'ContractDocumentAttached':
      return { ...base, actor: event.uploadedBy, subjectAmendmentId: amendmentOfDoc(event) };
    case 'ContractDocumentDeleted':
      return { ...base, actor: event.deletedBy, subjectAmendmentId: amendmentOfDoc(event) };
    case 'ContractDocumentSuperseded':
      return { ...base, actor: event.supersededBy, subjectAmendmentId: amendmentOfDoc(event) };
  }
};
