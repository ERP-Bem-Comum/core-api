import type { OccupationAreaError } from './occupation-area.ts';
import type { EmploymentRelationshipError } from './employment-relationship.ts';
import type { GenderIdentityError } from './gender-identity.ts';
import type { RaceError } from './race.ts';
import type { FoodCategoryError } from './food-category.ts';
import type { EducationError } from './education.ts';
import type { DisableReasonError } from './disable-reason.ts';
import type { PaymentTargetError } from '../shared/payment-target.ts';
import type { SexError } from './sex.ts';
import type { MaritalStatusError } from './civil-status.ts';
import type { TerritoryError } from './territory.ts';
import type { PwdError } from './pwd.ts';

export type CollaboratorError =
  | 'collaborator-name-required'
  | 'collaborator-email-required'
  | 'collaborator-email-invalid'
  | 'collaborator-role-required'
  | 'invalid-cpf'
  | 'collaborator-already-complete'
  | 'collaborator-already-inactive'
  | 'collaborator-already-active'
  | 'collaborator-inactive-requires-disable-reason'
  | 'collaborator-children-inconsistent'
  | 'gender-identity-description-requires-other'
  | 'collaborator-territory-removal-forbidden'
  | 'collaborator-personal-data-immutable'
  | 'collaborator-rg-too-long'
  | 'collaborator-gender-identity-description-too-long'
  | 'collaborator-date-of-birth-invalid'
  | 'collaborator-date-of-birth-in-future'
  | PaymentTargetError
  | SexError
  | MaritalStatusError
  | TerritoryError
  | PwdError
  | OccupationAreaError
  | EmploymentRelationshipError
  | GenderIdentityError
  | RaceError
  | FoodCategoryError
  | EducationError
  | DisableReasonError;
