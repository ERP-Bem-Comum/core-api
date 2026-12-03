import { blankToNull, civilDayIso } from './personal-data.ts';
import type { Collaborator } from './types.ts';

/** Mudança de um campo: nome interno (EN) + valor antes/depois serializado (texto). */
export type CollaboratorFieldChange = Readonly<{
  fieldName: string;
  valueBefore: string | null;
  valueAfter: string | null;
}>;

const territoryText = (c: Collaborator): string | null =>
  c.territory === null ? null : `${c.territory.uf ?? ''}/${c.territory.municipality ?? ''}`;
const bankText = (c: Collaborator): string | null =>
  c.bankAccount === null
    ? null
    : `${c.bankAccount.bank}/${c.bankAccount.agency}/${c.bankAccount.accountNumber}-${c.bankAccount.checkDigit}`;
const pixText = (c: Collaborator): string | null =>
  c.pixKey === null ? null : `${c.pixKey.keyType}:${c.pixKey.key}`;
const pwdText = (c: Collaborator): string | null => {
  if (c.pwd === null) return null;
  if (c.pwd.answer !== 'SIM') return JSON.stringify({ answer: c.pwd.answer });
  return JSON.stringify({
    answer: c.pwd.answer,
    types: c.pwd.types,
    otherDescription: c.pwd.otherDescription,
  });
};

const trackedValues = (c: Collaborator): Readonly<Record<string, string | null>> => ({
  name: c.name,
  email: c.email,
  cpf: String(c.cpf),
  role: c.role,
  occupationArea: c.occupationArea,
  startOfContract: c.startOfContract.toISOString(),
  employmentRelationship: c.employmentRelationship,
  status: c.status,
  disableBy: c.status === 'Inactive' ? c.disableBy : null,
  territory: territoryText(c),
  bankAccount: bankText(c),
  pixKey: pixText(c),
  rg: blankToNull(c.rg),
  dateOfBirth:
    c.dateOfBirth === null || Number.isNaN(c.dateOfBirth.getTime())
      ? null
      : civilDayIso(c.dateOfBirth),
  race: c.race,
  pwd: pwdText(c),
});

/**
 * Diff por campo entre dois estados do mesmo colaborador. Retorna uma `CollaboratorFieldChange`
 * por campo rastreado cujo valor mudou. Determinístico e puro (sem I/O, sem `Date.now`).
 */
export const diffCollaborator = (
  before: Collaborator,
  after: Collaborator,
): readonly CollaboratorFieldChange[] => {
  const b = trackedValues(before);
  const a = trackedValues(after);
  const changes: CollaboratorFieldChange[] = [];
  for (const fieldName of Object.keys(a)) {
    const valueBefore = b[fieldName] ?? null;
    const valueAfter = a[fieldName] ?? null;
    if (valueBefore !== valueAfter) changes.push({ fieldName, valueBefore, valueAfter });
  }
  return changes;
};
