import { ok, err } from '#src/shared/primitives/result.ts';
import type { CollaboratorDemographicsReader } from '#src/modules/partners/public-api/index.ts';
import type {
  TeamDemographicsReadPort,
  TeamDemographicsReadError,
} from '../../application/ports/team-demographics-read.ts';

export const TeamDemographicsReadFromPartners = (
  listDemographics: CollaboratorDemographicsReader['list'],
): TeamDemographicsReadPort => ({
  list: async () => {
    const listed = await listDemographics();
    if (!listed.ok) {
      return err<TeamDemographicsReadError>(
        listed.error === 'team-demographics-invalid-reference-date'
          ? 'team-demographics-invalid-reference-date'
          : 'team-demographics-read-unavailable',
      );
    }
    return ok(listed.value);
  },
});
