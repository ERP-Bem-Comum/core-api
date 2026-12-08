import type { AmendmentStatus } from './types.ts';

export type AmendmentNumberRequired = Readonly<{ tag: 'AmendmentNumberRequired' }>;

export type AmendmentDescriptionRequired = Readonly<{ tag: 'AmendmentDescriptionRequired' }>;

export type AmendmentInvalidCreatedAt = Readonly<{ tag: 'AmendmentInvalidCreatedAt' }>;

export type AmendmentInvalidNewEndDate = Readonly<{ tag: 'AmendmentInvalidNewEndDate' }>;

export type AmendmentImpactValueZero = Readonly<{ tag: 'AmendmentImpactValueZero' }>;

export type AmendmentInvalidEventDate = Readonly<{ tag: 'AmendmentInvalidEventDate' }>;

export type AmendmentNotPending = Readonly<{
  tag: 'AmendmentNotPending';
  currentStatus: AmendmentStatus;
}>;

export type AmendmentDocumentAlreadyAttached = Readonly<{
  tag: 'AmendmentDocumentAlreadyAttached';
}>;

export type AmendmentWithoutSignedDocument = Readonly<{ tag: 'AmendmentWithoutSignedDocument' }>;

export type AmendmentError =
  | AmendmentNumberRequired
  | AmendmentDescriptionRequired
  | AmendmentInvalidCreatedAt
  | AmendmentInvalidNewEndDate
  | AmendmentImpactValueZero
  | AmendmentInvalidEventDate
  | AmendmentNotPending
  | AmendmentDocumentAlreadyAttached
  | AmendmentWithoutSignedDocument;

export const amendmentNumberRequired = (): AmendmentNumberRequired => ({
  tag: 'AmendmentNumberRequired',
});

export const amendmentDescriptionRequired = (): AmendmentDescriptionRequired => ({
  tag: 'AmendmentDescriptionRequired',
});

export const amendmentInvalidCreatedAt = (): AmendmentInvalidCreatedAt => ({
  tag: 'AmendmentInvalidCreatedAt',
});

export const amendmentInvalidNewEndDate = (): AmendmentInvalidNewEndDate => ({
  tag: 'AmendmentInvalidNewEndDate',
});

export const amendmentImpactValueZero = (): AmendmentImpactValueZero => ({
  tag: 'AmendmentImpactValueZero',
});

export const amendmentInvalidEventDate = (): AmendmentInvalidEventDate => ({
  tag: 'AmendmentInvalidEventDate',
});

export const amendmentNotPending = (currentStatus: AmendmentStatus): AmendmentNotPending => ({
  tag: 'AmendmentNotPending',
  currentStatus,
});

export const amendmentDocumentAlreadyAttached = (): AmendmentDocumentAlreadyAttached => ({
  tag: 'AmendmentDocumentAlreadyAttached',
});

export const amendmentWithoutSignedDocument = (): AmendmentWithoutSignedDocument => ({
  tag: 'AmendmentWithoutSignedDocument',
});
