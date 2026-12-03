import type { DocumentStatus } from './types.ts';

export const isApprovedForRemittance = (status: DocumentStatus): boolean => status === 'Approved';

export const isTransmittedToVan = (status: DocumentStatus): boolean => status === 'Transmitted';
