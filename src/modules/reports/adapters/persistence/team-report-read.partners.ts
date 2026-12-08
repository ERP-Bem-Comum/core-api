import { ok, err } from '#src/shared/primitives/result.ts';
import type { CollaboratorProjectionReader } from '#src/modules/partners/public-api/index.ts';
import type {
  TeamReportReadPort,
  TeamReportReadError,
} from '../../application/ports/team-report-read.ts';

export const TeamReportReadFromPartners = (
  listProjection: CollaboratorProjectionReader['list'],
): TeamReportReadPort => ({
  list: async () => {
    const listed = await listProjection();
    if (!listed.ok) return err<TeamReportReadError>('team-report-read-unavailable');
    return ok(listed.value);
  },
});
