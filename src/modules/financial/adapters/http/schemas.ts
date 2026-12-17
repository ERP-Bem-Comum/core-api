import * as z from 'zod/v4';
import { uuidV4 } from '#src/shared/http/uuid-schema.ts';
import { hasAsciiControl } from '#src/shared/utils/string.ts';
import { TIMELINE_EVENT_TYPES } from '../../domain/document/events.ts';

const CONTROL_CHARS_MESSAGE = 'caracteres de controle não são permitidos';

/** Centavos serializados como string decimal de inteiro não-negativo. */
const centsStringSchema = z
  .string()
  .regex(/^\d+$/, 'deve ser string de dígitos representando centavos')
  .max(16, 'valor de centavos excede o limite seguro (máx. 16 dígitos)')
  .refine((s) => Number.isSafeInteger(Number(s)), 'valor de centavos não é um inteiro seguro');

const retentionTypeSchema = z.enum(['ISS', 'IRRF', 'INSS', 'CSRF']);
const registeredTaxTypeSchema = z.enum([
  'ICMS',
  'IPI',
  'PIS',
  'COFINS',
  'CBS',
  'IBS_Municipal',
  'IBS_Estadual',
]);

const retentionItemSchema = z.object({
  type: retentionTypeSchema,
  baseCents: centsStringSchema,
  rateBps: z.number().int().min(0).max(10000),
  valueCents: centsStringSchema,
});

const registeredTaxItemSchema = z.object({
  type: registeredTaxTypeSchema,
  baseCents: centsStringSchema,
  rateBps: z.number().int().min(0).max(10000),
  valueCents: centsStringSchema,
});

const documentTypeSchema = z.enum([
  'NFS-e',
  'DANFE',
  'RPA',
  'Fatura',
  'Boleto',
  'Recibo',
  'Imposto',
]);

const paymentMethodSchema = z.enum([
  'TED',
  'TransferenciaBancaria',
  'PIX',
  'Boleto',
  'CartaoCorporativo',
  'Cambio',
  'GuiaRecolhimento',
  'Outro',
]);

const paymentDetailInput = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine((s) => !hasAsciiControl(s), CONTROL_CHARS_MESSAGE);

/** Body de criação de documento fiscal. */
const createDocumentBodyBaseSchema = z.object({
  type: documentTypeSchema.optional(),
  documentNumber: z.string().min(1).max(60).optional(),
  series: z.string().max(20).optional(),
  supplierRef: uuidV4().optional(),
  payeeKind: z.enum(['supplier', 'financier', 'act', 'collaborator']).optional(),
  approverRef: uuidV4().optional(),
  contractRef: uuidV4().optional(),
  budgetPlanRef: uuidV4().optional(),
  categoryRef: uuidV4().optional(),
  subcategoryRef: uuidV4().optional(),
  costCenterRef: uuidV4().optional(),
  programRef: uuidV4().optional(),
  paymentMethod: paymentMethodSchema.optional(),
  grossValueCents: centsStringSchema.optional(),
  sourceDiscountsCents: centsStringSchema.default('0'),
  discountsCents: centsStringSchema.default('0'),
  penaltyCents: centsStringSchema.default('0'),
  interestCents: centsStringSchema.default('0'),
  retentions: z.array(retentionItemSchema).default([]),
  registeredTaxes: z.array(registeredTaxItemSchema).default([]),
  dueDate: z.iso.date().optional(),
  issueDate: z.iso.date().optional(),
  description: z.string().max(500).optional(),
  accessKey: z
    .string()
    .transform((s) => s.replace(/\D/g, ''))
    .optional(),
  competencia: z.string().optional(),
  contaDebitoRef: uuidV4().optional(),
  paymentDetail: paymentDetailInput.optional(),
  asDraft: z.boolean().default(false),
});

const OPEN_REQUIRED_FIELDS = [
  'type',
  'documentNumber',
  'supplierRef',
  'paymentMethod',
  'grossValueCents',
] as const;

export const createDocumentBodySchema = createDocumentBodyBaseSchema.superRefine((val, ctx) => {
  if (val.asDraft) return;
  for (const field of OPEN_REQUIRED_FIELDS) {
    if (val[field] === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: [field],
        message: 'obrigatório quando asDraft:false',
      });
    }
  }
});

export type CreateDocumentBody = z.infer<typeof createDocumentBodySchema>;

/** Body de salvar de novo um rascunho: o formulário inteiro, com a versão que o usuário abriu. */
export const updateDraftBodySchema = z
  .object({
    version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).meta({
      description: 'Versão do rascunho que o usuário abriu; outra versão gravada recusa com 409',
    }),
    type: documentTypeSchema.nullish(),
    documentNumber: z.string().min(1).max(60).nullish(),
    series: z.string().max(20).nullish(),
    supplierRef: uuidV4().nullish(),
    payeeKind: z.enum(['supplier', 'financier', 'act', 'collaborator']).nullish(),
    approverRef: uuidV4().nullish(),
    contractRef: uuidV4().nullish(),
    budgetPlanRef: uuidV4().nullish(),
    categoryRef: uuidV4().nullish(),
    subcategoryRef: uuidV4().nullish(),
    costCenterRef: uuidV4().nullish(),
    programRef: uuidV4().nullish(),
    paymentMethod: paymentMethodSchema.nullish(),
    grossValueCents: centsStringSchema.nullish(),
    sourceDiscountsCents: centsStringSchema.nullish(),
    discountsCents: centsStringSchema.nullish(),
    penaltyCents: centsStringSchema.nullish(),
    interestCents: centsStringSchema.nullish(),
    retentions: z.array(retentionItemSchema).nullish(),
    registeredTaxes: z.array(registeredTaxItemSchema).nullish(),
    dueDate: z.iso.date().nullish(),
    issueDate: z.iso.date().nullish(),
    description: z.string().max(500).nullish(),
    accessKey: z
      .string()
      .transform((s) => s.replace(/\D/g, ''))
      .nullish(),
    competencia: z.string().nullish(),
    contaDebitoRef: uuidV4().nullish(),
    paymentDetail: paymentDetailInput.nullish(),
  })
  .meta({
    description:
      'Formulário inteiro do rascunho: campo ausente ou nulo fica vazio. Aceita de volta o que o ' +
      'GET do documento devolve.',
  });

export type UpdateDraftBody = z.infer<typeof updateDraftBodySchema>;

/** Body de concluir um rascunho: só a versão, ou a versão com o formulário inteiro corrigido. */
export const submitDraftBodySchema = updateDraftBodySchema.meta({
  description:
    'Só `version` conclui o rascunho como está gravado. Com qualquer outro campo, o corpo é o ' +
    'formulário inteiro corrigido: campo ausente ou nulo fica vazio.',
});

export type SubmitDraftBody = z.infer<typeof submitDraftBodySchema>;

