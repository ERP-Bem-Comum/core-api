import * as z from 'zod/v4';

import { uuidV4 } from '#src/shared/http/uuid-schema.ts';

export const teamMemberSchema = z.object({
  id: z.string(),
  name: z.string(),
  program: z.string().nullable(),
  role: z.string(),
  employmentRelationship: z.string(),
  startOfContract: z.string(),
  registrationStatus: z.string(),
  active: z.boolean(),
  education: z.string().nullable(),
  experienceInPublicSector: z.boolean().nullable(),
  genderIdentity: z.string().nullable(),
  race: z.string().nullable(),
  age: z.number().nullable(),
  generation: z.string(),
  pwdAnswer: z.string().nullable(),
  pwdTypes: z.array(z.string()),
});

export type TeamMemberDto = z.infer<typeof teamMemberSchema>;

export const teamReportResponseSchema = z.object({
  team: z.array(teamMemberSchema),
});

export type TeamReportResponseDto = z.infer<typeof teamReportResponseSchema>;

export const categoryCountSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    count: z.number(),
  })
  .strict();

export type CategoryCountDto = z.infer<typeof categoryCountSchema>;

export const teamDemographicsResponseSchema = z
  .object({
    totalActive: z.number(),
    gender: z.array(categoryCountSchema),
    ageRange: z.array(categoryCountSchema),
    race: z.array(categoryCountSchema),
  })
  .strict();

export type TeamDemographicsResponseDto = z.infer<typeof teamDemographicsResponseSchema>;

export const supplierWithoutContractSchema = z
  .object({
    supplierRef: z.string(),
    name: z.string().nullable(),
    totalCents: z.number(),
    payableCount: z.number(),
    budgetPlanRef: z.string().nullable(),
    budgetPlanName: z.string().nullable(),
  })
  .strict();

export const suppliersWithoutContractQuerySchema = z.object({
  programId: uuidV4().optional(),
  budgetPlanId: uuidV4().optional(),
  costCenterId: uuidV4().optional(),
  categoryId: uuidV4().optional(),
  subCategoryId: uuidV4().optional(),
  dueFrom: z.iso.date().optional(),
  dueTo: z.iso.date().optional(),
});

export type SuppliersWithoutContractQueryDto = z.infer<typeof suppliersWithoutContractQuerySchema>;

export type SupplierWithoutContractDto = z.infer<typeof supplierWithoutContractSchema>;

export const suppliersWithoutContractResponseSchema = z
  .object({
    suppliers: z.array(supplierWithoutContractSchema),
  })
  .strict();

export type SuppliersWithoutContractResponseDto = z.infer<
  typeof suppliersWithoutContractResponseSchema
>;

export const paymentPositionRowSchema = z
  .object({
    supplierRef: z.string().nullable(),
    supplierName: z.string().nullable(),
    costCenterRef: z.string().nullable(),
    costCenterName: z.string().nullable(),
    categoryRef: z.string().nullable(),
    categoryName: z.string().nullable(),
    pendingCents: z.number(),
    paidCents: z.number(),
    overdueCents: z.number(),
  })
  .strict();

export type PaymentPositionRowDto = z.infer<typeof paymentPositionRowSchema>;

export const paymentPositionResponseSchema = z
  .object({
    positions: z.array(paymentPositionRowSchema),
  })
  .strict();

export type PaymentPositionResponseDto = z.infer<typeof paymentPositionResponseSchema>;

export const paymentPositionStatusValues = [
  'Open',
  'Approved',
  'Transmitted',
  'Paid',
  'PartiallyReconciled',
  'Reconciled',
] as const;

export const paymentPositionQuerySchema = z.object({
  budgetPlanRef: uuidV4().optional(),
  dueFrom: z.iso.date().optional(),
  dueTo: z.iso.date().optional(),
  cedenteAccountRef: uuidV4().optional(),
  status: z.enum(paymentPositionStatusValues).optional(),
  costCenterRef: uuidV4().optional(),
  categoryRef: uuidV4().optional(),
  subcategoryRef: uuidV4().optional(),
  supplierRef: uuidV4().optional(),
});

export type PaymentPositionQueryDto = z.infer<typeof paymentPositionQuerySchema>;

export const generalReportStatusValues = [
  'Open',
  'Approved',
  'Transmitted',
  'Paid',
  'PartiallyReconciled',
  'Reconciled',
] as const;

