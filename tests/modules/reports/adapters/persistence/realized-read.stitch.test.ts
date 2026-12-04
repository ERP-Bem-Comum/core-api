import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { stitchRealizedReport } from '#src/modules/reports/adapters/persistence/realized-read.stitch.ts';
import type {
  RealizedReport,
  RealizedCostCenter,
  RealizedCategory,
  RealizedSubCategory,
  RealizedMonth,
} from '#src/modules/reports/application/ports/realized-read.ts';
import type { PlannedAmountRow } from '#src/modules/budget-plans/public-api/read.ts';
import type { RealizedProvisionedRow } from '#src/modules/financial/public-api/realized-provisioned-projection.ts';

const P1 = '10000000-0000-4000-8000-000000000001';
const CC1 = 'cc100000-0000-4000-8000-0000000000c1';
const CAT1 = 'ca100000-0000-4000-8000-0000000000a1';
const SUB1 = '5b100000-0000-4000-8000-0000000000b1';
const SUB2 = '5b200000-0000-4000-8000-0000000000b2';
const SUB_ORPHAN = 'aa900000-0000-4000-8000-0000000000f9';

const ALL_MONTHS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

const plannedGrid = (
  sub: Readonly<{ id: string; name: string }>,
  byMonth: Readonly<Record<number, number>>,
): PlannedAmountRow[] =>
  ALL_MONTHS.map((month) => ({
    budgetPlanId: P1,
    costCenterId: CC1,
    costCenterName: 'Centro 1',
    categoryId: CAT1,
    categoryName: 'Categoria 1',
    subcategoryId: sub.id,
    subcategoryName: sub.name,
    month,
    plannedCents: byMonth[month] ?? 0,
  }));

const fin = (
  over: Readonly<{
    budgetPlanRef?: string;
    categoryRef?: string | null;
    subcategoryRef: string | null;
    month: string;
    realizedCents?: number;
    provisionedCents?: number;
  }>,
): RealizedProvisionedRow => ({
  budgetPlanRef: over.budgetPlanRef ?? P1,
  categoryRef: over.categoryRef === undefined ? CAT1 : over.categoryRef,
  subcategoryRef: over.subcategoryRef,
  month: over.month,
  realizedCents: over.realizedCents ?? 0,
  provisionedCents: over.provisionedCents ?? 0,
});

const PLANNED: readonly PlannedAmountRow[] = [
  ...plannedGrid({ id: SUB1, name: 'Sub 1' }, { 3: 300, 7: 700 }),
  ...plannedGrid({ id: SUB2, name: 'Sub 2' }, { 3: 100 }),
];
const FINANCIAL: readonly RealizedProvisionedRow[] = [
  fin({ subcategoryRef: SUB1, categoryRef: CAT1, month: '2026-03', realizedCents: 250 }),
  fin({ subcategoryRef: SUB1, categoryRef: CAT1, month: '2026-05', realizedCents: 50 }),
  fin({ subcategoryRef: SUB1, categoryRef: CAT1, month: '2026-07', provisionedCents: 700 }),
  fin({ subcategoryRef: SUB2, categoryRef: null, month: '2026-03', realizedCents: 80 }),
];

const sumMonths = (months: readonly RealizedMonth[], k: keyof RealizedMonth): number =>
  months.reduce((a, m) => a + m[k], 0);

const onlyCostCenter = (report: RealizedReport, name: string): RealizedCostCenter => {
  const cc = report.costCenters.find((c) => c.name === name);
  assert.ok(cc, `esperava centro de custo '${name}'`);
  return cc;
};
const onlyCategory = (cc: RealizedCostCenter, id: string): RealizedCategory => {
  const cat = cc.categories.find((c) => c.id === id);
  assert.ok(cat, `esperava categoria '${id}'`);
  return cat;
};
const onlySub = (cat: RealizedCategory, id: string): RealizedSubCategory => {
  const s = cat.subCategories.find((x) => x.id === id);
  assert.ok(s, `esperava subcategoria '${id}'`);
  return s;
};
const monthOf = (months: readonly RealizedMonth[], m: number): RealizedMonth => {
  const found = months.find((x) => x.month === m);
  assert.ok(found, `esperava mes ${String(m)}`);
  return found;
};

