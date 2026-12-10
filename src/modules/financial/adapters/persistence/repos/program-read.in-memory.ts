import { type Result, ok } from '../../../../../shared/primitives/result.ts';
import type {
  ProgramReadError,
  ProgramReadPort,
  ProgramView,
} from '../../../application/ports/program-read.ts';

export const createInMemoryProgramReadStore = (
  programs: readonly ProgramView[] = [],
): ProgramReadPort => ({
  list: async (): Promise<Result<readonly ProgramView[], ProgramReadError>> => ok(programs),
});
