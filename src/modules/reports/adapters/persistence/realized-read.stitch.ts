import type { PlannedAmountRow } from '#src/modules/budget-plans/public-api/read.ts';
import type { RealizedProvisionedRow } from '#src/modules/financial/public-api/realized-provisioned-projection.ts';
import type {
  RealizedReport,
  RealizedCostCenter,
  RealizedCategory,
  RealizedSubCategory,
  RealizedMonth,
} from '#src/modules/reports/application/ports/realized-read.ts';

const GHOST_NAME = 'Sem orcamento previsto';
const MONTHS_IN_YEAR = 12;

const NULL_REF = ' ';

interface MonthAcc {
  expected: number;
  realized: number;
  provisioned: number;
}
interface SubAcc {
  id: string;
  name: string;
  months: MonthAcc[];
}
interface CatAcc {
  id: string;
  name: string;
  subs: Map<string, SubAcc>;
}
interface CcAcc {
  id: string;
  name: string;
  budgetPlanId: string;
  cats: Map<string, CatAcc>;
}

const sumBy = <T>(items: readonly T[], pick: (item: T) => number): number =>
  items.reduce((acc, item) => acc + pick(item), 0);

const zeroMonths = (): MonthAcc[] =>
  Array.from({ length: MONTHS_IN_YEAR }, () => ({ expected: 0, realized: 0, provisioned: 0 }));

const leafKey = (budgetPlanRef: string, subcategoryRef: string | null): string =>
  `${budgetPlanRef}|${subcategoryRef ?? NULL_REF}`;

const addTo = (
  months: MonthAcc[], // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types -- acumulador mutável
  month: number,
  delta: Readonly<Partial<MonthAcc>>,
): void => {
  const bucket = months[month - 1];
  if (bucket === undefined) return;
  bucket.expected += delta.expected ?? 0;
  bucket.realized += delta.realized ?? 0;
  bucket.provisioned += delta.provisioned ?? 0;
};

const finalizeSub = (
  sub: SubAcc, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types -- acumulador mutável, só leitura
): RealizedSubCategory => {
  const months: RealizedMonth[] = sub.months.map((acc, i) => ({
    month: i + 1,
    expected: acc.expected,
    realized: acc.realized,
    provisioned: acc.provisioned,
  }));
  return {
    id: sub.id,
    name: sub.name,
    totalExpected: sumBy(months, (m) => m.expected),
    totalRealized: sumBy(months, (m) => m.realized),
    totalProvisioned: sumBy(months, (m) => m.provisioned),
    months,
  };
};

const ZERO_MONTH: RealizedMonth = { month: 0, expected: 0, realized: 0, provisioned: 0 };
const monthCell = (sub: RealizedSubCategory, i: number): RealizedMonth =>
  sub.months[i] ?? ZERO_MONTH;

const finalizeCategory = (
  cat: CatAcc, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types -- acumulador mutável, só leitura
): RealizedCategory => {
  const subCategories = [...cat.subs.values()].map(finalizeSub);
  const months: RealizedMonth[] = Array.from({ length: MONTHS_IN_YEAR }, (_unused, i) => ({
    month: i + 1,
    expected: sumBy(subCategories, (s) => monthCell(s, i).expected),
    realized: sumBy(subCategories, (s) => monthCell(s, i).realized),
    provisioned: sumBy(subCategories, (s) => monthCell(s, i).provisioned),
  }));
  return {
    id: cat.id,
    name: cat.name,
    totalExpected: sumBy(subCategories, (s) => s.totalExpected),
    totalRealized: sumBy(subCategories, (s) => s.totalRealized),
    totalProvisioned: sumBy(subCategories, (s) => s.totalProvisioned),
    months,
    subCategories,
  };
};

const finalizeCenter = (
  cc: CcAcc, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types -- acumulador mutável, só leitura
): RealizedCostCenter => {
  const categories = [...cc.cats.values()].map(finalizeCategory);
  return {
    id: cc.id,
    name: cc.name,
    budgetPlanId: cc.budgetPlanId,
    totalExpected: sumBy(categories, (c) => c.totalExpected),
    totalRealized: sumBy(categories, (c) => c.totalRealized),
    totalProvisioned: sumBy(categories, (c) => c.totalProvisioned),
    categories,
  };
};

const finalizeReport = (centers: ReadonlyMap<string, CcAcc>): RealizedReport => {
  const costCenters = [...centers.values()].map(finalizeCenter);
  return {
    totalExpected: sumBy(costCenters, (c) => c.totalExpected),
    totalRealized: sumBy(costCenters, (c) => c.totalRealized),
    totalProvisioned: sumBy(costCenters, (c) => c.totalProvisioned),
    costCenters,
  };
};

export const stitchRealizedReport = (
  planned: readonly PlannedAmountRow[],
  financial: readonly RealizedProvisionedRow[],
): RealizedReport => {
  const centers = new Map<string, CcAcc>();
  const leafIndex = new Map<string, SubAcc>();

  const getCenter = (key: string, id: string, name: string, budgetPlanId: string): CcAcc =>
    centers.getOrInsertComputed(key, () => ({ id, name, budgetPlanId, cats: new Map() }));
  const getCategory = (
    cc: CcAcc, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types -- acumulador mutável (é onde a categoria é inserida)
    id: string,
    name: string,
  ): CatAcc => cc.cats.getOrInsertComputed(id, () => ({ id, name, subs: new Map() }));
  const getSub = (
    cat: CatAcc, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types -- acumulador mutável (é onde a subcategoria é inserida)
    id: string,
    name: string,
  ): SubAcc => cat.subs.getOrInsertComputed(id, () => ({ id, name, months: zeroMonths() }));

  for (const row of planned) {
    const cc = getCenter(row.costCenterId, row.costCenterId, row.costCenterName, row.budgetPlanId);
    const cat = getCategory(cc, row.categoryId, row.categoryName);
    const sub = getSub(cat, row.subcategoryId, row.subcategoryName);
    addTo(sub.months, row.month, { expected: row.plannedCents });
    leafIndex.set(leafKey(row.budgetPlanId, row.subcategoryId), sub);
  }

  const ghostLeaf = (row: RealizedProvisionedRow): SubAcc => {
    const scope = `${NULL_REF}ghost|${row.budgetPlanRef}`;
    const cc = getCenter(scope, `${scope}|cc`, GHOST_NAME, row.budgetPlanRef);
    const cat = getCategory(cc, `${scope}|cat`, GHOST_NAME);
    return getSub(cat, row.subcategoryRef ?? `${scope}|sub`, GHOST_NAME);
  };

  for (const row of financial) {
    const month = Number(row.month.slice(5, 7));
    const sub = leafIndex.get(leafKey(row.budgetPlanRef, row.subcategoryRef)) ?? ghostLeaf(row);
    addTo(sub.months, month, {
      realized: row.realizedCents,
      provisioned: row.provisionedCents,
    });
  }

  return finalizeReport(centers);
};
