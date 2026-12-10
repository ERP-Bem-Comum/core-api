import { ok } from '#src/shared/primitives/result.ts';
import type {
  GeneralReportReadPort,
  GeneralReportRow,
} from '../../application/ports/general-report-read.ts';

export const InMemoryGeneralReportRead = (
  seed: readonly GeneralReportRow[] = [],
): GeneralReportReadPort => ({
  list: async (_filter, pagination, options) => {
    const { page, limit } = pagination;
    const start = (page - 1) * limit;
    const sliced = seed.slice(start, start + limit);
    const items = options.includeBankData
      ? sliced
      : sliced.map((r) => ({ ...r, pixKey: null, bankAccount: null }));
    return ok({
      items,
      page,
      pageSize: limit,
      total: seed.length,
    });
  },
});
