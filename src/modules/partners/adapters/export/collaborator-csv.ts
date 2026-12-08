import { toCsv } from '#src/shared/utils/csv.ts';
import type { Collaborator } from '../../domain/collaborator/types.ts';

const HEADER: readonly string[] = [
  'id',
  'name',
  'email',
  'cpf',
  'occupationArea',
  'role',
  'startOfContract',
  'employmentRelationship',
  'registrationStatus',
  'status',
  'rg',
  'dateOfBirth',
  'genderIdentity',
  'race',
  'education',
  'foodCategory',
  'foodCategoryDescription',
  'completeAddress',
  'telephone',
  'emergencyContactName',
  'emergencyContactTelephone',
  'allergies',
  'biography',
  'experienceInThePublicSector',
  'disableBy',
  'deactivatedAt',
  'genderIdentityDescription',
];

const isoOrEmpty = (d: Date | null): string => (d === null ? '' : d.toISOString());
const boolOrEmpty = (b: boolean | null): string => (b === null ? '' : String(b));

const collaboratorToCells = (c: Collaborator): readonly string[] => {
  const core = [
    c.id,
    c.name,
    c.email,
    String(c.cpf),
    c.occupationArea,
    c.role,
    c.startOfContract.toISOString(),
    c.employmentRelationship,
    c.registrationStatus,
    c.status,
  ];
  const personal = [
    c.rg ?? '',
    isoOrEmpty(c.dateOfBirth),
    c.genderIdentity ?? '',
    c.race ?? '',
    c.education ?? '',
    c.foodCategory ?? '',
    c.foodCategoryDescription ?? '',
    c.completeAddress ?? '',
    c.telephone ?? '',
    c.emergencyContactName ?? '',
    c.emergencyContactTelephone ?? '',
    c.allergies ?? '',
    c.biography ?? '',
    boolOrEmpty(c.experienceInThePublicSector),
  ];
  const trailing = c.genderIdentityDescription ?? '';
  switch (c.status) {
    case 'Active':
      return [...core, ...personal, '', '', trailing];
    case 'Inactive':
      return [...core, ...personal, c.disableBy, c.deactivatedAt.toISOString(), trailing];
  }
};

export const collaboratorsToCsv = (collaborators: readonly Collaborator[]): string =>
  toCsv(HEADER, collaborators.map(collaboratorToCells));
