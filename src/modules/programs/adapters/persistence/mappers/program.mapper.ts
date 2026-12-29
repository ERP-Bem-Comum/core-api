import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import * as ProgramId from '#src/modules/programs/domain/shared/program-id.ts';
import * as Sigla from '#src/modules/programs/domain/program/sigla.ts';
import type { Program } from '#src/modules/programs/domain/program/types.ts';
import type { ProgramRow } from '../schemas/tables.ts';

export type ProgramMapperError = 'program-mapper-invalid-id' | 'program-mapper-invalid-sigla';

export const programFromRow = (row: ProgramRow): Result<Program, ProgramMapperError> => {
  const id = ProgramId.rehydrate(row.id);
  if (!id.ok) return err('program-mapper-invalid-id');

  const sigla = Sigla.create(row.sigla);
  if (!sigla.ok) return err('program-mapper-invalid-sigla');

  return ok({ ...row, id: id.value, sigla: sigla.value });
};
