import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { isUuidV4 } from '#src/shared/utils/id.ts';
import type { Brand } from '#src/shared/primitives/brand.ts';

export type SupplierRef = Brand<string, 'SupplierRef'>;
export type FinancierRef = Brand<string, 'FinancierRef'>;
export type CollaboratorRef = Brand<string, 'CollaboratorRef'>;
export type PartnerRefError = 'partner-ref-invalid';

const rehydrateAs = <B>(raw: string): Result<B, PartnerRefError> =>
  isUuidV4(raw) ? ok(raw as B) : err('partner-ref-invalid');

export const SupplierRef = {
  rehydrate: (raw: string): Result<SupplierRef, PartnerRefError> => rehydrateAs<SupplierRef>(raw),
} as const;

export const FinancierRef = {
  rehydrate: (raw: string): Result<FinancierRef, PartnerRefError> => rehydrateAs<FinancierRef>(raw),
} as const;

export const CollaboratorRef = {
  rehydrate: (raw: string): Result<CollaboratorRef, PartnerRefError> =>
    rehydrateAs<CollaboratorRef>(raw),
} as const;