/** Body do ajuste de documento. */
export const adjustDocumentBodySchema = z
  .object({
    version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    grossValueCents: centsStringSchema.optional(),
    sourceDiscountsCents: centsStringSchema.optional(),
    discountsCents: centsStringSchema.optional(),
    penaltyCents: centsStringSchema.optional(),
    interestCents: centsStringSchema.optional(),
    retentions: z.array(retentionItemSchema).optional(),
    dueDate: z.iso.date().optional(),
    description: z.string().max(500).nullable().optional(),
    paymentDetail: paymentDetailInput.nullable().optional(),
    paymentMethod: paymentMethodSchema.optional(),
    taxonomy: z
      .object({
        programRef: uuidV4(),
        budgetPlanRef: uuidV4(),
        costCenterRef: uuidV4(),
        categoryRef: uuidV4(),
        subcategoryRef: uuidV4(),
      })
      .meta({
        description:
          'Categorização (Programa → Plano → Centro de Custo → Categoria → Subcategoria) do documento ' +
          'Aprovado, cascateada aos títulos de imposto. Caminho existente e ativo do plano.',
      })
      .optional(),
  })
  .refine((b) => Object.keys(b).filter((k) => k !== 'version').length > 0, {
    message: 'pelo menos um campo além de version deve ser informado',
  });

export type AdjustDocumentBody = z.infer<typeof adjustDocumentBodySchema>;

