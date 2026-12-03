import type { DocumentId } from '../shared/document-id.ts';
import type { ContractId } from '../shared/contract-id.ts';
import type { AmendmentId } from '../shared/amendment-id.ts';
import type { BucketName, StorageKey } from '../../application/ports/document-storage.types.ts';
import type { UserRef } from '../../../../shared/kernel/user-ref.ts';

export type DocumentCategory =
  | 'signed_contract'
  | 'signed_amendment'
  | 'signed_termination'
  | 'opinion'
  | 'certificate'
  | 'justification'
  | 'technical_attachment'
  | 'publication'
  | 'other';

type ContractDocumentCore = Readonly<{
  id: DocumentId;
  parentType: 'Contract' | 'Amendment';
  parentId: ContractId | AmendmentId;
  categoria: DocumentCategory;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  hashSha256: string;
  bucket: BucketName;
  storageKey: StorageKey;
  signedElectronically: boolean;
  version: number;
  uploadedAt: Date;
  uploadedBy: UserRef;
  retentionUntil: Date | null;
}>;

/**
 * Refined type: documento ativo.
 */
export type ActiveContractDocument = ContractDocumentCore & Readonly<{ status: 'Active' }>;

/**
 * Refined type: documento excluído logicamente (RN-11).
 *
 * Entregue em `CTR-DOCUMENT-LIFECYCLE-DELETE`. `deletedAt`, `deletedBy` e
 * `deletedReason` são obrigatórios neste subtipo (DO C§29 — optional-as-state
 * vira propriedade do refined type).
 */
export type LogicallyDeletedContractDocument = ContractDocumentCore &
  Readonly<{
    status: 'LogicallyDeleted';
    deletedAt: Date;
    deletedBy: UserRef;
    deletedReason: string;
  }>;

/**
 * Refined type: documento substituido por nova versao (RN-AS-02).
 *
 * Entregue em `CTR-DOCUMENT-LIFECYCLE-SUBSTITUTE`. `supersededByDocumentId`
 * aponta para o documento substituto (nova versao).
 */
export type SupersededContractDocument = ContractDocumentCore &
  Readonly<{
    status: 'Superseded';
    supersededAt: Date;
    supersededBy: UserRef;
    supersededByDocumentId: DocumentId;
  }>;

/**
 * Union discriminado do agregado ContractDocument.
 */
export type ContractDocument =
  | ActiveContractDocument
  | LogicallyDeletedContractDocument
  | SupersededContractDocument;

export type ContractDocumentStatus = ContractDocument['status'];

export type CreateContractDocumentInput = Readonly<{
  id: DocumentId;
  parentType: 'Contract' | 'Amendment';
  parentId: ContractId | AmendmentId;
  categoria: DocumentCategory;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  hashSha256: string;
  bucket: BucketName;
  storageKey: StorageKey;
  signedElectronically: boolean;
  version: number;
  uploadedAt: Date;
  uploadedBy: UserRef;
  retentionUntil: Date | null;
}>;
