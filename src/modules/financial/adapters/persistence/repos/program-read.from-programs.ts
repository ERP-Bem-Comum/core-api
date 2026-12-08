import { type Result, ok } from '../../../../../shared/primitives/result.ts';
import type { ProgramsReadPort } from '#src/modules/programs/public-api/index.ts';
import type {
  ProgramReadError,
  ProgramReadPort,
  ProgramView,
} from '../../../application/ports/program-read.ts';

export const createProgramsApiReadStore = (programsRead: ProgramsReadPort): ProgramReadPort => ({
  list: async (): Promise<Result<readonly ProgramView[], ProgramReadError>> => {
    const r = await programsRead.listAll();
    if (!r.ok) return r;
    return ok(r.value.map((p) => ({ id: p.id, name: p.name })));
  },
});