/** Body das ações approve / undo-approval — só o optimistic lock. */
export const approveBodySchema = z.object({
  version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

export type ApproveBody = z.infer<typeof approveBodySchema>;

export const cancelDocumentBodySchema = z.object({
  version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

export type CancelDocumentBody = z.infer<typeof cancelDocumentBodySchema>;

export const documentIdParamSchema = z.object({
  id: uuidV4().meta({ description: 'UUID do documento fiscal' }),
});

export const listDocumentsQuerySchema = z.object({
  status: z.enum(['Draft', 'Open', 'Approved', 'Paid', 'Reconciled']).optional(),
  supplierRef: z.union([uuidV4(), z.array(uuidV4()).max(50)]).optional(),
  type: z.union([documentTypeSchema, z.array(documentTypeSchema).max(50)]).optional(),
  dueFrom: z.iso.date().optional(),
  dueTo: z.iso.date().optional(),
  issuedFrom: z.iso.date().optional(),
  issuedTo: z.iso.date().optional(),
  q: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((s) => !hasAsciiControl(s), CONTROL_CHARS_MESSAGE)
    .optional(),
  contractRef: uuidV4().optional(),
  programRef: uuidV4().optional(),
  valorMin: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  valorMax: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  sort: z.enum(['dueDate', 'netValue', 'supplierName']).optional(),
  order: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListDocumentsQuery = z.infer<typeof listDocumentsQuerySchema>;

export const bulkUpdateDueDateBodySchema = z.object({
  items: z
    .array(
      z.object({ id: uuidV4(), version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }),
    )
    .min(1)
    .max(100),
  dueDate: z.iso.date(),
});

export type BulkUpdateDueDateBody = z.infer<typeof bulkUpdateDueDateBodySchema>;

export const bulkUpdateDueDateResponseSchema = z.object({
  results: z.array(
    z.object({
      documentId: uuidV4(),
      outcome: z.enum(['ok', 'not-found', 'version-conflict', 'invalid-state', 'error']),
    }),
  ),
});

const payableResponseSchema = z
  .object({
    id: uuidV4(),
    kind: z.enum(['Parent', 'Child']),
    retentionType: retentionTypeSchema.nullable(),
    valueCents: centsStringSchema,
    status: z.string(),
    paymentMethodChangedAt: z.iso
      .datetime()
      .nullable()
      .meta({
        description:
          '#1057: instante em que a forma de pagamento foi trocada depois da aprovação. ' +
          'Não-nulo = a troca já foi usada (só uma é permitida); null = ainda pode trocar.',
      }),
  })
  .strict();

/** Resposta de criação/escrita (POST/PATCH/approve/undo-approval) — documento + títulos. */
export const documentResponseSchema = z
  .object({
    id: uuidV4(),
    status: z.string(),
    documentNumber: z.string().nullable(),
    series: z.string().nullable(),
    type: z.string().nullable(),
    supplierRef: z.string().nullable(),
    payeeKind: z.string().nullable(),
    approverRef: z.string().nullable(),
    contractRef: z.string().nullable(),
    budgetPlanRef: z.string().nullable(),
    categoryRef: z.string().nullable(),
    subcategoryRef: z.string().nullable(),
    costCenterRef: z.string().nullable(),
    programRef: z.string().nullable(),
    paymentMethod: z.string().nullable(),
    grossValueCents: centsStringSchema.nullable(),
    sourceDiscountsCents: centsStringSchema,
    discountsCents: centsStringSchema,
    penaltyCents: centsStringSchema,
    interestCents: centsStringSchema,
    retentions: z.array(retentionItemSchema),
    registeredTaxes: z.array(registeredTaxItemSchema),
    netValueCents: centsStringSchema.nullable(),
    dueDate: z.string().nullable(),
    issueDate: z.string().nullable(),
    description: z.string().nullable(),
    accessKey: z.string().nullable(),
    competencia: z.string().nullable(),
    contaDebitoRef: z.string().nullable(),
    paymentDetail: z.string().nullable(),
    payables: z.array(payableResponseSchema),
    version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).meta({
      description:
        'Versão atual do documento (optimistic lock) — reenvie no próximo PATCH/approve/undo-approval',
    }),
    payeeBank: z
      .object({
        bankAccount: z
          .object({
            bank: z.string().max(80),
            agency: z.string().max(10),
            accountNumber: z.string().max(20),
            checkDigit: z.string().max(2),
          })
          .strict()
          .nullable(),
        pixKey: z
          .object({
            keyType: z.enum(['cpf', 'cnpj', 'email', 'phone', 'random-key']),
            key: z.string().max(80),
          })
          .strict()
          .nullable(),
        document: z.string().max(14).nullable(),
      })
      .strict()
      .nullable(),
    attachment: z
      .object({
        fileName: z.string(),
        mimeType: z.string(),
        sizeBytes: z.number().int().min(0),
        url: z.string(),
      })
      .strict()
      .nullable(),
  })
  .strict();

export type DocumentResponseDto = z.infer<typeof documentResponseSchema>;

/** Item resumido na listagem. */
export const documentSummarySchema = z
  .object({
    id: uuidV4(),
    status: z.string(),
    documentNumber: z.string().nullable(),
    type: z.string().nullable(),
    supplierRef: z.string().nullable(),
    series: z.string().max(20).nullable(),
    grossValueCents: centsStringSchema.nullable(),
    paymentMethod: paymentMethodSchema.nullable(),
    contractRef: z.string().max(36).nullable(),
    netValueCents: centsStringSchema.nullable(),
    dueDate: z.string().nullable(),
    issueDate: z.string().nullable(),
    version: z
      .number()
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER)
      .meta({ description: 'Versão atual (optimistic lock) para ações inline' }),
    supplierName: z.string().nullable(),
    supplierDocument: z.string().nullable(),
  })
  .strict();

export type DocumentSummaryDto = z.infer<typeof documentSummarySchema>;

/** Response do GET /documents — lista paginada. */
export const documentListResponseSchema = z.object({
  items: z.array(documentSummarySchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});

export type DocumentListResponseDto = z.infer<typeof documentListResponseSchema>;

/** Uma entrada da trilha por-campo (Time Travel). */
export const timelineEntrySchema = z
  .object({
    eventType: z.enum(TIMELINE_EVENT_TYPES).meta({
      description: 'Tipo do evento de domínio que originou esta entrada na trilha',
    }),
    target: z
      .object({
        kind: z.enum(['Document', 'Payable']).meta({
          description: 'Entidade afetada pelo evento — documento principal ou título filho',
        }),
        id: uuidV4().meta({
          description: 'UUID da entidade afetada (Document.id ou Payable.id)',
        }),
      })
      .strict(),
    occurredAt: z.iso.datetime().meta({
      description: 'Instante UTC em que o evento ocorreu (ISO-8601 com offset)',
    }),
    actor: uuidV4().nullable().meta({
      description: 'UUID do usuário responsável pela ação; nulo em ações automáticas do sistema',
    }),
    reason: z.string().max(500).nullable().meta({
      description:
        'Motivo informado na ação (desfazer baixa/transmissão exigem; baixa manual aceita); nulo nas demais',
    }),
    changes: z
      .array(
        z
          .object({
            field: z.string().max(60).meta({
              description: 'Nome do campo de domínio alterado (espelha varchar(60) no storage)',
            }),
            before: z.string().max(65535).nullable().meta({
              description: 'Valor anterior serializado; null se o campo não existia (limite TEXT)',
            }),
            after: z.string().max(65535).nullable().meta({
              description: 'Valor novo serializado; null se o campo foi removido (limite TEXT)',
            }),
          })
          .strict(),
      )
      .meta({
        description:
          'Lista de campos alterados com o valor anterior e o novo valor serializados como string',
      }),
  })
  .strict();

/** Response do GET /documents/:id/timeline. */
export const documentTimelineResponseSchema = z
  .object({
    entries: z.array(timelineEntrySchema),
  })
  .strict();

export type DocumentTimelineResponseDto = z.infer<typeof documentTimelineResponseSchema>;

/** Body de importação de extrato. */
export const importBankStatementBodySchema = z.object({
  debitAccountRef: uuidV4(),
  format: z.enum(['OFX', 'CSV', 'PDF']),
  content: z.string().min(1).max(5_000_000),
  fileName: z.string().min(1).max(255).optional(),
});

export type ImportBankStatementBody = z.infer<typeof importBankStatementBodySchema>;

export const bankStatementIdParamSchema = z.object({
  id: uuidV4().meta({ description: 'UUID do extrato bancário' }),
});

/** Response da importação (201). */
export const importBankStatementResponseSchema = z.object({
  statementId: uuidV4(),
  imported: z.number().int().min(0),
  duplicatesDiscarded: z.number().int().min(0),
  period: z.object({
    start: z.iso.datetime(),
    end: z.iso.datetime(),
  }),
});

export type ImportBankStatementResponseDto = z.infer<typeof importBankStatementResponseSchema>;

const statementTransactionSchema = z
  .object({
    id: uuidV4(),
    fitid: z.string(),
    date: z.iso.datetime(),
    movement: z.enum(['Debit', 'Credit']),
    entryType: z.string(),
    payeeName: z.string(),
    memo: z.string(),
    valueCents: z.string(),
    balanceAfterCents: z.string(),
    reconciliationStatus: z.enum(['Pending', 'Reconciled', 'ManualEntry']),
  })
  .strict();

export const statementTransactionsResponseSchema = z
  .object({
    items: z.array(statementTransactionSchema),
  })
  .strict();

export type StatementTransactionsResponseDto = z.infer<typeof statementTransactionsResponseSchema>;

export const confirmReconciliationBodySchema = z.object({
  transactionId: uuidV4(),
  payableIds: z.array(uuidV4()).min(1).max(100),
  allocations: z
    .array(
      z.object({
        payableId: uuidV4(),
        reconciledValueCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
      }),
    )
    .min(1)
    .max(100)
    .optional(),
  difference: z
    .object({
      valueCents: z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
      treatment: z.enum(['Interest', 'Penalty', 'Discount', 'Fee', 'Partial']),
      categoryRef: z.string().min(1).max(64).optional(),
      costCenterRef: z.string().min(1).max(64).optional(),
      note: z.string().min(1).max(500).optional(),
    })
    .optional(),
  taxonomy: z
    .object({
      programRef: uuidV4(),
      budgetPlanRef: uuidV4(),
      costCenterRef: uuidV4(),
      categoryRef: uuidV4(),
      subcategoryRef: uuidV4(),
    })
    .meta({
      description:
        'Reclassificação dos 5 níveis (Programa → Plano → Centro de Custo → Categoria → Subcategoria). ' +
        'Aplicada ao título líquido e cascateada aos títulos de retenção do mesmo documento. ' +
        'Os 5 refs devem formar um caminho existente e ativo do plano; caso contrário a conciliação é recusada.',
    })
    .optional(),
});

export type ConfirmReconciliationBody = z.infer<typeof confirmReconciliationBodySchema>;

export const reconciliationIdParamSchema = z.object({
  id: uuidV4().meta({ description: 'UUID da conciliação' }),
});

export const undoReconciliationBodySchema = z.object({
  reason: z.string().min(1).max(500).optional(),
});

export type UndoReconciliationBody = z.infer<typeof undoReconciliationBodySchema>;

export const confirmReconciliationResponseSchema = z.object({
  reconciliationId: uuidV4(),
  type: z.enum(['Individual', 'Multiple', 'Partial']),
  itemCount: z.number().int().min(1),
});

export const undoReconciliationResponseSchema = z.object({
  reconciliationId: uuidV4(),
  status: z.literal('Undone'),
});

export const paidPayablesQuerySchema = z.object({
  status: z.literal('Paid'),
});

const paidPayableSchema = z
  .object({
    id: uuidV4(),
    documentId: uuidV4(),
    valueCents: z.string(),
    dueDate: z.string(),
    paymentMethod: z.string(),
    kind: z.enum(['Parent', 'Child']),
    programRef: z.string().nullable(),
    budgetPlanRef: z.string().nullable(),
    costCenterRef: z.string().nullable(),
    categoryRef: z.string().nullable(),
    subcategoryRef: z.string().nullable(),
  })
  .strict();

export const paidPayablesResponseSchema = z
  .object({
    items: z.array(paidPayableSchema),
  })
  .strict();

export type PaidPayablesResponseDto = z.infer<typeof paidPayablesResponseSchema>;

export const statementTransactionIdParamSchema = z.object({
  id: uuidV4().meta({ description: 'UUID da transação de extrato' }),
});

const matchSuggestionSchema = z.object({
  payableId: uuidV4(),
  score: z.number().int().min(0).max(100),
  band: z.enum(['alta', 'media']),
  criteria: z.object({
    payeeMatch: z.boolean(),
    exactValue: z.boolean(),
    dateD0: z.boolean(),
    memoRef: z.boolean(),
    supplierOpenCount: z.number().int().min(0),
  }),
  criteriaBreakdown: z.array(
    z.object({
      criterion: z.enum(['exactValue', 'payeeMatch', 'dateD0', 'memoRef', 'supplierOpen']),
      weight: z.number().int().min(0).max(100),
      result: z.enum(['ok', 'parcial', 'falha']),
      detail: z.string(),
    }),
  ),
});

export const suggestionsResponseSchema = z.object({
  suggestions: z.array(matchSuggestionSchema),
});

export type SuggestionsResponseDto = z.infer<typeof suggestionsResponseSchema>;

const counterpartSuggestionSchema = z.object({
  counterpartId: uuidV4(),
  originAccountRef: uuidV4(),
  valueCents: centsStringSchema,
  expectedDate: z.string(),
  score: z.number().int().min(0).max(100),
});

export const counterpartSuggestionsResponseSchema = z.object({
  suggestions: z.array(counterpartSuggestionSchema),
});

export type CounterpartSuggestionsResponseDto = z.infer<
  typeof counterpartSuggestionsResponseSchema
>;

export const confirmCounterpartBodySchema = z.object({
  transactionId: uuidV4(),
  counterpartId: uuidV4(),
});

export type ConfirmCounterpartBody = z.infer<typeof confirmCounterpartBodySchema>;

export const confirmCounterpartResponseSchema = z.object({
  reconciliationId: uuidV4(),
  counterpartId: uuidV4(),
});

export const rejectSuggestionBodySchema = z.object({
  payableId: uuidV4(),
});

export type RejectSuggestionBody = z.infer<typeof rejectSuggestionBodySchema>;

export const rejectSuggestionResponseSchema = z.object({
  transactionId: uuidV4(),
  payableId: uuidV4(),
});

const manualEntryTypeSchema = z.enum([
  'Payment',
  'Receipt',
  'Transfer',
  'FeePenaltyInterest',
  'Investment',
  'Redemption',
]);

export const manualEntryBodySchema = z.object({
  type: manualEntryTypeSchema,
  supplierRef: uuidV4().optional(),
  budgetPlanRef: uuidV4().optional(),
  subcategoryRef: uuidV4().optional(),
  categoryRef: uuidV4().optional(),
  costCenterRef: uuidV4().optional(),
  programRef: uuidV4().optional(),
  description: z.string().min(1).max(500).optional(),
  destinationAccountRef: uuidV4().optional(),
  productLabel: z.string().min(1).max(120).optional(),
  documentNumber: z.string().min(1).max(60).optional(),
  documentType: documentTypeSchema.optional(),
  issueDate: z.iso.date().optional(),
  documentValueCents: centsStringSchema.optional(),
});

export type ManualEntryBody = z.infer<typeof manualEntryBodySchema>;

export const manualEntryResponseSchema = z.object({
  reconciliationId: uuidV4(),
  type: z.literal('ManualEntry'),
  manualEntryId: uuidV4(),
  budgetPlanRef: z.string().nullable(),
  subcategoryRef: z.string().nullable(),
  documentNumber: z.string().nullable(),
  documentType: z.string().nullable(),
  issueDate: z.string().nullable(),
  documentValueCents: z.string(),
});

export const batchBodySchema = z.object({
  transactionIds: z.array(uuidV4()).min(1).max(500),
  template: manualEntryBodySchema,
});

export type BatchBody = z.infer<typeof batchBodySchema>;

export const batchResponseSchema = z.object({
  created: z.number().int().min(0),
  reconciliationIds: z.array(uuidV4()),
  failed: z.array(z.object({ transactionId: uuidV4(), error: z.string() })),
});

export const closePeriodBodySchema = z.object({
  debitAccountRef: uuidV4(),
  periodStart: z.iso.date(),
  periodEnd: z.iso.date(),
});

export type ClosePeriodBody = z.infer<typeof closePeriodBodySchema>;

export const closePeriodResponseSchema = z.object({
  periodId: uuidV4(),
  status: z.literal('Closed'),
});

export const reopenPeriodResponseSchema = z.object({
  periodId: uuidV4(),
  status: z.literal('Open'),
});

export const reconciliationPeriodIdParamSchema = z.object({
  id: uuidV4().meta({ description: 'UUID do período de conciliação' }),
});

export const exportReconciliationQuerySchema = z.object({
  format: z.enum(['ofx', 'csv', 'csv-nibo']).meta({
    description:
      'Formato de exportação: ofx (padrão bancário), csv (genérico), csv-nibo (layout reimportável no Nibo)',
  }),
});

export const exportReconciliationByRangeQuerySchema = z.object({
  debitAccountRef: uuidV4(),
  periodStart: z.iso.date(),
  periodEnd: z.iso.date(),
  format: z.enum(['ofx', 'csv', 'csv-nibo']).meta({
    description: 'ofx | csv | csv-nibo',
  }),
});

export type ExportReconciliationByRangeQuery = z.infer<
  typeof exportReconciliationByRangeQuerySchema
>;

const accountTypeSchema = z.enum(['corrente', 'poupanca', 'investimento', 'cartao', 'outro']);

export const createCedenteAccountBodySchema = z.object({
  bankCode: z.string().min(1).max(10),
  bankName: z.string().min(1).max(120).optional(),
  type: accountTypeSchema,
  typeLabel: z.string().min(1).max(120).optional(),
  agency: z.string().min(1).max(10),
  agencyDigit: z
    .string()
    .max(1)
    .optional()
    .meta({ description: 'Dígito verificador da agência (posição 058 do CNAB). Sem separador.' }),
  accountNumber: z.string().min(1).max(20),
  accountDigit: z.string().max(2),
  convenio: z.string().max(20).optional(),
  document: z.string().min(1).max(18),
  nickname: z.string().min(1).max(120).optional(),
  openingBalanceCents: centsStringSchema.optional(),
  openingBalanceDate: z.iso.date().optional(),
});

export type CreateCedenteAccountBody = z.infer<typeof createCedenteAccountBodySchema>;

export const editCedenteAccountBodySchema = z.object({
  convenio: z.string().max(20).optional(),
  bankCode: z.string().min(1).max(10).optional(),
  agency: z.string().min(1).max(10).optional(),
  agencyDigit: z.string().max(1).optional(),
  accountNumber: z.string().min(1).max(20).optional(),
  accountDigit: z.string().max(2).optional(),
  type: accountTypeSchema.optional(),
  typeLabel: z.string().min(1).max(120).optional(),
  nickname: z.string().min(1).max(120).optional(),
  bankName: z.string().min(1).max(120).optional(),
  openingBalanceCents: centsStringSchema.optional(),
  openingBalanceDate: z.iso.date().optional(),
});

export const cedenteAccountIdParamSchema = z.object({
  id: uuidV4().meta({ description: 'UUID da conta-cedente' }),
});

export const cedenteAccountResponseSchema = z
  .object({
    id: uuidV4(),
    bankCode: z.string(),
    bankName: z.string().nullable(),
    type: z.string().nullable(),
    typeLabel: z.string().nullable(),
    agency: z.string(),
    agencyDigit: z.string().nullable(),
    accountNumber: z.string(),
    accountDigit: z.string(),
    convenio: z.string(),
    document: z.string(),
    status: z.string(),
    nickname: z.string().nullable(),
    openingBalanceCents: z.string().nullable(),
    openingBalanceDate: z.string().nullable(),
  })
  .strict();

export const cedenteAccountListItemSchema = cedenteAccountResponseSchema.extend({
  currentBalanceCents: z.string(),
});

export const cedenteAccountListResponseSchema = z.array(cedenteAccountListItemSchema);

export const cedenteAccountListQuerySchema = z.object({
  status: z.enum(['active', 'all']).optional(),
});

export type CedenteAccountResponseDto = z.infer<typeof cedenteAccountResponseSchema>;
export type CedenteAccountListItemDto = z.infer<typeof cedenteAccountListItemSchema>;

export const categoryResponseSchema = z.object({
  id: uuidV4(),
  name: z.string(),
  group: z.enum(['despesa', 'receita', 'ajuste']),
  parentId: uuidV4().nullable(),
  costCenterId: uuidV4().nullable(),
});

export const categoryListResponseSchema = z.array(categoryResponseSchema);

export type CategoryResponseDto = z.infer<typeof categoryResponseSchema>;

export const costCenterResponseSchema = z.object({
  id: uuidV4(),
  code: z.string(),
  name: z.string(),
});

export const costCenterListResponseSchema = z.array(costCenterResponseSchema);

export type CostCenterResponseDto = z.infer<typeof costCenterResponseSchema>;

export const programResponseSchema = z.object({
  id: uuidV4(),
  name: z.string(),
});

export const programListResponseSchema = z.array(programResponseSchema);

export type ProgramResponseDto = z.infer<typeof programResponseSchema>;

export const documentTypeMetadataResponseSchema = z.object({
  type: documentTypeSchema.meta({ description: 'Tipo do documento fiscal' }),
  allowedRetentions: z
    .array(retentionTypeSchema)
    .meta({ description: 'Retenções permitidas para este tipo (vazio = nenhuma)' }),
  accessKeyRequired: z
    .boolean()
    .meta({ description: 'Se a chave de acesso (44 dígitos) é exigida para este tipo' }),
  suggestedPaymentMethod: paymentMethodSchema
    .nullable()
    .meta({ description: 'Forma de pagamento sugerida; null = sem sugestão fixa' }),
});

export const documentTypeMetadataListResponseSchema = z.array(documentTypeMetadataResponseSchema);

/** Critério de identidade fiscal que casou: chave de acesso ou fornecedor + tipo + número + série. */
export const duplicateReasonSchema = z.enum(['access-key', 'number']);

export type DuplicateReason = z.infer<typeof duplicateReasonSchema>;

/** Motivo de um 409 nas rotas de escrita de documento. */
export const conflictReasonSchema = z.enum(['duplicate', 'changed-by-other', 'already-submitted']);

export type ConflictReason = z.infer<typeof conflictReasonSchema>;

/** Envelope de erro 409 das rotas de escrita de documento. */
export const writeConflictResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    conflictReason: conflictReasonSchema.optional().meta({
      description:
        'duplicate: a nota já foi lançada; changed-by-other: outra pessoa gravou depois da versão ' +
        'aberta; already-submitted: o rascunho já foi concluído. Ausente nos demais conflitos',
    }),
    duplicateReason: duplicateReasonSchema.optional().meta({
      description:
        'Presente só na recusa por documento duplicado: o critério de identidade fiscal que casou',
    }),
    existingDocumentId: z
      .string()
      .optional()
      .meta({ description: 'Documento já lançado com a mesma identidade fiscal' }),
  }),
});

/** Motivo de um 422 que o front precisa tratar sem ler a mensagem. */
export const rejectionReasonSchema = z.enum([
  'incomplete',
  'debit-account-closed',
  'debit-account-not-found',
]);

export type RejectionReason = z.infer<typeof rejectionReasonSchema>;

/** Campo do formulário exigido para concluir um rascunho. */
export const missingFieldSchema = z.enum([
  'type',
  'documentNumber',
  'supplierRef',
  'paymentMethod',
  'grossValueCents',
  'dueDate',
  'accessKey',
]);

export type MissingField = z.infer<typeof missingFieldSchema>;

/** Envelope de erro 422 das rotas que lançam documento. */
export const launchRejectionResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    rejectionReason: rejectionReasonSchema.optional().meta({
      description:
        'incomplete: faltam campos; debit-account-closed: a conta-débito está encerrada; ' +
        'debit-account-not-found: a conta-débito não existe. Ausente nas demais recusas',
    }),
    missingFields: z.array(missingFieldSchema).optional().meta({
      description: 'Presente só em `incomplete`, ao concluir um rascunho: os campos que faltam',
    }),
  }),
});

