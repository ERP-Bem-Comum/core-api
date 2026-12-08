import type { FastifyPluginAsync, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import type {
  FastifyPluginAsyncZodOpenApi,
  FastifyZodOpenApiSchema,
  FastifyZodOpenApiTypeProvider,
} from 'fastify-zod-openapi';

import { ok } from '#src/shared/primitives/result.ts';
import { sendResult } from '#src/shared/http/reply.ts';
import { COLLABORATOR_PERMISSION } from '#src/modules/partners/public-api/permissions.ts';
import { FINANCIAL_PERMISSION } from '#src/modules/financial/public-api/permissions.ts';
import { BUDGET_PLAN_PERMISSION } from '#src/modules/budget-plans/public-api/permissions.ts';
import type { AnalysisFilter } from '../../application/ports/analysis-read.ts';
import type { SuppliersWithoutContractFilter } from '../../application/ports/suppliers-without-contract-read.ts';
import type { PaymentPositionFilter } from '../../application/ports/payment-position-read.ts';
import type { CashflowFilter } from '../../application/ports/cashflow-read.ts';
import type { RealizedFilter } from '../../application/ports/realized-read.ts';
import type {
  GeneralReportFilter,
  GeneralReportPagination,
} from '../../application/ports/general-report-read.ts';

import type { ReportsHttpDeps } from './composition.ts';
import {
  teamToDto,
  teamDemographicsToDto,
  suppliersWithoutContractToDto,
  paymentPositionToDto,
  cashflowToDto,
  cashflowChartToDto,
  analysisToReport,
  analysisToChart,
  realizedToDto,
  dashboardRealizedToDto,
  generalReportToDto,
} from './dto.ts';
import {
  teamReportResponseSchema,
  teamDemographicsResponseSchema,
  suppliersWithoutContractResponseSchema,
  suppliersWithoutContractQuerySchema,
  type SuppliersWithoutContractQueryDto,
  paymentPositionResponseSchema,
  paymentPositionQuerySchema,
  cashflowQuerySchema,
  cashflowResponseSchema,
  cashflowChartResponseSchema,
  analysisQuerySchema,
  analysisReportResponseSchema,
  analysisChartResponseSchema,
  realizedQuerySchema,
  realizedReportResponseSchema,
  dashboardRealizedQuerySchema,
  dashboardRealizedResponseSchema,
  generalReportQuerySchema,
  generalReportResponseSchema,
  type AnalysisQueryDto,
  type PaymentPositionQueryDto,
  type CashflowQueryDto,
  type RealizedQueryDto,
  type GeneralReportQueryDto,
} from './schemas.ts';

const GENERAL_REPORT_DEFAULT_PAGE = 1;
const GENERAL_REPORT_DEFAULT_LIMIT = 50;

const toGeneralReportFilter = (q: GeneralReportQueryDto): GeneralReportFilter => ({
  ...(q.programId !== undefined ? { programRef: q.programId } : {}),
  ...(q.budgetPlanId !== undefined ? { budgetPlanRef: q.budgetPlanId } : {}),
  ...(q.dueFrom !== undefined ? { dueFrom: q.dueFrom } : {}),
  ...(q.dueTo !== undefined ? { dueTo: q.dueTo } : {}),
  ...(q.accountId !== undefined ? { debitAccountRef: q.accountId } : {}),
  ...(q.costCenterId !== undefined ? { costCenterRef: q.costCenterId } : {}),
  ...(q.categoryId !== undefined ? { categoryRef: q.categoryId } : {}),
  ...(q.subCategoryId !== undefined ? { subcategoryRef: q.subCategoryId } : {}),
  ...(q.entityId !== undefined ? { supplierRef: q.entityId } : {}),
  ...(q.status !== undefined ? { status: q.status } : {}),
  ...(q.search !== undefined ? { search: q.search } : {}),
  ...(q.order !== undefined ? { order: q.order } : {}),
});

const toGeneralReportPagination = (q: GeneralReportQueryDto): GeneralReportPagination => ({
  page: q.page ?? GENERAL_REPORT_DEFAULT_PAGE,
  limit: q.limit ?? GENERAL_REPORT_DEFAULT_LIMIT,
});

const toAnalysisFilter = (q: AnalysisQueryDto): AnalysisFilter => ({
  dueStart: q.dueStart,
  dueEnd: q.dueEnd,
  ...(q.status !== undefined ? { status: q.status } : {}),
  ...(q.programId !== undefined ? { programRef: q.programId } : {}),
  ...(q.accountId !== undefined ? { debitAccountRef: q.accountId } : {}),
  ...(q.categoryId !== undefined ? { categoryRef: q.categoryId } : {}),
  ...(q.subCategoryId !== undefined ? { subcategoryRef: q.subCategoryId } : {}),
});

const toSuppliersWithoutContractFilter = (
  q: SuppliersWithoutContractQueryDto,
): SuppliersWithoutContractFilter => ({
  ...(q.programId !== undefined ? { programRef: q.programId } : {}),
  ...(q.budgetPlanId !== undefined ? { budgetPlanRef: q.budgetPlanId } : {}),
  ...(q.costCenterId !== undefined ? { costCenterRef: q.costCenterId } : {}),
  ...(q.categoryId !== undefined ? { categoryRef: q.categoryId } : {}),
  ...(q.subCategoryId !== undefined ? { subcategoryRef: q.subCategoryId } : {}),
  ...(q.dueFrom !== undefined ? { dueFrom: q.dueFrom } : {}),
  ...(q.dueTo !== undefined ? { dueTo: q.dueTo } : {}),
});

const toPaymentPositionFilter = (q: PaymentPositionQueryDto): PaymentPositionFilter => ({
  ...(q.budgetPlanRef !== undefined ? { budgetPlanRef: q.budgetPlanRef } : {}),
  ...(q.dueFrom !== undefined ? { dueFrom: q.dueFrom } : {}),
  ...(q.dueTo !== undefined ? { dueTo: q.dueTo } : {}),
  ...(q.cedenteAccountRef !== undefined ? { cedenteAccountRef: q.cedenteAccountRef } : {}),
  ...(q.status !== undefined ? { status: q.status } : {}),
  ...(q.costCenterRef !== undefined ? { costCenterRef: q.costCenterRef } : {}),
  ...(q.categoryRef !== undefined ? { categoryRef: q.categoryRef } : {}),
  ...(q.subcategoryRef !== undefined ? { subcategoryRef: q.subcategoryRef } : {}),
  ...(q.supplierRef !== undefined ? { supplierRef: q.supplierRef } : {}),
});

const toCashflowFilter = (q: CashflowQueryDto): CashflowFilter => ({
  ...(q.programId !== undefined ? { programRef: q.programId } : {}),
  ...(q.budgetPlanId !== undefined ? { budgetPlanRef: q.budgetPlanId } : {}),
  ...(q.dueFrom !== undefined ? { dueFrom: q.dueFrom } : {}),
  ...(q.dueTo !== undefined ? { dueTo: q.dueTo } : {}),
  ...(q.accountId !== undefined ? { debitAccountRef: q.accountId } : {}),
  ...(q.costCenterId !== undefined ? { costCenterRef: q.costCenterId } : {}),
  ...(q.categoryId !== undefined ? { categoryRef: q.categoryId } : {}),
  ...(q.subCategoryId !== undefined ? { subcategoryRef: q.subCategoryId } : {}),
  ...(q.entityId !== undefined ? { supplierRef: q.entityId } : {}),
  ...(q.status !== undefined ? { status: q.status } : {}),
});

const resolveLabels = async (
  deps: ReportsHttpDeps,
  rows: readonly { budgetPlanRef: string | null }[],
): Promise<ReadonlyMap<string, string>> => {
  const ids = [
    ...new Set(rows.map((r) => r.budgetPlanRef).filter((ref): ref is string => ref !== null)),
  ];
  if (ids.length === 0) return new Map();
  const labelsR = await deps.resolvePlanLabels(ids);
  return labelsR.ok ? labelsR.value : new Map();
};

const toRealizedFilter = (q: RealizedQueryDto): RealizedFilter => ({
  year: q.year,
  ...(q.programId !== undefined ? { programRef: q.programId } : {}),
  ...(q.budgetPlanId !== undefined ? { budgetPlanId: q.budgetPlanId } : {}),
  ...(q.partnerStateId !== undefined ? { partnerStateRef: q.partnerStateId } : {}),
  ...(q.partnerMunicipalityId !== undefined
    ? { partnerMunicipalityRef: q.partnerMunicipalityId }
    : {}),
});

export type ReportsHttpHooks = Readonly<{
  requireAuth: preHandlerAsyncHookHandler;
  authorize: (permissionName: string) => preHandlerAsyncHookHandler;
  hasPermission?: (req: FastifyRequest, permissionName: string) => Promise<boolean>;
}>;

const reportsRoutes =
  (deps: ReportsHttpDeps, hooks: ReportsHttpHooks): FastifyPluginAsyncZodOpenApi =>
  async (scope) => {
    scope.route({
      method: 'GET',
      url: '/reports/team',
      preHandler: [hooks.requireAuth, hooks.authorize(COLLABORATOR_PERMISSION.read)],
      schema: {
        response: { 200: teamReportResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (_req, reply) => {
        const result = await deps.listTeam();
        if (!result.ok) {
          return sendResult(reply, result, { errors: { 'team-report-read-unavailable': 503 } });
        }
        return sendResult(reply, ok(teamToDto(result.value)), { ok: 200 });
      },
    });

    scope.route({
      method: 'GET',
      url: '/reports/team/demographics',
      preHandler: [hooks.requireAuth, hooks.authorize(COLLABORATOR_PERMISSION.read)],
      schema: {
        response: { 200: teamDemographicsResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (_req, reply) => {
        const result = await deps.listTeamDemographics();
        if (!result.ok) {
          return sendResult(reply, result, {
            errors: {
              'team-demographics-read-unavailable': 503,
              'team-demographics-invalid-reference-date': 500,
            },
          });
        }
        return sendResult(reply, ok(teamDemographicsToDto(result.value)), { ok: 200 });
      },
    });

    scope.route({
      method: 'GET',
      url: '/reports/suppliers-without-contract',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        querystring: suppliersWithoutContractQuerySchema,
        response: { 200: suppliersWithoutContractResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.listSuppliersWithoutContract(
          toSuppliersWithoutContractFilter(req.query),
        );
        if (!result.ok) {
          return sendResult(reply, result, {
            errors: { 'suppliers-without-contract-read-unavailable': 503 },
          });
        }
        const labels = await resolveLabels(deps, result.value);
        return sendResult(reply, ok(suppliersWithoutContractToDto(result.value, labels)), {
          ok: 200,
        });
      },
    });

    scope.route({
      method: 'GET',
      url: '/reports/payment-position',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        querystring: paymentPositionQuerySchema,
        response: { 200: paymentPositionResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.listPaymentPosition(toPaymentPositionFilter(req.query));
        if (!result.ok) {
          return sendResult(reply, result, {
            errors: { 'payment-position-read-unavailable': 503 },
          });
        }
        return sendResult(reply, ok(paymentPositionToDto(result.value)), { ok: 200 });
      },
    });

    scope.route({
      method: 'GET',
      url: '/reports/cashflow',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        querystring: cashflowQuerySchema,
        response: { 200: cashflowResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.listCashflow(toCashflowFilter(req.query));
        if (!result.ok) {
          return sendResult(reply, result, {
            errors: { 'cashflow-read-unavailable': 503 },
          });
        }
        return sendResult(reply, ok(cashflowToDto(result.value)), { ok: 200 });
      },
    });

    scope.route({
      method: 'GET',
      url: '/reports/cashflow/chart',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        querystring: cashflowQuerySchema,
        response: { 200: cashflowChartResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.listCashflowChart(toCashflowFilter(req.query));
        if (!result.ok) {
          return sendResult(reply, result, {
            errors: { 'cashflow-read-unavailable': 503 },
          });
        }
        return sendResult(reply, ok(cashflowChartToDto(result.value)), { ok: 200 });
      },
    });

    scope.route({
      method: 'GET',
      url: '/reports/generalReport',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        querystring: generalReportQuerySchema,
        response: { 200: generalReportResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const includeBankData =
          hooks.hasPermission !== undefined
            ? await hooks.hasPermission(req, FINANCIAL_PERMISSION.bankAccountRead)
            : false;
        const result = await deps.listGeneralReport(
          toGeneralReportFilter(req.query),
          toGeneralReportPagination(req.query),
          { includeBankData },
        );
        if (!result.ok) {
          return sendResult(reply, result, {
            errors: { 'general-report-read-unavailable': 503 },
          });
        }
        return sendResult(reply, ok(generalReportToDto(result.value)), { ok: 200 });
      },
    });

    scope.route({
      method: 'GET',
      url: '/reports/analysis/payables',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        querystring: analysisQuerySchema,
        response: { 200: analysisReportResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.listAnalysis(toAnalysisFilter(req.query));
        if (!result.ok) {
          return sendResult(reply, result, { errors: { 'analysis-read-unavailable': 503 } });
        }
        const labels = await resolveLabels(deps, result.value);
        return sendResult(reply, ok(analysisToReport(result.value, labels)), { ok: 200 });
      },
    });

    scope.route({
      method: 'GET',
      url: '/reports/analysis/chart',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        querystring: analysisQuerySchema,
        response: { 200: analysisChartResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.listAnalysis(toAnalysisFilter(req.query));
        if (!result.ok) {
          return sendResult(reply, result, { errors: { 'analysis-read-unavailable': 503 } });
        }
        const labels = await resolveLabels(deps, result.value);
        return sendResult(reply, ok(analysisToChart(result.value, labels)), { ok: 200 });
      },
    });

    scope.route({
      method: 'GET',
      url: '/reports/realized',
      preHandler: [
        hooks.requireAuth,
        hooks.authorize(BUDGET_PLAN_PERMISSION.read),
        hooks.authorize(FINANCIAL_PERMISSION.read),
      ],
      schema: {
        querystring: realizedQuerySchema,
        response: { 200: realizedReportResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.listRealized(toRealizedFilter(req.query));
        if (!result.ok) {
          return sendResult(reply, result, { errors: { 'realized-read-unavailable': 503 } });
        }
        return sendResult(reply, ok(realizedToDto(result.value)), { ok: 200 });
      },
    });

    scope.route({
      method: 'GET',
      url: '/reports/dashboard/realized',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.referenceRead)],
      schema: {
        querystring: dashboardRealizedQuerySchema,
        response: { 200: dashboardRealizedResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.listDashboardRealized({
          budgetPlanId: req.query.budgetPlanId,
          year: req.query.year,
        });
        if (!result.ok) {
          return sendResult(reply, result, {
            errors: { 'dashboard-realized-read-unavailable': 503 },
          });
        }
        return sendResult(reply, ok(dashboardRealizedToDto(result.value)), { ok: 200 });
      },
    });
  };

export const reportsHttpPlugin =
  (deps: ReportsHttpDeps, hooks: ReportsHttpHooks): FastifyPluginAsync =>
  async (app) => {
    await app
      .withTypeProvider<FastifyZodOpenApiTypeProvider>()
      .register(reportsRoutes(deps, hooks));
  };