describe('REPORTS-REALIZED · stitch · CA1 — arvore de 3 niveis com months[12] por no', () => {
  it('monta centro -> categoria -> subcategoria; months[12] em categoria e subcategoria', () => {
    const report = stitchRealizedReport(PLANNED, FINANCIAL);

    const cc = onlyCostCenter(report, 'Centro 1');
    assert.equal(cc.budgetPlanId, P1);
    assert.equal(cc.categories.length, 1);

    const cat = onlyCategory(cc, CAT1);
    assert.equal(cat.months.length, 12, 'categoria tem 12 meses');
    assert.deepEqual(
      cat.months.map((m) => m.month),
      ALL_MONTHS,
      'meses em ordem 1..12',
    );
    assert.equal(cat.subCategories.length, 2, 'as 2 subcategorias do plano aparecem');

    for (const sub of cat.subCategories) {
      assert.equal(sub.months.length, 12, `subcategoria ${sub.id} tem 12 meses`);
      assert.deepEqual(
        sub.months.map((m) => m.month),
        ALL_MONTHS,
      );
    }
  });

  it('cada RealizedMonth tem exatamente {month, expected, realized, provisioned}', () => {
    const report = stitchRealizedReport(PLANNED, FINANCIAL);
    const sub = onlySub(onlyCategory(onlyCostCenter(report, 'Centro 1'), CAT1), SUB1);
    for (const m of sub.months) {
      assert.deepEqual(Object.keys(m).sort(), ['expected', 'month', 'provisioned', 'realized']);
    }
  });
});

describe('REPORTS-REALIZED · stitch · CA2/CA3/CA4 — grao de SUBCATEGORIA (a folha tem numero)', () => {
  it('CA2: previsto vem do orcado, na folha, por mes', () => {
    const report = stitchRealizedReport(PLANNED, FINANCIAL);
    const cat = onlyCategory(onlyCostCenter(report, 'Centro 1'), CAT1);

    const s1 = onlySub(cat, SUB1);
    assert.equal(monthOf(s1.months, 3).expected, 300);
    assert.equal(monthOf(s1.months, 7).expected, 700);
    assert.equal(s1.totalExpected, 1000);

    const s2 = onlySub(cat, SUB2);
    assert.equal(monthOf(s2.months, 3).expected, 100);
    assert.equal(s2.totalExpected, 100);
  });

  it('CA3/CA4 (A INVERSAO): realizado/provisionado PREENCHEM A FOLHA — nao ficam zerados', () => {
    const report = stitchRealizedReport(PLANNED, FINANCIAL);
    const cat = onlyCategory(onlyCostCenter(report, 'Centro 1'), CAT1);

    const s1 = onlySub(cat, SUB1);
    assert.equal(monthOf(s1.months, 3).realized, 250, 'realizado de marco NA SUBCATEGORIA S1');
    assert.equal(
      monthOf(s1.months, 5).realized,
      50,
      'realizado em maio (mes SEM expected) ainda aparece na folha',
    );
    assert.equal(monthOf(s1.months, 7).provisioned, 700, 'provisionado de julho na folha S1');
    assert.equal(s1.totalRealized, 300, 'a folha S1 NAO fica zerada — tem o numero');
    assert.equal(s1.totalProvisioned, 700);
  });
});

