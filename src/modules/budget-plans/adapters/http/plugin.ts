import type { FastifyPluginAsync, FastifyReply, preHandlerAsyncHookHandler } from 'fastify';
import type {
  FastifyPluginAsyncZodOpenApi,
  FastifyZodOpenApiSchema,
  FastifyZodOpenApiTypeProvider,
} from 'fastify-zod-openapi';

import { ok } from '#src/shared/primitives/result.ts';
import { sendResult } from '#src/shared/http/reply.ts';
import { toErrorEnvelope } from '#src/shared/http/errors.ts';
import { publicMessageResolver } from '#src/shared/http/public-message.ts';
import { currentCorrelationId } from '#src/shared/observability/correlation.ts';

import type { ListBudgetPlansInput } from '../../application/use-cases/list-budget-plans.ts';
import type { BudgetPlansHttpDeps } from './composition.ts';
import { BUDGET_PLANS_PUBLIC_MESSAGES, type BudgetPlansErrorCode } from './error-messages.ts';
import {
  createBudgetPlanToDto,
  budgetPlanListItemToDto,
  budgetPlanDetailToDto,
  lifecyclePlanToDto,
} from './budget-plan-dto.ts';
import { costStructureToDto } from './cost-structure-dto.ts';
import {
  createBudgetPlanBodySchema,
  listBudgetPlansQuerySchema,
  budgetPlanIdParamSchema,
  budgetPlanListResponseSchema,
  budgetPlanDetailSchema,
  budgetPlanOptionsSchema,
  createBudgetPlanResponseSchema,
  addCostCenterBodySchema,
  addCategoryBodySchema,
  addSubcategoryBodySchema,
  patchCostNodeBodySchema,
  costNodeParamSchema,
  costStructureTreeSchema,
  ipcaBudgetResultBodySchema,
  caedBudgetResultBodySchema,
  personalExpensesBudgetResultBodySchema,
  logisticsExpensesBudgetResultBodySchema,
  budgetResultResponseSchema,
  budgetResultByBudgetParamSchema,
  budgetResultByBudgetQuerySchema,
  budgetResultsListResponseSchema,
  addBudgetBodySchema,
  budgetResponseSchema,
  budgetDeleteParamSchema,
  sceneryBodySchema,
  lifecyclePlanResponseSchema,
  budgetPlanChildrenResponseSchema,
  budgetPlanInsightsResponseSchema,
  consolidatedQuerySchema,
  consolidatedResultResponseSchema,
  csvResponse,
} from './schemas.ts';
import { sectionsToCsv } from './budget-plan-csv.ts';
import { budgetResultToDto } from './budget-result-dto.ts';
import { budgetToDto } from './budget-dto.ts';
import { BUDGET_PLAN_PERMISSION } from '../../public-api/permissions.ts';

export type BudgetPlansHttpHooks = Readonly<{
  requireAuth: preHandlerAsyncHookHandler;
  authorize: (permissionName: string) => preHandlerAsyncHookHandler;
}>;

const WRITE_ERROR_STATUS: Readonly<Partial<Record<BudgetPlansErrorCode, number>>> = {
  'budget-plan-ref-invalid': 422,
  'budget-plan-id-invalid': 422,
  'budget-plan-invalid-year': 422,
  'budget-plan-duplicate-partner': 422,
  'program-not-found': 404,
  'program-not-active': 422,
  'budget-plan-already-exists': 409,
  'budget-plan-not-found': 404,
  'budget-plan-repo-unavailable': 503,
  'program-catalog-unavailable': 503,
  'partner-network-unavailable': 503,
  'outbox-append-failed': 503,
  'budget-plan-not-editable': 409,
  'cost-node-parent-not-found': 400,
  'cost-node-name-required': 400,
  'cost-node-invalid-direction': 422,
  'cost-node-invalid-launch-type': 422,
  'cost-center-id-invalid': 422,
  'category-id-invalid': 422,
  'cost-structure-repo-unavailable': 503,
  'calc-model-mismatch': 400,
  'budget-not-found': 404,
  'subcategory-not-found': 404,
  'subcategory-not-in-budget-plan': 422,
  'budget-id-invalid': 422,
  'subcategory-id-invalid': 422,
  'budget-results-total-exceeds-safe-integer': 422,
  'budget-result-sum-exceeds-safe-integer': 422,
  'budget-plan-total-exceeds-safe-integer': 422,
  'consolidated-total-exceeds-safe-integer': 422,
  'budget-result-repo-unavailable': 503,
  'budget-result-corrupt': 503,
  'subcategory-reader-unavailable': 503,
  'budget-reader-unavailable': 503,
  'budget-plan-not-approved': 409,
  'budget-plan-is-scenario': 409,
  'budget-plan-already-approved': 409,
  'budget-plan-calibration-open': 409,
  'budget-plan-scenery-limit': 409,
  'scenario-name-required': 400,
  'budget-plan-has-children': 409,
  'budget-plan-import-same-year': 422,
  'budget-plan-import-source-not-approved': 409,
  'budget-result-orphan-subcategory': 409,
  'plan-clone-write-unavailable': 503,
  'cost-node-not-found': 404,
  'cost-node-patch-empty': 400,
  'plan-not-approved-for-consolidation': 409,
  'realized-by-plan-read-unavailable': 503,
};