export const generalReportOrderValues = ['dueDate:asc', 'dueDate:desc'] as const;

export const generalReportColumnValues = [
  'code',
  'tipo',
  'dueDate',
  'supplier',
  'costCenter',
  'category',
  'subcategory',
  'value',
  'contract',
  'financier',
  'collaborator',
  'pix',
  'bankInfo',
  'contractNumber',
] as const;

const isKnownColumn = (token: string): boolean =>
  (generalReportColumnValues as readonly string[]).includes(token.trim());

export const generalReportQuerySchema = z.object({
  programId: uuidV4().optional(),
  budgetPlanId: uuidV4().optional(),
  dueFrom: z.iso.date().optional(),
  dueTo: z.iso.date().optional(),
  accountId: uuidV4().optional(),
  costCenterId: uuidV4().optional(),
  categoryId: uuidV4().optional(),
  subCategoryId: uuidV4().optional(),
  entityId: uuidV4().optional(),
  status: z.enum(generalReportStatusValues).optional(),
  search: z.string().min(1).optional(),
  order: z.enum(generalReportOrderValues).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  columns: z
    .string()
    .refine((s) => s.split(',').every((token) => isKnownColumn(token)), {
      message: 'coluna desconhecida em `columns`',
    })
    .optional(),
});

export type GeneralReportQueryDto = z.infer<typeof generalReportQuerySchema>;

export const pixKeyDtoSchema = z.object({
  keyType: z.enum(['cpf', 'cnpj', 'email', 'phone', 'random-key']),
  key: z.string(),
});

export const bankAccountDtoSchema = z.object({
  bank: z.string(),
  agency: z.string(),
  accountNumber: z.string(),
  checkDigit: z.string(),
});

export const generalReportRowSchema = z
  .object({
    payableId: z.string(),
    documentId: z.string(),
    code: z.string().nullable(),
    tipo: z.literal('a-pagar'),
    status: z.string(),
    dueDate: z.string(),
    payeeKind: z.enum(['supplier', 'financier', 'act', 'collaborator']),
    supplierRef: z.string().nullable(),
    supplierName: z.string().nullable(),
    financierName: z.string().nullable(),
    collaboratorName: z.string().nullable(),
    costCenterRef: z.string().nullable(),
    costCenterName: z.string().nullable(),
    categoryRef: z.string().nullable(),
    categoryName: z.string().nullable(),
    subcategoryRef: z.string().nullable(),
    subcategoryName: z.string().nullable(),
    valueCents: z.number(),
    contractRef: z.string().nullable(),
    pixKey: pixKeyDtoSchema.nullable(),
    bankAccount: bankAccountDtoSchema.nullable(),
    contractNumber: z.string().nullable(),
  })
  .strict();

export type GeneralReportRowDto = z.infer<typeof generalReportRowSchema>;

export const generalReportResponseSchema = z
  .object({
    items: z.array(generalReportRowSchema),
    page: z.number(),
    pageSize: z.number(),
    total: z.number(),
  })
  .strict();

export type GeneralReportResponseDto = z.infer<typeof generalReportResponseSchema>;

export const cashflowStatusValues = [
  'Open',
  'Approved',
  'Transmitted',
  'Paid',
  'PartiallyReconciled',
  'Reconciled',
] as const;

export const cashflowQuerySchema = z.object({
  programId: uuidV4().optional(),
  budgetPlanId: uuidV4().optional(),
  dueFrom: z.iso.date().optional(),
  dueTo: z.iso.date().optional(),
  accountId: uuidV4().optional(),
  costCenterId: uuidV4().optional(),
  categoryId: uuidV4().optional(),
  subCategoryId: uuidV4().optional(),
  entityId: uuidV4().optional(),
  status: z.enum(cashflowStatusValues).optional(),
});

export type CashflowQueryDto = z.infer<typeof cashflowQuerySchema>;

export const cashflowRowSchema = z
  .object({
    Category_id: z.string().nullable(),
    Category_name: z.string().nullable(),
    SubCategory_id: z.string().nullable(),
    SubCategory_name: z.string().nullable(),
    REALIZED: z.number(),
    EXPECTED: z.number(),
  })
  .strict();

export type CashflowRowDto = z.infer<typeof cashflowRowSchema>;

export const cashflowResponseSchema = z
  .object({
    Receivables: z.array(cashflowRowSchema),
    Payables: z.array(cashflowRowSchema),
  })
  .strict();

