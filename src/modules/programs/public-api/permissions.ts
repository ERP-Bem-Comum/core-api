export const PROGRAM_PERMISSION = {
  read: 'program:read',
  write: 'program:write',
  deactivate: 'program:deactivate',
} as const;

export type ProgramPermission = (typeof PROGRAM_PERMISSION)[keyof typeof PROGRAM_PERMISSION];