describe('REPORTS-REALIZED · stitch · CA6 — categoria/trilha vem do PLANO (categoryRef ignorado)', () => {
  it('titulo manual (categoryRef=null, subcategoryRef=S2) cai em S2 sob CAT1 — pela trilha do plano', () => {
    const report = stitchRealizedReport(PLANNED, FINANCIAL);
    const cat = onlyCategory(onlyCostCenter(report, 'Centro 1'), CAT1);

    const s2 = onlySub(cat, SUB2);
    assert.equal(
      monthOf(s2.months, 3).realized,
      80,
      'o realizado manual (categoryRef=null) casa por subcategoryRef=S2 e cai na folha S2',
    );
    assert.equal(s2.totalRealized, 80);

    assert.equal(
      report.costCenters.length,
      1,
      'nenhum centro fantasma por causa do categoryRef=null',
    );
    assert.equal(cat.subCategories.length, 2, 'as MESMAS 2 subcategorias do plano, nada inventado');
  });

  it('duas linhas financeiras na MESMA (plano, subcategoria, mes) com categoryRef diferente SOMAM na folha (ancora da nota 10)', () => {
    const planned = plannedGrid({ id: SUB1, name: 'Sub 1' }, { 8: 6000 });
    const financial: readonly RealizedProvisionedRow[] = [
      fin({ subcategoryRef: SUB1, categoryRef: CAT1, month: '2026-08', realizedCents: 5000 }),
      fin({ subcategoryRef: SUB1, categoryRef: null, month: '2026-08', realizedCents: 500 }),
    ];
    const report = stitchRealizedReport(planned, financial);
    const s1 = onlySub(onlyCategory(onlyCostCenter(report, 'Centro 1'), CAT1), SUB1);
    assert.equal(monthOf(s1.months, 8).realized, 5500, 'doc 5000 + manual 500 = 5500 na folha');
    assert.equal(s1.totalRealized, 5500);
  });
});

describe('REPORTS-REALIZED · stitch · CA5 — somas conservam (nada some nem duplica), nas 3 medidas', () => {
  it('em TODO no, a soma dos 12 meses == total do no (subcategoria e categoria, 3 medidas)', () => {
    const report = stitchRealizedReport(PLANNED, FINANCIAL);
    const cat = onlyCategory(onlyCostCenter(report, 'Centro 1'), CAT1);

    for (const measure of ['expected', 'realized', 'provisioned'] as const) {
      assert.equal(
        sumMonths(cat.months, measure),
        cat[totalKey(measure)],
        `cat: meses==total ${measure}`,
      );
      for (const sub of cat.subCategories) {
        assert.equal(
          sumMonths(sub.months, measure),
          sub[totalKey(measure)],
          `sub ${sub.id}: meses==total ${measure}`,
        );
      }
    }
  });

  it('soma dos filhos == pai em TODOS os niveis (subcat -> cat -> centro -> raiz), nas 3 medidas', () => {
    const report = stitchRealizedReport(PLANNED, FINANCIAL);
    for (const measure of ['expected', 'realized', 'provisioned'] as const) {
      const tk = totalKey(measure);
      for (const cc of report.costCenters) {
        for (const cat of cc.categories) {
          const childSum = cat.subCategories.reduce((a, s) => a + s[tk], 0);
          assert.equal(childSum, cat[tk], `subcats somam ${measure} da categoria`);
        }
        const ccSum = cc.categories.reduce((a, c) => a + c[tk], 0);
        assert.equal(ccSum, cc[tk], `categorias somam ${measure} do centro`);
      }
      const rootSum = report.costCenters.reduce((a, c) => a + c[tk], 0);
      assert.equal(rootSum, report[tk], `centros somam ${measure} geral`);
    }
  });

  it('meses casam entre pai e filhos: cat.months[m] == soma das subcategorias no mes m (3 medidas)', () => {
    const report = stitchRealizedReport(PLANNED, FINANCIAL);
    const cat = onlyCategory(onlyCostCenter(report, 'Centro 1'), CAT1);
    for (const m of ALL_MONTHS) {
      for (const measure of ['expected', 'realized', 'provisioned'] as const) {
        const childSum = cat.subCategories.reduce((a, s) => a + monthOf(s.months, m)[measure], 0);
        assert.equal(monthOf(cat.months, m)[measure], childSum, `cat mes ${String(m)}: ${measure}`);
      }
    }
  });

  it('conservacao: total geral == soma das entradas planas (dinheiro nao se perde nem duplica)', () => {
    const report = stitchRealizedReport(PLANNED, FINANCIAL);
    const inExpected = PLANNED.reduce((a, r) => a + r.plannedCents, 0);
    const inRealized = FINANCIAL.reduce((a, r) => a + r.realizedCents, 0);
    const inProvisioned = FINANCIAL.reduce((a, r) => a + r.provisionedCents, 0);
    assert.equal(report.totalExpected, inExpected, `expected geral == orcado (${inExpected})`);
    assert.equal(report.totalRealized, inRealized, `realizado geral == financeiro (${inRealized})`);
    assert.equal(
      report.totalProvisioned,
      inProvisioned,
      `provisionado geral == financeiro (${inProvisioned})`,
    );
  });

  it('nao duplica: categoria com 2 subcategorias soma o realizado da folha UMA vez', () => {
    const report = stitchRealizedReport(PLANNED, FINANCIAL);
    const cat = onlyCategory(onlyCostCenter(report, 'Centro 1'), CAT1);
    assert.equal(cat.totalRealized, 380, 'S1(300) + S2(80), contado uma vez');
  });
});