export const duplicateCheckQuerySchema = z.object({
  type: documentTypeSchema.meta({ description: 'Tipo do documento fiscal' }),
  supplierRef: uuidV4().optional(),
  documentNumber: z.string().min(1).max(60).optional(),
  series: z.string().max(20).optional(),
  accessKey: z
    .string()
    .max(60)
    .optional()
    .meta({ description: 'Chave de acesso da DANFE; espaços e máscara são ignorados' }),
  documentId: uuidV4()
    .optional()
    .meta({ description: 'Documento em edição — não conta como duplicata de si mesmo' }),
});

export const duplicateCheckResponseSchema = z.object({
  duplicate: z.boolean(),
  reason: duplicateReasonSchema.nullable().meta({
    description: 'Critério que casou: chave de acesso ou fornecedor + tipo + número + série',
  }),
  existingDocumentId: z
    .string()
    .nullable()
    .meta({ description: 'Documento já lançado com a mesma identidade fiscal' }),
  message: z.string().nullable().meta({ description: 'Aviso ao operador, em PT-BR' }),
});

export type DuplicateCheckResponseDto = z.infer<typeof duplicateCheckResponseSchema>;

export type DocumentTypeMetadataResponseDto = z.infer<typeof documentTypeMetadataResponseSchema>;

