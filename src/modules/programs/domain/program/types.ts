import type { ProgramId } from '../shared/program-id.ts';
import type { Sigla } from './sigla.ts';
import type { ProgramStatus } from './status.ts';

export type Program = Readonly<{
  id: ProgramId;
  programNumber: number;
  name: string;
  sigla: Sigla;
  director: string | null;
  generalCharacteristics: string | null;
  logoKey: string | null;
  status: ProgramStatus;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}>;