describe('REPORTS-REALIZED · stitch · CA7 — no do plano sem movimento aparece zerado', () => {
  it('subcategoria S2 vem com os 12 meses; meses sem lancamento zerados nas 3 medidas', () => {
    const report = stitchRealizedReport(PLANNED, FINANCIAL);
    const s2 = onlySub(onlyCategory(onlyCostCenter(report, 'Centro 1'), CAT1), SUB2);
    assert.equal(s2.months.length, 12);
    const nonMarch = s2.months.filter((m) => m.month !== 3);
    assert.equal(
      nonMarch.every((m) => m.expected === 0 && m.realized === 0 && m.provisioned === 0),
      true,
      'meses sem lancamento vem zerados, nao ausentes',
    );
  });
});

describe('REPORTS-REALIZED · stitch · CA7b — realizado/provisionado sem contraparte no plano', () => {
  it('subcategoria financeira ausente do plano vira "Sem orcamento previsto" (expected=0) e entra no total', () => {
    const orphan = fin({
      subcategoryRef: SUB_ORPHAN,
      categoryRef: CAT1,
      month: '2026-04',
      realizedCents: 999,
    });
    const report = stitchRealizedReport(PLANNED, [...FINANCIAL, orphan]);

    const ghost = onlyCostCenter(report, 'Sem orcamento previsto');
    assert.equal(ghost.budgetPlanId, P1, 'o centro fantasma carrega o budgetPlanRef do lancamento');
    assert.equal(ghost.totalExpected, 0, 'sem orcamento previsto => expected 0');
    assert.equal(ghost.totalRealized, 999, 'o realizado orfao aparece, nunca some');

    const ghostCat = ghost.categories.find((c) => c.totalRealized === 999);
    assert.ok(ghostCat, 'a categoria orfa existe sob o centro fantasma');
    assert.equal(ghostCat.name, 'Sem orcamento previsto');
    assert.equal(ghostCat.totalExpected, 0);

    assert.equal(report.totalRealized, 380 + 999, 'realizado geral inclui o orfao');
  });

  it('lancamento sem plano E sem subcategoria (subcategoryRef=null) tambem aparece e conta', () => {
    const orphan = fin({
      budgetPlanRef: P1,
      categoryRef: null,
      subcategoryRef: null,
      month: '2026-08',
      provisionedCents: 42,
    });
    const report = stitchRealizedReport(PLANNED, [...FINANCIAL, orphan]);
    assert.equal(
      report.totalProvisioned,
      700 + 42,
      'provisionado orfao (sem subcategoria) entra no total, nunca some',
    );
  });
});

function totalKey(
  measure: 'expected' | 'realized' | 'provisioned',
): 'totalExpected' | 'totalRealized' | 'totalProvisioned' {
  if (measure === 'expected') return 'totalExpected';
  if (measure === 'realized') return 'totalRealized';
  return 'totalProvisioned';
}