export const recentPaymentSchema = z
  .object({
    payableId: uuidV4(),
    documentId: uuidV4(),
    supplierRef: z.string().nullable(),
    debitAccountRef: z.string().nullable(),
    valueCents: centsStringSchema,
    paidAt: z.iso.date().nullable(),
  })
  .strict();

export const recentPaymentsResponseSchema = z.array(recentPaymentSchema);

export type RecentPaymentDto = z.infer<typeof recentPaymentSchema>;

export const noContractSupplierSchema = z
  .object({
    supplierRef: z.string(),
    name: z.string().nullable(),
    totalCents: z.number(),
  })
  .strict();

export const noContractSuppliersResponseSchema = z
  .object({
    suppliers: z.array(noContractSupplierSchema),
  })
  .strict();

export type NoContractSupplierDto = z.infer<typeof noContractSupplierSchema>;
export type NoContractSuppliersResponseDto = z.infer<typeof noContractSuppliersResponseSchema>;

const variationPercentageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('value'), percent: z.number() }).strict(),
  z.object({ kind: z.literal('no-change') }).strict(),
  z.object({ kind: z.literal('new') }).strict(),
]);

export const dashboardCostCentersResponseSchema = z
  .object({
    totalExpenses: z.number(),
    variation: z
      .object({
        absoluteCents: z.number(),
        percentage: variationPercentageSchema,
      })
      .strict(),
    topCostCenter: z
      .object({
        ref: z.string().nullable(),
        name: z.string().nullable(),
        totalCents: z.number(),
      })
      .strict()
      .nullable(),
    distribution: z.array(
      z
        .object({
          ref: z.string().nullable(),
          name: z.string().nullable(),
          totalCents: z.number(),
          percentage: z.number(),
        })
        .strict(),
    ),
  })
  .strict();

