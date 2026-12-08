import type { AmendmentId, ContractId, DocumentId } from '../shared/ids.ts';
import type { UserRef } from '../../../../shared/kernel/user-ref.ts';
import type { NonZeroMoney } from '../../../../shared/kernel/non-zero-money.ts';
import type { PlainDate } from '../../../../shared/kernel/plain-date.ts';
import { immutable } from '../../../../shared/primitives/immutable.ts';

/**
 * Eixo de kind do aditivo — INDEPENDENTE do status (DO C§28: aninhamento, NÃO cross-product de 4
 * kinds × 3 status = 12 tipos).
 */
export type AmendmentVariant = Readonly<
  | { kind: 'Addition'; impactValue: NonZeroMoney }
  | { kind: 'Suppression'; impactValue: NonZeroMoney }
  | { kind: 'TermChange'; newEndDate: PlainDate }
  | { kind: 'Misc' }
>;

/** Campos comuns a todos os estados do agregado `Amendment`. */
type AmendmentCore = Readonly<{
  id: AmendmentId;
  contractId: ContractId;
  amendmentNumber: string;
  description: string;
  createdAt: Date;
}> &
  AmendmentVariant;

/** Estado 1: Pending sem documento anexado (estado inicial de todo aditivo). */
export type PendingWithoutDocumentAmendment = AmendmentCore &
  Readonly<{
    status: 'Pending';
    signedDocumentRef: null;
    homologatedAt: null;
    homologatedBy: null;
  }>;

/** Estado 2: Pending com documento anexado — única configuração que aceita homologação. */
export type PendingWithDocumentAmendment = AmendmentCore &
  Readonly<{
    status: 'Pending';
    signedDocumentRef: DocumentId;
    signedAt: Date;
    homologatedAt: null;
    homologatedBy: null;
  }>;

/** Estado 3: Homologated (terminal). */
export type HomologatedAmendment = AmendmentCore &
  Readonly<{
    status: 'Homologated';
    signedDocumentRef: DocumentId;
    signedAt: Date;
    homologatedAt: Date;
    homologatedBy: UserRef;
  }>;

/** Union discriminada do agregado `Amendment` (tipo público). */
export type Amendment =
  | PendingWithoutDocumentAmendment
  | PendingWithDocumentAmendment
  | HomologatedAmendment;

/** Status público — derivado da union (não declarado manualmente). */
export type AmendmentStatus = Amendment['status'];

/** Kind público — derivado da union (não declarado manualmente). */
export type AmendmentKind = Amendment['kind'];

/** Patch parcial aceito por `updateAmendment`. */
export type AmendmentUpdate = Readonly<Record<never, never>>;

/** Helper canônico de atualização (DO A§4 do master doc). */
export const updateAmendment = <T extends Amendment>(prev: T, patch: AmendmentUpdate): T =>
  immutable({ ...prev, ...patch }) as T;

type CreateAmendmentInputBase = Readonly<{
  id: AmendmentId;
  contractId: ContractId;
  amendmentNumber: string;
  description: string;
  createdAt: Date;
}>;

/**
 * Input de criação do aditivo — espelha `AmendmentVariant` em termos de invariantes de tipo:
 * Addition e Suppression exigem `NonZeroMoney` (rota γ, DO D§26).
 */
export type CreateAmendmentInput = CreateAmendmentInputBase &
  Readonly<
    | { kind: 'Addition'; impactValue: NonZeroMoney }
    | { kind: 'Suppression'; impactValue: NonZeroMoney }
    | { kind: 'TermChange'; newEndDate: PlainDate }
    | { kind: 'Misc' }
  >;
