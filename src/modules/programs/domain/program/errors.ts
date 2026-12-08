import type { SiglaError } from './sigla.ts';

export type ProgramError =
  | 'program-name-required'
  | SiglaError
  | 'program-not-active'
  | 'program-not-inactive'
  | 'program-version-conflict';