export type DashboardCostCentersResponseDto = z.infer<typeof dashboardCostCentersResponseSchema>;

export const accountStatementQuerySchema = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
  filter: z.enum(['all', 'in', 'out', 'reconciled', 'pending']).optional(),
  include: z.literal('reconciliation').optional(),
});

const statementLineReconciliationSchema = z
  .object({
    reconciliationId: z.string(),
    titles: z.array(
      z
        .object({
          payableId: z.string(),
          documentNumber: z.string().nullable(),
          payeeName: z.string().nullable(),
          retentionType: z.string().nullable(),
          dueDate: z.iso.date().nullable(),
          reconciledValueCents: z.string(),
        })
        .strict(),
    ),
  })
  .strict();

const statementViewLineSchema = z
  .object({
    id: z.string(),
    date: z.iso.datetime(),
    movement: z.enum(['Debit', 'Credit']),
    entryType: z.string(),
    payeeName: z.string(),
    memo: z.string(),
    valueCents: z.string(),
    runningBalanceCents: z.string(),
    reconciliationStatus: z.enum(['Pending', 'Reconciled', 'ManualEntry']),
    reconciliation: statementLineReconciliationSchema.nullable().optional(),
  })
  .strict();

const statementViewDaySchema = z
  .object({
    date: z.string(),
    lines: z.array(statementViewLineSchema),
    inCents: z.string(),
    outCents: z.string(),
    dayBalanceCents: z.string(),
  })
  .strict();

export const accountStatementResponseSchema = z
  .object({
    openingBalanceCents: z.string(),
    closingBalanceCents: z.string(),
    counters: z.object({
      all: z.number().int().min(0),
      in: z.number().int().min(0),
      out: z.number().int().min(0),
      reconciled: z.number().int().min(0),
      pending: z.number().int().min(0),
    }),
    days: z.array(statementViewDaySchema),
    companyName: z.string().optional(),
  })
  .strict();

export type AccountStatementResponseDto = z.infer<typeof accountStatementResponseSchema>;