export type CashflowResponseDto = z.infer<typeof cashflowResponseSchema>;

export const cashflowChartRowSchema = cashflowRowSchema
  .extend({ Installments_dueDate: z.iso.date() })
  .strict();

export type CashflowChartRowDto = z.infer<typeof cashflowChartRowSchema>;

export const cashflowChartResponseSchema = z.array(cashflowChartRowSchema);

export type CashflowChartResponseDto = z.infer<typeof cashflowChartResponseSchema>;

export const analysisQuerySchema = z.object({
  dueStart: z.iso.date(),
  dueEnd: z.iso.date(),
  status: z.string().min(1).optional(),
  programId: uuidV4().optional(),
  accountId: uuidV4().optional(),
  categoryId: uuidV4().optional(),
  subCategoryId: uuidV4().optional(),
});

export type AnalysisQueryDto = z.infer<typeof analysisQuerySchema>;

const analysisMonthItemSchema = z.object({ monthYear: z.string(), total: z.number() }).strict();
const analysisCostCenterItemSchema = z
  .object({
    id: z.string().nullable(),
    name: z.string().nullable(),
    total: z.number(),
    itens: z.array(analysisMonthItemSchema),
  })
  .strict();

const analysisGroupSchema = z
  .object({
    id: z.string().nullable(),
    name: z.string().nullable(),
    total: z.number(),
    itens: z.array(analysisMonthItemSchema),
    costCenters: z.array(analysisCostCenterItemSchema),
  })
  .strict();

export const analysisReportResponseSchema = z
  .object({
    totalValueOfPeriod: z.number(),
    data: z.array(analysisGroupSchema),
  })
  .strict();

export type AnalysisReportResponseDto = z.infer<typeof analysisReportResponseSchema>;

export const analysisChartItemSchema = z
  .object({ id: z.string().nullable(), name: z.string().nullable(), total: z.number() })
  .strict();

export const analysisChartResponseSchema = z.array(analysisChartItemSchema);

export type AnalysisChartResponseDto = z.infer<typeof analysisChartResponseSchema>;

export const realizedQuerySchema = z
  .object({
    year: z.coerce.number().int(),
    programId: z.string().min(1).optional(),
    budgetPlanId: z.string().min(1).optional(),
    partnerStateId: z.string().min(1).optional(),
    partnerMunicipalityId: z.string().min(1).optional(),
  })
  .strict();

export type RealizedQueryDto = z.infer<typeof realizedQuerySchema>;

const realizedMonthSchema = z
  .object({
    month: z.number(),
    expected: z.number(),
    realized: z.number(),
    provisioned: z.number(),
  })
  .strict();

const realizedSubCategorySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    totalExpected: z.number(),
    totalRealized: z.number(),
    totalProvisioned: z.number(),
    months: z.array(realizedMonthSchema),
  })
  .strict();

const realizedCategorySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    totalExpected: z.number(),
    totalRealized: z.number(),
    totalProvisioned: z.number(),
    months: z.array(realizedMonthSchema),
    subCategories: z.array(realizedSubCategorySchema),
  })
  .strict();

const realizedCostCenterSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    budgetPlanId: z.string(),
    totalExpected: z.number(),
    totalRealized: z.number(),
    totalProvisioned: z.number(),
    categories: z.array(realizedCategorySchema),
  })
  .strict();

export const realizedReportResponseSchema = z
  .object({
    totalExpected: z.number(),
    totalRealized: z.number(),
    totalProvisioned: z.number(),
    costCenters: z.array(realizedCostCenterSchema),
  })
  .strict();

export type RealizedReportResponseDto = z.infer<typeof realizedReportResponseSchema>;

export const dashboardRealizedQuerySchema = z
  .object({
    budgetPlanId: uuidV4(),
    year: z.coerce.number().int(),
  })
  .strict();

export type DashboardRealizedQueryDto = z.infer<typeof dashboardRealizedQuerySchema>;

const dashboardRealizedPointSchema = z
  .object({
    month: z.number(),
    expectedCents: z.number(),
    realizedCents: z.number(),
  })
  .strict();

export const dashboardRealizedResponseSchema = z
  .object({
    budgetPlanId: z.string(),
    year: z.number(),
    chart: z.array(dashboardRealizedPointSchema).length(12),
  })
  .strict();

export type DashboardRealizedResponseDto = z.infer<typeof dashboardRealizedResponseSchema>;