const writeErrorStatus = (code: BudgetPlansErrorCode): number => WRITE_ERROR_STATUS[code] ?? 422;

const publicMessage = publicMessageResolver(BUDGET_PLANS_PUBLIC_MESSAGES);

const sendWriteError = (reply: FastifyReply, code: BudgetPlansErrorCode): Promise<void> => {
  const requestId = currentCorrelationId() ?? reply.request.id;
  const status = writeErrorStatus(code);
  return reply
    .code(status)
    .send(
      toErrorEnvelope(code, publicMessage(code, status), requestId),
    ) as unknown as Promise<void>;
};

const sendCsv = (reply: FastifyReply, csv: string, fileName: string): Promise<void> =>
  reply
    .header('content-type', 'text/csv; charset=utf-8')
    .header('content-disposition', `attachment; filename="${fileName}"`)
    .send(csv) as unknown as Promise<void>;

const budgetPlansRoutes =
  (deps: BudgetPlansHttpDeps, hooks: BudgetPlansHttpHooks): FastifyPluginAsyncZodOpenApi =>
  async (scope) => {
    scope.route({
      method: 'POST',
      url: '/budget-plans',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.write)],
      schema: {
        body: createBudgetPlanBodySchema,
        response: { 201: createBudgetPlanResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.createBudgetPlan({ ...req.body, updatedByRef: req.userId });
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(reply, ok(createBudgetPlanToDto(result.value)), { ok: 201 });
      },
    });

    scope.route({
      method: 'GET',
      url: '/budget-plans',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.read)],
      schema: {
        querystring: listBudgetPlansQuerySchema,
        response: { 200: budgetPlanListResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const q = req.query;
        const input: ListBudgetPlansInput = {
          page: q.page,
          limit: q.limit,
          ...(q.year !== undefined ? { year: q.year } : {}),
          ...(q.status !== undefined ? { status: q.status } : {}),
          ...(q.programRef !== undefined ? { programRef: q.programRef } : {}),
          ...(q.rootsOnly !== undefined ? { rootsOnly: q.rootsOnly } : {}),
        };
        const result = await deps.listBudgetPlans(input);
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(
          reply,
          ok({ items: result.value.items.map(budgetPlanListItemToDto), total: result.value.total }),
          { ok: 200 },
        );
      },
    });

    scope.route({
      method: 'GET',
      url: '/budget-plans/options',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.read)],
      schema: {
        response: { 200: budgetPlanOptionsSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (_req, reply) => {
        const result = await deps.getBudgetPlanOptions();
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(reply, ok(result.value), { ok: 200 });
      },
    });

    scope.route({
      method: 'GET',
      url: '/budget-plans/consolidated-result',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.read)],
      schema: {
        querystring: consolidatedQuerySchema,
        response: { 200: consolidatedResultResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const q = req.query;
        const result = await deps.getConsolidatedResult({
          year: q.year,
          ...(q.programRef !== undefined ? { programRef: q.programRef } : {}),
        });
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(reply, ok(result.value), { ok: 200 });
      },
    });

    scope.route({
      method: 'GET',
      url: '/budget-plans/consolidated-result/csv',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.read)],
      schema: {
        querystring: consolidatedQuerySchema,
        response: { 200: csvResponse('Consolidado ABC em CSV (RFC 4180; ; como separador)') },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const q = req.query;
        const result = await deps.getConsolidatedExport({
          year: q.year,
          ...(q.programRef !== undefined ? { programRef: q.programRef } : {}),
        });
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendCsv(reply, sectionsToCsv(result.value), `consolidado-${q.year}.csv`);
      },
    });

    scope.route({
      method: 'GET',
      url: '/budget-plans/:id/generate-csv',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.read)],
      schema: {
        params: budgetPlanIdParamSchema,
        response: { 200: csvResponse('Plano orçamentário em CSV (RFC 4180; ; como separador)') },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.getPlanExport({ planId: req.params.id });
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendCsv(reply, sectionsToCsv([result.value]), `plano-${req.params.id}.csv`);
      },
    });

    scope.route({
      method: 'GET',
      url: '/budget-plans/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.read)],
      schema: {
        params: budgetPlanIdParamSchema,
        response: { 200: budgetPlanDetailSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.getBudgetPlan(req.params.id);
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(reply, ok(budgetPlanDetailToDto(result.value)), { ok: 200 });
      },
    });

    scope.route({
      method: 'DELETE',
      url: '/budget-plans/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.write)],
      schema: {
        params: budgetPlanIdParamSchema,
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.deleteBudgetPlan({ budgetPlanId: req.params.id });
        if (!result.ok) return sendWriteError(reply, result.error);
        return reply.code(204).send() as unknown as Promise<void>;
      },
    });

    scope.route({
      method: 'GET',
      url: '/budget-plans/:id/cost-structure',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.read)],
      schema: {
        params: budgetPlanIdParamSchema,
        response: { 200: costStructureTreeSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.getCostStructure(req.params.id);
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(reply, ok(costStructureToDto(result.value)), { ok: 200 });
      },
    });

    scope.route({
      method: 'GET',
      url: '/budget-plans/:id/children',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.read)],
      schema: {
        params: budgetPlanIdParamSchema,
        response: { 200: budgetPlanChildrenResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.listScenarioChildren(req.params.id);
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(reply, ok(result.value), { ok: 200 });
      },
    });

    scope.route({
      method: 'POST',
      url: '/budget-plans/:id/cost-structure/cost-centers',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.write)],
      schema: {
        params: budgetPlanIdParamSchema,
        body: addCostCenterBodySchema,
        response: { 201: costStructureTreeSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.addCostCenter({
          budgetPlanId: req.params.id,
          name: req.body.name,
          direction: req.body.direction,
        });
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(reply, ok(costStructureToDto(result.value)), { ok: 201 });
      },
    });

    scope.route({
      method: 'POST',
      url: '/budget-plans/:id/cost-structure/categories',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.write)],
      schema: {
        params: budgetPlanIdParamSchema,
        body: addCategoryBodySchema,
        response: { 201: costStructureTreeSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.addCategory({
          budgetPlanId: req.params.id,
          costCenterId: req.body.costCenterId,
          name: req.body.name,
        });
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(reply, ok(costStructureToDto(result.value)), { ok: 201 });
      },
    });

    scope.route({
      method: 'POST',
      url: '/budget-plans/:id/cost-structure/subcategories',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.write)],
      schema: {
        params: budgetPlanIdParamSchema,
        body: addSubcategoryBodySchema,
        response: { 201: costStructureTreeSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.addSubcategory({
          budgetPlanId: req.params.id,
          categoryId: req.body.categoryId,
          name: req.body.name,
          launchType: req.body.launchType,
        });
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(reply, ok(costStructureToDto(result.value)), { ok: 201 });
      },
    });

    for (const { url, level } of [
      { url: '/budget-plans/:id/cost-structure/cost-centers/:nodeId', level: 'cost-center' },
      { url: '/budget-plans/:id/cost-structure/categories/:nodeId', level: 'category' },
      { url: '/budget-plans/:id/cost-structure/subcategories/:nodeId', level: 'subcategory' },
    ] as const) {
      scope.route({
        method: 'PATCH',
        url,
        preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.write)],
        schema: {
          params: costNodeParamSchema,
          body: patchCostNodeBodySchema,
          response: { 200: costStructureTreeSchema },
        } satisfies FastifyZodOpenApiSchema,
        handler: async (req, reply) => {
          const result = await deps.patchCostNode({
            budgetPlanId: req.params.id,
            level,
            nodeId: req.params.nodeId,
            ...(req.body.name === undefined ? {} : { name: req.body.name }),
            ...(req.body.active === undefined ? {} : { active: req.body.active }),
          });
          if (!result.ok) return sendWriteError(reply, result.error);
          return sendResult(reply, ok(costStructureToDto(result.value)), { ok: 200 });
        },
      });
    }

    scope.route({
      method: 'POST',
      url: '/budget-plans/budget-results/ipca',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.write)],
      schema: {
        body: ipcaBudgetResultBodySchema,
        response: { 201: budgetResultResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.addBudgetResult({
          budgetId: req.body.budgetId,
          subcategoryId: req.body.subcategoryId,
          month: req.body.month,
          input: {
            kind: 'IPCA',
            baseValueInCents: req.body.baseValueInCents,
            ipca: req.body.ipca,
          },
        });
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(reply, ok(budgetResultToDto(result.value)), { ok: 201 });
      },
    });

    scope.route({
      method: 'POST',
      url: '/budget-plans/budget-results/caed',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.write)],
      schema: {
        body: caedBudgetResultBodySchema,
        response: { 201: budgetResultResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.addBudgetResult({
          budgetId: req.body.budgetId,
          subcategoryId: req.body.subcategoryId,
          month: req.body.month,
          input: {
            kind: 'CAED',
            numberOfEnrollments: req.body.numberOfEnrollments,
            baseValueInCents: req.body.baseValueInCents,
          },
        });
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(reply, ok(budgetResultToDto(result.value)), { ok: 201 });
      },
    });

    scope.route({
      method: 'POST',
      url: '/budget-plans/budget-results/personal-expenses',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.write)],
      schema: {
        body: personalExpensesBudgetResultBodySchema,
        response: { 201: budgetResultResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const b = req.body;
        const result = await deps.addBudgetResult({
          budgetId: b.budgetId,
          subcategoryId: b.subcategoryId,
          month: b.month,
          input: {
            kind: 'DESPESAS_PESSOAIS',
            salaryInCents: b.salaryInCents,
            salaryAdjustment: b.salaryAdjustment,
            inssEmployer: b.inssEmployer,
            inss: b.inss,
            fgtsCharges: b.fgtsCharges,
            pisCharges: b.pisCharges,
            foodVoucherInCents: b.foodVoucherInCents,
            transportationVouchersInCents: b.transportationVouchersInCents,
            healthInsuranceInCents: b.healthInsuranceInCents,
            lifeInsuranceInCents: b.lifeInsuranceInCents,
            holidaysAndChargesInCents: b.holidaysAndChargesInCents,
            allowanceInCents: b.allowanceInCents,
            thirteenthInCents: b.thirteenthInCents,
            fgtsInCents: b.fgtsInCents,
          },
        });
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(reply, ok(budgetResultToDto(result.value)), { ok: 201 });
      },
    });

    scope.route({
      method: 'POST',
      url: '/budget-plans/budget-results/logistics-expenses',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.write)],
      schema: {
        body: logisticsExpensesBudgetResultBodySchema,
        response: { 201: budgetResultResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const b = req.body;
        const result = await deps.addBudgetResult({
          budgetId: b.budgetId,
          subcategoryId: b.subcategoryId,
          month: b.month,
          input: {
            kind: 'DESPESAS_LOGISTICAS',
            numberOfPeople: b.numberOfPeople,
            totalTrips: b.totalTrips,
            airfareInCents: b.airfareInCents,
            dailyAccommodation: b.dailyAccommodation,
            accommodationInCents: b.accommodationInCents,
            dailyFood: b.dailyFood,
            foodInCents: b.foodInCents,
            dailyTransport: b.dailyTransport,
            transportInCents: b.transportInCents,
            dailyCarAndFuel: b.dailyCarAndFuel,
            carAndFuelInCents: b.carAndFuelInCents,
          },
        });
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(reply, ok(budgetResultToDto(result.value)), { ok: 201 });
      },
    });

    scope.route({
      method: 'GET',
      url: '/budget-plans/budget-results/by-budget/:budgetId',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.read)],
      schema: {
        params: budgetResultByBudgetParamSchema,
        querystring: budgetResultByBudgetQuerySchema,
        response: { 200: budgetResultsListResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.getBudgetResults(req.params.budgetId, req.query.month);
        if (!result.ok) return sendWriteError(reply, result.error);
        const items = result.value.items.map(budgetResultToDto);
        return sendResult(reply, ok({ items, totalInCents: result.value.total.cents }), {
          ok: 200,
        });
      },
    });

    scope.route({
      method: 'POST',
      url: '/budget-plans/:id/budgets',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.write)],
      schema: {
        params: budgetPlanIdParamSchema,
        body: addBudgetBodySchema,
        response: { 201: budgetResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.addBudget({
          budgetPlanId: req.params.id,
          partnerKind: req.body.partnerKind,
          partnerRef: req.body.partnerRef,
          updatedByRef: req.userId,
        });
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(reply, ok(budgetToDto(result.value, 0)), { ok: 201 });
      },
    });

    scope.route({
      method: 'DELETE',
      url: '/budget-plans/:id/budgets/:budgetId',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.write)],
      schema: {
        params: budgetDeleteParamSchema,
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.deleteBudget({
          budgetPlanId: req.params.id,
          budgetId: req.params.budgetId,
          updatedByRef: req.userId,
        });
        if (!result.ok) return sendWriteError(reply, result.error);
        return reply.code(204).send() as unknown as Promise<void>;
      },
    });

    scope.route({
      method: 'POST',
      url: '/budget-plans/:id/start-calibration',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.write)],
      schema: {
        params: budgetPlanIdParamSchema,
        response: { 201: lifecyclePlanResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.startCalibration({
          parentPlanId: req.params.id,
          updatedByRef: req.userId,
        });
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(
          reply,
          ok(lifecyclePlanToDto(result.value.plan, result.value.totalInCents)),
          { ok: 201 },
        );
      },
    });

    scope.route({
      method: 'POST',
      url: '/budget-plans/:id/scenery',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.write)],
      schema: {
        params: budgetPlanIdParamSchema,
        body: sceneryBodySchema,
        response: { 201: lifecyclePlanResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.createScenery({
          parentPlanId: req.params.id,
          name: req.body.name,
          updatedByRef: req.userId,
        });
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(
          reply,
          ok(lifecyclePlanToDto(result.value.plan, result.value.totalInCents)),
          { ok: 201 },
        );
      },
    });

    scope.route({
      method: 'POST',
      url: '/budget-plans/:id/approve',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.write)],
      schema: {
        params: budgetPlanIdParamSchema,
        response: { 200: lifecyclePlanResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.approveBudgetPlan({
          planId: req.params.id,
          updatedByRef: req.userId,
        });
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(
          reply,
          ok(lifecyclePlanToDto(result.value.plan, result.value.totalInCents)),
          { ok: 200 },
        );
      },
    });

    scope.route({
      method: 'GET',
      url: '/budget-plans/:id/insights',
      preHandler: [hooks.requireAuth, hooks.authorize(BUDGET_PLAN_PERMISSION.read)],
      schema: {
        params: budgetPlanIdParamSchema,
        response: { 200: budgetPlanInsightsResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.getBudgetPlanInsights(req.params.id);
        if (!result.ok) return sendWriteError(reply, result.error);
        return sendResult(reply, ok(result.value), { ok: 200 });
      },
    });
  };

export const budgetPlansHttpPlugin =
  (deps: BudgetPlansHttpDeps, hooks: BudgetPlansHttpHooks): FastifyPluginAsync =>
  async (app) => {
    await app
      .withTypeProvider<FastifyZodOpenApiTypeProvider>()
      .register(budgetPlansRoutes(deps, hooks));
  };
