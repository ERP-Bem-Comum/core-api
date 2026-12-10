import type { ContractStatus } from './types.ts';
import type { Money } from '../../../../shared/kernel/money.ts';
import type { PlainDate } from '../../../../shared/kernel/plain-date.ts';
import type { AmendmentId } from '../shared/ids.ts';

export type ContractSequentialNumberRequired = Readonly<{
  tag: 'ContractSequentialNumberRequired';
}>;

export type ContractSequentialNumberInvalidFormat = Readonly<{
  tag: 'ContractSequentialNumberInvalidFormat';
  attempted: string;
}>;

export type ContractTitleRequired = Readonly<{ tag: 'ContractTitleRequired' }>;

export type ContractObjectiveRequired = Readonly<{ tag: 'ContractObjectiveRequired' }>;

export type ContractInvalidSignedAt = Readonly<{ tag: 'ContractInvalidSignedAt' }>;

export type ContractOriginalValueZero = Readonly<{ tag: 'ContractOriginalValueZero' }>;

export type ContractClassificationInvalid = Readonly<{
  tag: 'ContractClassificationInvalid';
  attempted: string;
}>;

export type ContractInvalidEventDate = Readonly<{ tag: 'ContractInvalidEventDate' }>;

export type ContractNotActive = Readonly<{
  tag: 'ContractNotActive';
  currentStatus: ContractStatus;
}>;

export type ContractNotPending = Readonly<{
  tag: 'ContractNotPending';
  currentStatus: ContractStatus;
}>;

export type ContractCannotExpireYet = Readonly<{
  tag: 'ContractCannotExpireYet';
  currentEnd: PlainDate;
  attemptedAt: PlainDate;
}>;

export type ContractCannotExpireIndefinitePeriod = Readonly<{
  tag: 'ContractCannotExpireIndefinitePeriod';
}>;

export type ContractCannotExtendIndefinitePeriod = Readonly<{
  tag: 'ContractCannotExtendIndefinitePeriod';
}>;

export type ContractValueWouldGoNegative = Readonly<{
  tag: 'ContractValueWouldGoNegative';
  currentValue: Money;
  attemptedDecrease: Money;
}>;

export type ContractValueWouldExceedSafeInteger = Readonly<{
  tag: 'ContractValueWouldExceedSafeInteger';
  currentValue: Money;
  attemptedIncrease: Money;
}>;

export type ContractPeriodExtensionNotAfterCurrentEnd = Readonly<{
  tag: 'ContractPeriodExtensionNotAfterCurrentEnd';
  currentEnd: PlainDate;
  attemptedEnd: PlainDate;
}>;

export type ContractAmendmentAlreadyApplied = Readonly<{
  tag: 'ContractAmendmentAlreadyApplied';
  amendmentId: AmendmentId;
}>;

export type ContractError =
  | ContractSequentialNumberRequired
  | ContractSequentialNumberInvalidFormat
  | ContractTitleRequired
  | ContractObjectiveRequired
  | ContractInvalidSignedAt
  | ContractOriginalValueZero
  | ContractClassificationInvalid
  | ContractInvalidEventDate
  | ContractNotActive
  | ContractNotPending
  | ContractCannotExpireYet
  | ContractCannotExpireIndefinitePeriod
  | ContractCannotExtendIndefinitePeriod
  | ContractValueWouldGoNegative
  | ContractValueWouldExceedSafeInteger
  | ContractPeriodExtensionNotAfterCurrentEnd
  | ContractAmendmentAlreadyApplied;

export const contractSequentialNumberRequired = (): ContractSequentialNumberRequired => ({
  tag: 'ContractSequentialNumberRequired',
});

export const contractSequentialNumberInvalidFormat = (
  attempted: string,
): ContractSequentialNumberInvalidFormat => ({
  tag: 'ContractSequentialNumberInvalidFormat',
  attempted,
});

export const contractTitleRequired = (): ContractTitleRequired => ({
  tag: 'ContractTitleRequired',
});

export const contractObjectiveRequired = (): ContractObjectiveRequired => ({
  tag: 'ContractObjectiveRequired',
});

export const contractInvalidSignedAt = (): ContractInvalidSignedAt => ({
  tag: 'ContractInvalidSignedAt',
});

export const contractOriginalValueZero = (): ContractOriginalValueZero => ({
  tag: 'ContractOriginalValueZero',
});

export const contractClassificationInvalid = (
  attempted: string,
): ContractClassificationInvalid => ({
  tag: 'ContractClassificationInvalid',
  attempted,
});

export const contractInvalidEventDate = (): ContractInvalidEventDate => ({
  tag: 'ContractInvalidEventDate',
});

export const contractNotActive = (currentStatus: ContractStatus): ContractNotActive => ({
  tag: 'ContractNotActive',
  currentStatus,
});

export const contractNotPending = (currentStatus: ContractStatus): ContractNotPending => ({
  tag: 'ContractNotPending',
  currentStatus,
});

export const contractCannotExpireYet = (
  currentEnd: PlainDate,
  attemptedAt: PlainDate,
): ContractCannotExpireYet => ({
  tag: 'ContractCannotExpireYet',
  currentEnd,
  attemptedAt,
});

export const contractCannotExpireIndefinitePeriod = (): ContractCannotExpireIndefinitePeriod => ({
  tag: 'ContractCannotExpireIndefinitePeriod',
});

export const contractCannotExtendIndefinitePeriod = (): ContractCannotExtendIndefinitePeriod => ({
  tag: 'ContractCannotExtendIndefinitePeriod',
});

export const contractValueWouldGoNegative = (
  currentValue: Money,
  attemptedDecrease: Money,
): ContractValueWouldGoNegative => ({
  tag: 'ContractValueWouldGoNegative',
  currentValue,
  attemptedDecrease,
});

export const contractValueWouldExceedSafeInteger = (
  currentValue: Money,
  attemptedIncrease: Money,
): ContractValueWouldExceedSafeInteger => ({
  tag: 'ContractValueWouldExceedSafeInteger',
  currentValue,
  attemptedIncrease,
});

export const contractPeriodExtensionNotAfterCurrentEnd = (
  currentEnd: PlainDate,
  attemptedEnd: PlainDate,
): ContractPeriodExtensionNotAfterCurrentEnd => ({
  tag: 'ContractPeriodExtensionNotAfterCurrentEnd',
  currentEnd,
  attemptedEnd,
});

export const contractAmendmentAlreadyApplied = (
  amendmentId: AmendmentId,
): ContractAmendmentAlreadyApplied => ({
  tag: 'ContractAmendmentAlreadyApplied',
  amendmentId,
});
