import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type { Clock } from '#src/shared/ports/clock.ts';
import { openPartnersMysql } from '../adapters/persistence/drivers/mysql-driver.ts';
import { parCollaborators } from '../adapters/persistence/schemas/mysql.ts';
import {
  aggregateTeamDemographics,
  type TeamDemographicsSummary,
} from './collaborator-demographics.ts';

export type CollaboratorDemographicsReader = Readonly<{
  list: () => Promise<Result<TeamDemographicsSummary, string>>;
  close: () => Promise<void>;
}>;

export const openCollaboratorDemographicsReader = async (
  opts: Readonly<{ connectionString: string; clock: Clock }>,
): Promise<Result<CollaboratorDemographicsReader, string>> => {
  const handleR = await openPartnersMysql({
    connectionString: opts.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;
  const { db } = handle;

  return ok({
    list: async () => {
      try {
        const rows = await db
          .select({
            active: parCollaborators.active,
            genderIdentity: parCollaborators.genderIdentity,
            race: parCollaborators.race,
            dateOfBirth: parCollaborators.dateOfBirth,
          })
          .from(parCollaborators);

        const summary = aggregateTeamDemographics(rows, { referenceDate: opts.clock.now() });
        if (!summary.ok) {
          process.stderr.write(
            `[partners-collaborator-demographics:list] data de referência inválida: ${summary.error}\n`,
          );
        }
        return summary;
      } catch (cause) {
        process.stderr.write(`[partners-collaborator-demographics:list] ${String(cause)}\n`);
        return err('collaborator-demographics-read-failure');
      }
    },
    close: async () => handle.close(),
  });
};
