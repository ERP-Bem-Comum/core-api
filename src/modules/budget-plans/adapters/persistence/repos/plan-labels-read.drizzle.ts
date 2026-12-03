import { inArray } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type { PlanLabelsReadPort } from '#src/modules/budget-plans/application/ports/plan-labels-read.ts';
import type { BudgetPlansReadError } from '#src/modules/budget-plans/application/ports/planned-amounts-read.ts';
import type { ProgramCatalogPort } from '#src/modules/budget-plans/application/ports/program-catalog.ts';
import { ProgramRef } from '#src/modules/budget-plans/domain/shared/refs.ts';
import type { BudgetPlansMysqlHandle } from '../drivers/mysql-driver.ts';
import * as schema from '../schemas/mysql.ts';
import { composePlanLabel } from './plan-label.ts';

export const createDrizzlePlanLabelsReader = (
  handle: BudgetPlansMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
  programCatalog: ProgramCatalogPort,
): PlanLabelsReadPort => {
  const { db } = handle;

  const resolveProgramInfo = async (
    refs: readonly string[],
  ): Promise<ReadonlyMap<string, { abbreviation: string | null; name: string | null }>> => {
    const info = new Map<string, { abbreviation: string | null; name: string | null }>();
    for (const raw of refs) {
      const refR = ProgramRef.rehydrate(raw);
      if (!refR.ok) {
        info.set(raw, { abbreviation: null, name: null });
        continue;
      }
      const snapR = await programCatalog.getByRef(refR.value);
      const snap = snapR.ok ? snapR.value : null;
      info.set(raw, {
        abbreviation: snap?.abbreviation ?? null,
        name: snap?.name ?? null,
      });
    }
    return info;
  };

  const resolvePlanLabels = async (
    ids: readonly string[],
  ): Promise<Result<ReadonlyMap<string, string>, BudgetPlansReadError>> => {
    if (ids.length === 0) return ok(new Map());
    try {
      const rows = await db
        .select({
          id: schema.budgetPlans.id,
          scenarioName: schema.budgetPlans.scenarioName,
          year: schema.budgetPlans.year,
          programRef: schema.budgetPlans.programRef,
          versionMajor: schema.budgetPlans.versionMajor,
          versionMinor: schema.budgetPlans.versionMinor,
        })
        .from(schema.budgetPlans)
        .where(inArray(schema.budgetPlans.id, [...ids]));

      const distinctRefs = [...new Set(rows.map((r) => r.programRef))];
      const programInfo = await resolveProgramInfo(distinctRefs);

      const out = new Map<string, string>();
      for (const r of rows) {
        const prog = programInfo.get(r.programRef);
        out.set(
          r.id,
          composePlanLabel({
            scenarioName: r.scenarioName,
            programAbbreviation: prog?.abbreviation ?? null,
            programName: prog?.name ?? null,
            year: r.year,
            versionMajor: r.versionMajor,
            versionMinor: r.versionMinor,
          }),
        );
      }
      return ok(out);
    } catch (cause) {
      process.stderr.write(`[budget-plans-read:resolvePlanLabels] ${String(cause)}\n`);
      return err('budget-plans-read-query-failed');
    }
  };

  return { resolvePlanLabels };
};