export const transactionReconciliationResponseSchema = z
  .object({
    id: uuidV4(),
    transactionId: uuidV4(),
    type: z.enum(['Individual', 'Multiple', 'Partial', 'ManualEntry']),
    status: z.enum(['Active', 'Undone']),
    reconciledBy: z.string(),
    reconciledByName: z.string().nullable(),
    reconciledAt: z.iso.datetime(),
    differenceCents: z.string().nullable(),
    items: z.array(z.object({ payableId: uuidV4(), reconciledValueCents: z.string() }).strict()),
    category: z.string().nullable(),
    taxonomy: z
      .object({
        programRef: z.string().nullable(),
        budgetPlanRef: z.string().nullable(),
        costCenterRef: z.string().nullable(),
        categoryRef: z.string().nullable(),
        subcategoryRef: z.string().nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict();

export type TransactionReconciliationResponseDto = z.infer<
  typeof transactionReconciliationResponseSchema
>;

export const reconciliationPeriodsQuerySchema = z.object({
  debitAccountRef: uuidV4(),
});

const reconciliationPeriodItemSchema = z
  .object({
    id: uuidV4(),
    debitAccountRef: z.string(),
    periodStart: z.iso.date(),
    periodEnd: z.iso.date(),
    status: z.enum(['Open', 'Closed']),
    closedAt: z.iso.datetime().nullable(),
    closedBy: z.string().nullable(),
    closedByName: z.string().nullable(),
  })
  .strict();

export const reconciliationPeriodsResponseSchema = z.array(reconciliationPeriodItemSchema);

export type ReconciliationPeriodsResponseDto = z.infer<typeof reconciliationPeriodsResponseSchema>;

export const statementSuggestionsResponseSchema = z.object({
  items: z.array(
    z.object({
      transactionId: uuidV4(),
      topBand: z.enum(['alta', 'media']).nullable(),
      topScore: z.number().int().min(0).max(100).nullable(),
    }),
  ),
});

export type StatementSuggestionsResponseDto = z.infer<typeof statementSuggestionsResponseSchema>;

export const listPayablesQuerySchema = z.object({
  status: z
    .enum(['Draft', 'Open', 'Approved', 'Transmitted', 'Refused', 'Paid', 'Reconciled'])
    .optional(),
  documentType: documentTypeSchema.optional(),
  supplierRef: uuidV4().optional(),
  dueFrom: z.iso.date().optional(),
  dueTo: z.iso.date().optional(),
  issuedFrom: z.iso.date().optional(),
  issuedTo: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListPayablesQuery = z.infer<typeof listPayablesQuerySchema>;

export const payableSummarySchema = z
  .object({
    payableId: uuidV4(),
    documentId: uuidV4(),
    documentNumber: z.string().nullable(),
    series: z.string().nullable(),
    documentType: z.string().nullable(),
    kind: z.string(),
    retentionType: z.string().nullable(),
    valueCents: centsStringSchema,
    dueDate: z.string(),
    status: z.string(),
    supplierRef: z.string().nullable(),
    contractRef: z.string().nullable(),
    issueDate: z.string().nullable(),
    paymentMethod: z.string().nullable(),
    version: z.number().int(),
    grossValueCents: z.string().nullable(),
    netValueCents: z.string().nullable(),
    paidAt: z.string().nullable(),
  })
  .strict();

export type PayableSummaryDto = z.infer<typeof payableSummarySchema>;

export const payableListResponseSchema = z
  .object({
    items: z.array(payableSummarySchema),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
  })
  .strict();

export const payableCountsQuerySchema = z.object({
  documentType: documentTypeSchema.optional(),
  supplierRef: uuidV4().optional(),
  dueFrom: z.iso.date().optional(),
  dueTo: z.iso.date().optional(),
  issuedFrom: z.iso.date().optional(),
  issuedTo: z.iso.date().optional(),
});

export type PayableCountsQuery = z.infer<typeof payableCountsQuerySchema>;

export const payableCountsResponseSchema = z
  .object({
    total: z.number().int().nonnegative(),
    draft: z.number().int().nonnegative(),
    byStatus: z.record(z.string(), z.number().int().nonnegative()),
  })
  .strict();

export const payablesBatchBodySchema = z.object({
  refs: z.array(uuidV4()).min(1).max(200),
});

export const payableBatchItemSchema = z
  .object({
    ref: uuidV4(),
    documentId: uuidV4(),
    documentNumber: z.string().nullable(),
    documentType: z.string().nullable(),
    valueCents: centsStringSchema,
    dueDate: z.string(),
    status: z.string(),
    paymentMethod: z.string().nullable(),
    supplierRef: z.string().nullable(),
    supplierName: z.string().nullable(),
    supplierDocument: z.string().nullable(),
  })
  .strict();

export type PayableBatchItemDto = z.infer<typeof payableBatchItemSchema>;

export const payablesBatchResponseSchema = z
  .object({
    items: z.array(payableBatchItemSchema),
    missing: z.array(uuidV4()),
  })
  .strict();

export const documentsBatchBodySchema = z.object({
  refs: z.array(uuidV4()).min(1).max(200),
});

export const documentBatchItemSchema = z
  .object({
    ref: uuidV4(),
    documentNumber: z.string().nullable(),
    type: z.string().nullable(),
    status: z.string(),
    supplierRef: z.string().nullable(),
    supplierName: z.string().nullable(),
    supplierDocument: z.string().nullable(),
    netValueCents: centsStringSchema.nullable(),
    dueDate: z.string().nullable(),
  })
  .strict();

export type DocumentBatchItemDto = z.infer<typeof documentBatchItemSchema>;

export const documentsBatchResponseSchema = z
  .object({
    items: z.array(documentBatchItemSchema),
    missing: z.array(uuidV4()),
  })
  .strict();

export const documentPayableParamsSchema = z.object({
  id: uuidV4().meta({ description: 'UUID do documento' }),
  payableId: uuidV4().meta({ description: 'UUID do título (payable)' }),
});

export const manualPaymentBodySchema = z.object({
  version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  paidAt: z.iso.date().optional(),
  reason: z.string().min(1).max(500).optional(),
});

export const undoPayableBodySchema = z.object({
  version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  reason: z.string().trim().min(1).max(500).meta({
    description: 'Motivo do desfazimento — obrigatório, registrado no Histórico do documento',
  }),
});

export const updatePayableDueDateBodySchema = z.object({
  version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  dueDate: z.iso.date(),
  expectedDueDate: z.iso.date().meta({
    description:
      'Vencimento atual do título, como exibido ao usuário. A alteração é recusada com 409 se outro operador já houver reagendado este título.',
  }),
});

/** Allowlist de mimeType do ingest — PDF (parser nativo) + XML (NFS-e/NF-e). */
export const INGEST_MIME_ALLOWLIST = ['application/pdf', 'text/xml', 'application/xml'] as const;

/** Query de `POST /documents/ingest` — metadados do upload (o corpo é o binário). */
export const ingestDocumentQuerySchema = z.object({
  fileName: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[^/\\:*?"<>|]+$/, 'fileName contém caractere inválido')
    .refine((f) => f !== '.' && f !== '..', 'fileName inválido'),
  mimeType: z.enum(INGEST_MIME_ALLOWLIST),
});

/** Corpo binário (Buffer em runtime via addContentTypeParser); documentado como binário no OpenAPI. */
export const octetStreamIngestBody = (): { content: Record<string, { schema: z.ZodType }> } => ({
  content: {
    'application/octet-stream': {
      schema: z.instanceof(Buffer).meta({
        type: 'string',
        format: 'binary',
        description: 'Bytes do documento fiscal (PDF/XML)',
      }),
    },
  },
});

/** Aviso de que a nota já foi lançada, com o documento que a ocupa. */
export const duplicateNoticeSchema = z.object({
  reason: duplicateReasonSchema,
  existingDocumentId: z.string(),
  message: z.string().meta({ description: 'Aviso ao operador, em PT-BR' }),
});

export type DuplicateNotice = z.infer<typeof duplicateNoticeSchema>;

/** Resposta 201 do ingest. */
export const ingestDocumentResponseSchema = z.object({
  documentId: z.string(),
  resolvedVia: z.enum(['xml', 'native-text', 'unpdf']).nullable(),
  duplicate: duplicateNoticeSchema.nullable().meta({
    description:
      'Aviso de que a nota do arquivo já foi lançada; o rascunho é criado do mesmo jeito. `null` ' +
      'não garante que a nota é nova: a leitura não traz série nem chave de acesso, e quem recusa ' +
      'a nota repetida é a conclusão do rascunho.',
  }),
});

export const sourceFileInputSchema = z
  .object({
    fileName: z.string().min(1).max(255),
    mimeType: z.enum(INGEST_MIME_ALLOWLIST),
    base64: z.string().min(1),
  })
  .strict();

export const createDocumentWithSourceFileBodySchema = createDocumentBodyBaseSchema
  .extend({ sourceFile: sourceFileInputSchema.optional() })
  .superRefine((val, ctx) => {
    if (val.asDraft) return;
    for (const field of OPEN_REQUIRED_FIELDS) {
      if (val[field] === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: [field],
          message: 'obrigatório quando asDraft:false',
        });
      }
    }
  });

export type CreateDocumentWithSourceFileBody = z.infer<
  typeof createDocumentWithSourceFileBodySchema
>;

export const parseDocumentQuerySchema = z.object({
  mimeType: z.enum(INGEST_MIME_ALLOWLIST),
});

export const parseDocumentResponseSchema = z
  .object({
    resolvedVia: z.enum(['xml', 'native-text', 'unpdf']).nullable(),
    supplierRef: z.string().nullable(),
    supplierName: z.string().nullable(),
    supplierTaxId: z.string().nullable(),
    type: z.string().nullable(),
    documentNumber: z.string().nullable(),
    competencia: z.string().nullable(),
    issueDate: z.string().nullable(),
    grossValueCents: z.string().nullable(),
    description: z.string().nullable(),
    retentions: z.array(
      z
        .object({
          type: z.string(),
          baseCents: z.string(),
          rateBps: z.number().int().min(0),
          valueCents: z.string(),
        })
        .strict(),
    ),
  })
  .strict();

export type ParseDocumentResponseDto = z.infer<typeof parseDocumentResponseSchema>;

export const remittancePreviewBodySchema = z
  .object({
    cedenteAccountId: uuidV4(),
    payableIds: z.array(uuidV4()).min(1).max(200),
  })
  .strict();

const payoutGapSchema = z
  .object({
    field: z.enum([
      'pix-key',
      'payee-bank-code',
      'payee-agency',
      'payee-account-number',
      'payee-account-digit',
      'payee-document',
      'payment-detail',
    ]),
    reason: z.enum(['missing', 'unmappable', 'malformed', 'check-digit-mismatch']),
  })
  .strict();

export const remittancePreviewResponseSchema = z
  .object({
    lines: z.array(
      z
        .object({
          payableId: uuidV4(),
          documentId: uuidV4().nullable(),
          status: z.enum([
            'ready',
            'blocked',
            'no-issuer',
            'out-of-van',
            'not-found',
            'not-approved',
            'transmitted',
          ]),
          route: z.enum(['pix', 'transfer', 'billet', 'tax-guide']).nullable(),
          missing: z.array(payoutGapSchema.shape.field),
          gaps: z.array(payoutGapSchema),
          valueCents: centsStringSchema,
        })
        .strict(),
    ),
    readyCount: z.number().int().nonnegative(),
    blockedCount: z.number().int().nonnegative(),
    noIssuerCount: z.number().int().nonnegative(),
    outOfVanCount: z.number().int().nonnegative(),
    notFoundCount: z.number().int().nonnegative(),
    notApprovedCount: z.number().int().nonnegative(),
    transmittedCount: z.number().int().nonnegative(),
    readyTotalCents: centsStringSchema,
    blockedTotalCents: centsStringSchema,
    batches: z.array(
      z
        .object({
          launchForm: z.string().length(2),
          launchFormLabel: z.string(),
          payeeBankCode: z.string().nullable(),
          count: z.number().int().positive(),
          totalCents: centsStringSchema,
        })
        .strict(),
    ),
    unplannedCount: z.number().int().nonnegative(),
    unplannedTotalCents: centsStringSchema,
  })
  .strict();

export type RemittancePreviewResponseDto = z.infer<typeof remittancePreviewResponseSchema>;

export const generateRemittanceBodySchema = z
  .object({
    cedenteAccountId: uuidV4(),
    payableIds: z.array(uuidV4()).min(1).max(200),
  })
  .strict();

const generatedRemittanceFileSchema = z
  .object({
    remittanceId: uuidV4(),
    fileName: z.string(),
    objectKey: z.string(),
    nsa: z.number().int().positive(),
    totalCents: centsStringSchema,
    lineCount: z.number().int().positive(),
  })
  .strict();

export const generateRemittanceResponseSchema = z
  .object({ files: z.array(generatedRemittanceFileSchema).min(1) })
  .strict();

export type GenerateRemittanceResponseDto = z.infer<typeof generateRemittanceResponseSchema>;

export const remittanceListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const remittanceStatusSchema = z.enum(['Queued', 'Transmitted', 'Failed', 'Discarded']);

export const remittanceListItemSchema = z
  .object({
    remittanceId: uuidV4(),
    cedenteAccountId: uuidV4(),
    nsa: z.number().int(),
    fileName: z.string(),
    status: remittanceStatusSchema,
    generatedAt: z.string(),
    settledAt: z.string().nullable(),
    detail: z.string().nullable(),
    payableCount: z.number().int().nonnegative(),
  })
  .strict();

export const remittanceListResponseSchema = z
  .object({
    remittances: z.array(remittanceListItemSchema),
    total: z.number().int().nonnegative(),
    page: z.number().int(),
    limit: z.number().int(),
  })
  .strict();

export type RemittanceListResponseDto = z.infer<typeof remittanceListResponseSchema>;

/**
 * `z.coerce.boolean()` NÃO serve aqui, e o erro seria silencioso: a coerção é `Boolean(valor)`,
 * então `?includeReleased=false` — string não-vazia — vira `true`.
 */
export const vanReturnQuarantineQuerySchema = z.object({
  includeReleased: z.enum(['true', 'false']).optional(),
});

const quarantineReasonSchema = z.enum(['missing-provenance', 'hash-mismatch', 'origin-not-logged']);

export const vanReturnQuarantineItemSchema = z
  .object({
    objectKey: z.string(),
    reason: quarantineReasonSchema,
    observedSha256: z.string(),
    expectedSha256: z.string().nullable(),
    firstSeenAt: z.string(),
    lastSeenAt: z.string(),
    releasedAt: z.string().nullable(),
  })
  .strict();

export const vanReturnQuarantineResponseSchema = z
  .object({
    quarantined: z.array(vanReturnQuarantineItemSchema),
    total: z.number().int().nonnegative(),
  })
  .strict();

export type VanReturnQuarantineResponseDto = z.infer<typeof vanReturnQuarantineResponseSchema>;

export const remittanceDetailResponseSchema = remittanceListItemSchema
  .extend({
    payableIds: z.array(uuidV4()),
    documentIds: z.array(uuidV4()),
  })
  .strict();

export type RemittanceDetailResponseDto = z.infer<typeof remittanceDetailResponseSchema>;

export const remittanceIdParamSchema = z.object({
  id: uuidV4().meta({ description: 'UUID da remessa' }),
});

export const discardRemittanceBodySchema = z
  .object({
    reason: z.string().trim().min(1).max(500).meta({
      description: 'Por que a remessa está sendo descartada (fica na trilha de auditoria)',
    }),
  })
  .strict();

export const discardRemittanceResponseSchema = z
  .object({
    remittanceId: uuidV4(),
    releasedPayableIds: z.array(uuidV4()),
  })
  .strict();

export type DiscardRemittanceResponseDto = z.infer<typeof discardRemittanceResponseSchema>;
