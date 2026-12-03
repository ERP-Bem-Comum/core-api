import type { Cpf } from '#src/shared/kernel/cpf.ts';
import type { CollaboratorId } from './collaborator-id.ts';
import type { OccupationArea } from './occupation-area.ts';
import type { EmploymentRelationship } from './employment-relationship.ts';
import type { GenderIdentity } from './gender-identity.ts';
import type { Race } from './race.ts';
import type { FoodCategory } from './food-category.ts';
import type { Education } from './education.ts';
import type { DisableReason } from './disable-reason.ts';
import type {
  BankAccount,
  PixKey,
  BankAccountInput,
  PixKeyInput,
} from '../shared/payment-target.ts';
import type { Sex } from './sex.ts';
import type { MaritalStatus } from './civil-status.ts';
import type { Territory, TerritoryInput } from './territory.ts';
import type { Pwd, PwdInput } from './pwd.ts';

export type RegistrationStatus = 'PreRegistration' | 'Complete';

type PersonalFields = Readonly<{
  rg: string | null;
  dateOfBirth: Date | null;
  genderIdentity: GenderIdentity | null;
  genderIdentityDescription: string | null;
  race: Race | null;
  education: Education | null;
  foodCategory: FoodCategory | null;
  foodCategoryDescription: string | null;
  completeAddress: string | null;
  telephone: string | null;
  emergencyContactName: string | null;
  emergencyContactTelephone: string | null;
  allergies: string | null;
  biography: string | null;
  experienceInThePublicSector: boolean | null;
  sex: Sex | null;
  maritalStatus: MaritalStatus | null;
  hasChildren: boolean | null;
  childrenCount: number | null;
  childrenAges: readonly number[] | null;
  pwd: Pwd | null;
  isOnLeave: boolean | null;
  leaveDuration: string | null;
  leaveRenewable: boolean | null;
  leaveRenewalDuration: string | null;
  publicSectorExperienceDuration: string | null;
}>;

type CollaboratorCore = Readonly<{
  id: CollaboratorId;
  name: string;
  email: string;
  cpf: Cpf;
  occupationArea: OccupationArea;
  role: string;
  startOfContract: Date;
  employmentRelationship: EmploymentRelationship;
  registrationStatus: RegistrationStatus;
  bankAccount: BankAccount | null;
  pixKey: PixKey | null;
  territory: Territory | null;
}> &
  PersonalFields;

export type ActiveCollaborator = CollaboratorCore & Readonly<{ status: 'Active' }>;

export type InactiveCollaborator = CollaboratorCore &
  Readonly<{ status: 'Inactive'; disableBy: DisableReason; deactivatedAt: Date }>;

export type Collaborator = ActiveCollaborator | InactiveCollaborator;

export type RegisterCollaboratorInput = Readonly<{
  id: CollaboratorId;
  name: string;
  email: string;
  cpf: string;
  occupationArea: string;
  role: string;
  startOfContract: Date;
  employmentRelationship: string;
  bankAccount?: BankAccountInput | null;
  pixKey?: PixKeyInput | null;
  territory?: TerritoryInput | null;
  registeredAt: Date;
}>;

/**
 * Payload de edição cadastral (PUT total): os 7 campos cadastrais. Pessoais/estado preservados,
 * exceto RG/nascimento/raça, que o PUT pode preencher quando estão vazios.
 */
export type EditCollaboratorInput = Readonly<{
  name: string;
  email: string;
  cpf: string;
  occupationArea: string;
  role: string;
  startOfContract: Date;
  employmentRelationship: string;
  bankAccount?: BankAccountInput | null | undefined;
  pixKey?: PixKeyInput | null | undefined;
  territory?: TerritoryInput | null | undefined;
  rg?: string | null | undefined;
  dateOfBirth?: Date | null | undefined;
  race?: string | null | undefined;
  pwd?: PwdInput | null | undefined;
}>;

export type CompleteRegistrationInput = Readonly<{
  rg: string | null;
  dateOfBirth: Date | null;
  genderIdentity: string | null;
  genderIdentityDescription: string | null;
  race: string | null;
  education: string | null;
  foodCategory: string | null;
  foodCategoryDescription: string | null;
  completeAddress: string | null;
  telephone: string | null;
  emergencyContactName: string | null;
  emergencyContactTelephone: string | null;
  allergies: string | null;
  biography: string | null;
  experienceInThePublicSector: boolean | null;
  sex?: string | null;
  maritalStatus?: string | null;
  hasChildren?: boolean | null;
  childrenCount?: number | null;
  childrenAges?: readonly number[] | null;
  pwd?: PwdInput | null;
  isOnLeave?: boolean | null;
  leaveDuration?: string | null;
  leaveRenewable?: boolean | null;
  leaveRenewalDuration?: string | null;
  publicSectorExperienceDuration?: string | null;
}>;

export type RehydrateCollaboratorInput = CollaboratorCore &
  Readonly<{
    status: 'Active' | 'Inactive';
    disableBy: DisableReason | null;
    deactivatedAt: Date | null;
  }>;
