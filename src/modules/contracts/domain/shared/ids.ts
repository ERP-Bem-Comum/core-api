export type { ContractId, ContractIdError } from './contract-id.ts';
export type { AmendmentId, AmendmentIdError } from './amendment-id.ts';
export type { DocumentId, DocumentIdError } from './document-id.ts';

export { generate as contractIdGenerate, rehydrate as contractIdRehydrate } from './contract-id.ts';

export {
  generate as amendmentIdGenerate,
  rehydrate as amendmentIdRehydrate,
} from './amendment-id.ts';

export { generate as documentIdGenerate, rehydrate as documentIdRehydrate } from './document-id.ts';
