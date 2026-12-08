import { type Result, ok } from '#src/shared/index.ts';
import type { Clock } from '#src/shared/ports/clock.ts';
import type { CollaboratorRepository } from '#src/modules/partners/domain/collaborator/repository.ts';
import {
  registerCollaborator,
  type RegisterCollaboratorCommand,
  type RegisterCollaboratorError,
} from './register-collaborator.ts';

export type ImportCollaboratorsCommand = Readonly<{
  rows: readonly RegisterCollaboratorCommand[];
}>;

export type ImportCollaboratorFailure = Readonly<{
  index: number;
  error: RegisterCollaboratorError;
}>;

export type ImportCollaboratorsOutput = Readonly<{
  importedCount: number;
  failed: readonly ImportCollaboratorFailure[];
  isPartialImport: boolean;
}>;

type Deps = Readonly<{ collaboratorRepo: CollaboratorRepository; clock: Clock }>;

export const importCollaborators =
  (deps: Deps) =>
  async (cmd: ImportCollaboratorsCommand): Promise<Result<ImportCollaboratorsOutput, never>> => {
    const register = registerCollaborator(deps);
    const failed: ImportCollaboratorFailure[] = [];
    let importedCount = 0;

    for (const [index, row] of cmd.rows.entries()) {
      const result = await register(row);
      if (result.ok) importedCount += 1;
      else failed.push({ index, error: result.error });
    }

    return ok({
      importedCount,
      failed,
      isPartialImport: importedCount > 0 && failed.length > 0,
    });
  };
