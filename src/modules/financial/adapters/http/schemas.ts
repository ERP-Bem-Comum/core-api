/**
 * Schemas Zod da borda HTTP do módulo financial (ADR-0027 — Zod contract-first).
 *
 * Money trafega como string decimal de centavos (bigint não é JSON-safe). Input de
 * grossValueCents etc. é string que o use case converte via Money.fromCents(BigInt(...)).
 * `version` (optimistic lock) viaja como number inteiro.
 *
 * Rota /api/v2/financial/documents.
 */

import * as z from 'zod/v4';
import { uuidV4 } from '#src/shared/http/uuid-schema.ts';
import { TIMELINE_EVENT_TYPES } from '../../domain/document/events.ts';

// ─── Shared ──────────────────────────────────────────────────────────────────

/**
 * Centavos serializados como string decimal de inteiro não-negativo.
 *
 * Bounds de segurança (ADR-0027 — validação na borda): `.max(16)` barra string longa antes do `Number()`
 * (DoS/amplificação) e o `refine` garante inteiro seguro — `Number("9".repeat(30))` === 1e30 passaria pelo regex
 * mas não é safe integer. MAX_SAFE_INTEGER (9007199254740991) tem 16 dígitos → margem suficiente p/ valor real.
 */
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

// ─── Fragmento reutilizável — paymentDetail ──────────────────────────────────
//
// #273: complemento da forma de pagamento (linha digitável, id de cartão corporativo, referência
// de câmbio). Texto livre opaco — não interpretado pelo backend.
// Regras (data-model.md §"Regras de validação"):
//   .trim()  → remove espaços nas pontas (nunca-armazena whitespace puro)
//   .min(1)  → campo presente mas vazio é inválido (pós-trim)
//   .max(255)→ espelha varchar(255) no banco (ADR-0018 §"Texto livre curto")
//   .regex   → bloqueia caracteres de controle (\x00-\x1F, \x7F) — sem CR/LF/NUL (OWASP Input Validation)
const paymentDetailInput = z
  .string()
  .trim()
  .min(1)
  .max(255)
  // eslint-disable-next-line no-control-regex -- a rejeição de caracteres de controle é o objetivo (segurança: log injection via CR/LF, NUL em varchar)
  .regex(/^[^\x00-\x1F\x7F]*$/, 'caracteres de controle não são permitidos');

// ─── POST /documents (saveDocument) ─────────────────────────────────────────

/**
 * Body de criação de documento fiscal. `asDraft: false` (default) → Open com títulos;
 * `asDraft: true` → Draft (campos opcionais, sem geração de títulos).
 */
const createDocumentBodyBaseSchema = z.object({
  // #534: os 5 campos abaixo são opcionais no schema — o domínio `saveDraft` aceita rascunho parcial.
  // O `superRefine` os reexige quando `asDraft:false` (Open com títulos), preservando o 400 do fluxo.
  type: documentTypeSchema.optional(),
  documentNumber: z.string().min(1).max(60).optional(),
  series: z.string().max(20).optional(),
  supplierRef: uuidV4().optional(),
  payeeKind: z.enum(['supplier', 'financier', 'act', 'collaborator']).optional(),
  approverRef: uuidV4().optional(),
  contractRef: uuidV4().optional(),
  budgetPlanRef: uuidV4().optional(),
  categoryRef: uuidV4().optional(),
  // #502: folha da árvore do plano (carimbo da subcategoria). Opcional; ref opaco por formato.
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
  issueDate: z.iso.date().optional(), // #163: data de emissão (opcional)
  description: z.string().max(500).optional(),
  // #115: chave de acesso (DANFE). Normaliza removendo não-dígitos; o domínio valida ^\d{44}$ + obrigatoriedade.
  accessKey: z
    .string()
    .transform((s) => s.replace(/\D/g, ''))
    .optional(),
  // #197: competência (YYYY-MM, validada no domínio via VO) + conta-débito (ref → fin_cedente_accounts).
  competencia: z.string().optional(),
  contaDebitoRef: uuidV4().optional(),
  // #273: complemento da forma de pagamento (linha digitável, referência de câmbio etc.). Opcional na criação.
  paymentDetail: paymentDetailInput.optional(),
  asDraft: z.boolean().default(false),
});

// #534: fora do rascunho (`asDraft:false` → Open com títulos), os 5 campos voltam a ser obrigatórios.
// Rejeita cedo (400) com o `path` do campo faltante, preservando o contrato do fluxo Open.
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

// #579: corpo OPCIONAL do submit (promover rascunho no lugar com os campos revisados). Mesmos campos
// do create (defaults de cents/arrays preservados) + `version` opcional (optimistic lock). Sem corpo →
// promove como está (comportamento atual, backward-compat). Validado por safeParse no handler.
export const submitDraftBodySchema = createDocumentBodyBaseSchema.extend({
  version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
});

export type SubmitDraftBody = z.infer<typeof submitDraftBodySchema>;

// ─── PATCH /documents/:id (adjustDocument) ──────────────────────────────────

/**
 * Body do ajuste de documento. `version` = optimistic lock. Campos são todos opcionais
 * (PATCH semântico), mas ao menos um deve ser informado além do `version`.
 *
 * - **Aberto:** ajuste completo — o domínio recalcula o líquido e regenera os filhos.
 * - **Aprovado (#1057):** só `description`, `dueDate`, `paymentMethod` + `paymentDetail` (do título
 *   PAI) e `taxonomy` (cascateia aos impostos). O documento continua Aprovado.
 */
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
    // #273 US2: complemento da forma de pagamento — null apaga; ausente não altera (CA6).
    paymentDetail: paymentDetailInput.nullable().optional(),
    // #1057: só no Aprovado. A forma troca UMA vez, e nunca para Boleto/Guia.
    paymentMethod: paymentMethodSchema.optional(),
    // #1057: só no Aprovado. Os 5 níveis juntos, como na conciliação — caminho parcial não é validável.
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

// ─── POST /documents/:id/approve · /undo-approval ───────────────────────────

/** Body das ações approve / undo-approval — só o optimistic lock. */
export const approveBodySchema = z.object({
  version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

export type ApproveBody = z.infer<typeof approveBodySchema>;

// Optimistic lock no cancelamento (#55): o cliente envia a `version` que leu (FR-009).
export const cancelDocumentBodySchema = z.object({
  version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

export type CancelDocumentBody = z.infer<typeof cancelDocumentBodySchema>;

// ─── Params ──────────────────────────────────────────────────────────────────

export const documentIdParamSchema = z.object({
  id: uuidV4().meta({ description: 'UUID do documento fiscal' }),
});

// ─── GET /documents (lista paginada) ─────────────────────────────────────────

export const listDocumentsQuerySchema = z.object({
  // #204: Paid/Reconciled habilitam a fila de conciliação no grid (Reconciled é derivado em leitura).
  status: z.enum(['Draft', 'Open', 'Approved', 'Paid', 'Reconciled']).optional(),
  // #164: aceitam valor único (retrocompat) OU lista (?type=a&type=b) — Fastify entrega array em repetição.
  // .max(50) espelha o teto dos demais arrays de input do arquivo (anti-amplificação de IN — CWE-770).
  supplierRef: z.union([uuidV4(), z.array(uuidV4()).max(50)]).optional(),
  type: z.union([documentTypeSchema, z.array(documentTypeSchema).max(50)]).optional(),
  dueFrom: z.iso.date().optional(),
  dueTo: z.iso.date().optional(),
  issuedFrom: z.iso.date().optional(), // #163: filtro por emissão (janela inclusiva)
  issuedTo: z.iso.date().optional(),
  // #167: busca textual (fornecedor / nº documento / CNPJ) — trimada, 1..100 chars.
  // .regex bloqueia caracteres de controle (mesmo guard de `paymentDetailInput`, OWASP Input Validation).
  q: z
    .string()
    .trim()
    .min(1)
    .max(100)
    // eslint-disable-next-line no-control-regex -- rejeição de control chars é o objetivo (defesa em profundidade)
    .regex(/^[^\x00-\x1F\x7F]*$/, 'caracteres de controle não são permitidos')
    .optional(),
  // #164: filtros adicionais + ordenação.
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

// ─── PATCH /documents/due-date (alteração de vencimento em lote — #162) ─────────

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

// ─── Responses ───────────────────────────────────────────────────────────────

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
    series: z.string().nullable(), // #95: série (drawer de Detalhe / edição)
    type: z.string().nullable(),
    supplierRef: z.string().nullable(),
    // Tipo do favorecido (#90) — round-trip p/ o front exibir o kind correto.
    payeeKind: z.string().nullable(),
    // Aprovador pretendido definido na inclusão (#148).
    approverRef: z.string().nullable(),
    // Refs de categorização editável (#147) — round-trip p/ o drawer refletir a categorização salva.
    contractRef: z.string().nullable(),
    budgetPlanRef: z.string().nullable(),
    categoryRef: z.string().nullable(),
    subcategoryRef: z.string().nullable(), // #502: folha da árvore do plano (carimbo da subcategoria)
    costCenterRef: z.string().nullable(),
    programRef: z.string().nullable(),
    paymentMethod: z.string().nullable(),
    grossValueCents: centsStringSchema.nullable(),
    netValueCents: centsStringSchema.nullable(),
    dueDate: z.string().nullable(),
    issueDate: z.string().nullable(), // #163: data de emissão
    description: z.string().nullable(),
    accessKey: z.string().nullable(), // #115: chave de acesso (DANFE)
    competencia: z.string().nullable(), // #197: competência YYYY-MM
    contaDebitoRef: z.string().nullable(), // #197: conta-débito
    paymentDetail: z.string().nullable(), // #273: complemento da forma de pagamento
    payables: z.array(payableResponseSchema),
    version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).meta({
      description:
        'Versão atual do documento (optimistic lock) — reenvie no próximo PATCH/approve/undo-approval',
    }),
    // #255: bloco bancário do favorecido (composição síncrona ADR-0032). null = não resolvível
    // (não-supplier, not-found, port ausente, IO ou timeout — degradação graciosa).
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
        // A inscrição do favorecido, que o Segmento J-52 do boleto exige (#891). Entra no schema
        // porque `readPayeeBank` passou a projetá-la, e este objeto é `.strict()`: campo que o DTO
        // carrega e o schema não declara NÃO some da resposta — o `serializerCompiler` do
        // `fastify-zod-openapi` roda `safeParse` na saída, falha com `unrecognized_keys` e o
        // `ResponseSerializationError` cai no branch default do error handler. O sintoma é **500 na
        // rota inteira**, não campo faltando, e ele aparece longe da causa.
        //
        // ⚠️ Comprimento, e NENHUM padrão de caractere: desde 07/2026 a inscrição de pessoa jurídica
        // aceita letras (ADR-0044). Um `[0-9]{14}` aqui recusaria cadastro legítimo na SAÍDA — 500
        // outra vez, agora contra o parceiro que está certo.
        document: z.string().max(14).nullable(),
      })
      .strict()
      .nullable(),
    // #62/Feature 2: comprovante-fonte guardado no storage. null = documento sem anexo. `url` é o
    // endpoint proxy que serve os bytes INLINE (área de OCR da edição) — sem download, sem presigned.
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
    // Campos locais do documento no grid de Contas a Pagar (#47/US1).
    series: z.string().max(20).nullable(),
    grossValueCents: centsStringSchema.nullable(),
    paymentMethod: paymentMethodSchema.nullable(),
    contractRef: z.string().max(36).nullable(),
    netValueCents: centsStringSchema.nullable(),
    dueDate: z.string().nullable(),
    issueDate: z.string().nullable(), // #163: data de emissão
    version: z
      .number()
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER)
      .meta({ description: 'Versão atual (optimistic lock) para ações inline' }),
    // Fornecedor resolvido pelo read-model local `fin_supplier_view` (#47/US2).
    // null quando supplierRef é nulo ou ainda não processado (consistência eventual).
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

// ─── GET /documents/:id/timeline ─────────────────────────────────────────────

// Valores válidos de `DocumentEvent['type']` — fonte única exaustiva importada do domínio
// (`domain/document/events.ts`). A garantia é "no extra AND no missing": adicionar um membro
// à union sem listá-lo lá QUEBRA `pnpm run typecheck` (não falha em runtime na validação do
// response de GET /timeline).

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

// ─── POST /bank-statements (importBankStatement, US1 conciliação) ────────────

/**
 * Body de importação de extrato. `content` é o arquivo bruto (OFX/CSV) como texto; o `.max` barra
 * payload gigante antes do parse (DoS). `fileName` é opcional (rótulo de origem).
 */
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

/** Response da importação (201). `duplicatesDiscarded` = transações já conhecidas (descarte silencioso). */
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

// ─── GET /bank-statements/:id/transactions ──────────────────────────────────

// valueCents/balanceAfterCents trafegam como string (cents). Não usam o regex não-negativo de
// `centsStringSchema`: saldo pode ser negativo (cheque especial); é serialização nossa (confiável).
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

// ─── POST /reconciliations (confirmReconciliation, US2/US4) ──────────────────

// `reconciledBy` NÃO vem no body — é o usuário autenticado (req.userId). `difference.valueCents` pode
// ser negativo (Discount): número inteiro JSON (não a string não-negativa de centavos). A validação de
// consistência sinal×tratamento (ex.: Discount deve ser negativo) é da conciliação parcial avançada (#141);
// aqui o domínio só checa o fechamento 100% (R3).
export const confirmReconciliationBodySchema = z.object({
  transactionId: uuidV4(),
  payableIds: z.array(uuidV4()).min(1).max(100),
  // #141/#247: alocação parcial por título — valor REAL conciliado (saldo aberto deriva PartiallyReconciled).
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
      // #141/#247: classificação contábil da diferença → ManualEntry vinculado (Partial não gera).
      categoryRef: z.string().min(1).max(64).optional(),
      costCenterRef: z.string().min(1).max(64).optional(),
      note: z.string().min(1).max(500).optional(),
    })
    .optional(),
  // M2 (RN-M2-03/04): reclassificação da taxonomia aplicada ao(s) título(s) LÍQUIDO(s) desta
  // conciliação e cascateada aos títulos de retenção dos mesmos documentos (decisão A da P.O.).
  //
  // ⚠️ O BLOCO é opcional; os 5 refs DENTRO dele não são. Um caminho parcial não identifica nó algum
  // na árvore do plano (ADR-0051) e não é validável contra ela — aceitá-lo seria gravar exatamente o
  // "caminho morto" que o M2-10 manda recusar. O front já tem os 5 nos selects em cascata: ao trocar
  // só a subcategoria (M2-2), reenvia os outros quatro inalterados.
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

// ─── GET /payables?status=Paid (searchPaidPayables, US2) ─────────────────────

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
    // #268 (dentro da M2): a classificação vigente de volta na leitura — a coluna CATEGORIA da aba
    // "Buscar/Criar vários" mostrava "—" porque a API nunca a devolveu, não porque faltasse o dado.
    // `kind` diz quem pode ser FONTE de reclassificação: o botão "Editar" só habilita com 'Parent'
    // na seleção (RN-M2-11).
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

// ─── GET /statement-transactions/:id/suggestions (suggestMatches, US2) ───────

export const statementTransactionIdParamSchema = z.object({
  id: uuidV4().meta({ description: 'UUID da transação de extrato' }),
});

// band `baixa` (<50) não é retornada (R1/FR-011) → só alta|media na resposta.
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
  // #140: breakdown por critério (peso + ok|parcial|falha) p/ a UI renderizar chips sem heurística.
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

// ─── Contrapartida de transferência (US2 · #269) ─────────────────────────────
// GET /statement-transactions/:id/counterpart-suggestions + POST /reconciliations/counterpart.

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

// ─── POST /statement-transactions/:id/reject-suggestion (rejectSuggestion, US2) ──

export const rejectSuggestionBodySchema = z.object({
  payableId: uuidV4(),
});

export type RejectSuggestionBody = z.infer<typeof rejectSuggestionBodySchema>;

export const rejectSuggestionResponseSchema = z.object({
  transactionId: uuidV4(),
  payableId: uuidV4(),
});

// ─── POST /statement-transactions/:id/manual-entry + /reconciliations/batch (US5) ──

const manualEntryTypeSchema = z.enum([
  'Payment',
  'Receipt',
  'Transfer',
  'FeePenaltyInterest',
  'Investment',
  'Redemption',
]);

// `value` NÃO vem no body — é o valor da transação (derivado no use-case).
export const manualEntryBodySchema = z.object({
  type: manualEntryTypeSchema,
  supplierRef: uuidV4().optional(),
  // #502/S2: taxonomia planejável no título manual — plano + subcategoria (folha). UUID v4 → 400 na borda.
  budgetPlanRef: uuidV4().optional(),
  subcategoryRef: uuidV4().optional(),
  categoryRef: uuidV4().optional(),
  costCenterRef: uuidV4().optional(),
  programRef: uuidV4().optional(),
  description: z.string().min(1).max(500).optional(),
  // #143: realocação patrimonial — conta de destino (Transfer) e produto livre (Investment/Redemption).
  destinationAccountRef: uuidV4().optional(),
  productLabel: z.string().min(1).max(120).optional(),
  // #370: campos de documento (opcionais; aplicabilidade por tipo é do front). `documentValueCents`
  // omitido → default = valor da transação conciliada (no domínio).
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
  // #502/S2: a resposta ecoa o carimbo de taxonomia (plano + subcategoria) do título manual.
  budgetPlanRef: z.string().nullable(),
  subcategoryRef: z.string().nullable(),
  // #370: eco dos campos de documento. `documentValueCents` já vem com o default aplicado (nunca null
  // na criação); `issueDate` em YYYY-MM-DD.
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
  // Best-effort: transações que falharam (estado/guard) com o code público — o lote não aborta por uma.
  failed: z.array(z.object({ transactionId: uuidV4(), error: z.string() })),
});

// ─── US6 — fechar período + exportar ─────────────────────────────────────────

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

// Reabertura (#203) — período volta a `Open`. Sem body (id vem no path).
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

// #649: export por CONTA + INTERVALO (sem periodId) — permite exportar a qualquer momento, sem período
// fechado. `periodStart`/`periodEnd` são datas `YYYY-MM-DD` (parseadas com `new Date(...)` na borda,
// idêntico ao POST /reconciliation-periods/close → export idêntico ao de um período com essas datas).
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

// ─── Conta-cedente (019 — CRUD + encerrar) ─────────────────────────────────────

const accountTypeSchema = z.enum(['corrente', 'poupanca', 'investimento', 'cartao', 'outro']);

export const createCedenteAccountBodySchema = z.object({
  bankCode: z.string().min(1).max(10),
  bankName: z.string().min(1).max(120).optional(),
  type: accountTypeSchema,
  // #206: texto livre p/ identificar conta `outro`/`cartao` (opcional).
  typeLabel: z.string().min(1).max(120).optional(),
  agency: z.string().min(1).max(10),
  // #856 · #859 — DV da agência, posição 058 do header CNAB. OPCIONAL porque a agência pode não ter
  // DV; separado de `agency` porque o emissor remove o separador antes de gravar as posições
  // 053-057, e um `1234-5` num campo só vira `12345` onde o banco espera `01234`.
  //
  // ⚠️ UMA posição, e não duas como o DV da CONTA. `alpha()` faz `.slice(0, size)`: um `max(2)` aqui
  // aceitaria `5X` e gravaria `5`, e `-2` gravaria um `-` literal na 058 — aceitar-e-truncar, que é
  // exatamente o defeito que esta issue existe para eliminar. O DV da conta tem 2 porque o layout
  // prevê DV de duas posições (G011 + G012); o da agência, não.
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
  // #722: preenchível quando ausente, para a conta cadastrada sem ele passar a gerar remessa. Trocar
  // um convênio já preenchido é recusado no use case — ele viaja no nome de toda remessa transmitida.
  //
  // ⚠️ SEM `min(1)` (#995, B8.2): a string VAZIA é o valor que DESATIVA a numeração de uma conta
  // encerrada, e o `min(1)` a recusava na borda — empurrando a operação para `UPDATE` no banco.
  //
  // Vazio já significa "sem convênio" em todo o caminho, e é por isso que ele foi escolhido no lugar
  // de `000000`: `checkCedenteConvenio` o recusa com `cedente-convenio-missing` ANTES do
  // `allocateNsa` (o número não volta), e o front já o exclui do seletor "Conta que paga". O
  // `000000`, além de não ter nenhuma dessas propriedades, é o valor RESERVADO de mascaramento de
  // fixture deste repositório (`tests/cleanup/bank-fixture-masking.test.ts`), alinhado com o
  // `van-agent` — dar-lhe um segundo sentido colidiria com dez arquivos e com o outro lado do
  // contrato.
  //
  // Quem PODE limpar continua sendo decidido no use case, não aqui: conta ATIVA com convênio válido
  // segue recusando qualquer troca (#722), inclusive para vazio.
  convenio: z.string().max(20).optional(),
  bankCode: z.string().min(1).max(10).optional(),
  agency: z.string().min(1).max(10).optional(),
  // #856: preenchível na conta já cadastrada, que nasceu sem DV porque não havia coluna. TROCAR um
  // DV já definido continua caindo na trava de dado bancário (FR-008) — ver `edit-cedente-account`.
  // `max(1)` pela razão do create: a 058 tem uma posição, e `alpha()` truncaria a segunda em silêncio.
  agencyDigit: z.string().max(1).optional(),
  accountNumber: z.string().min(1).max(20).optional(),
  accountDigit: z.string().max(2).optional(),
  type: accountTypeSchema.optional(),
  typeLabel: z.string().min(1).max(120).optional(),
  nickname: z.string().min(1).max(120).optional(),
  bankName: z.string().min(1).max(120).optional(),
  // #995 — saldo de abertura editável. A conta migrada veio com saldo congelado do começo do ano, e
  // não poder corrigi-lo foi o que levou o operador a criar contas NOVAS para gerar remessa.
  // Travado por histórico no use case (FR-008): com extrato importado, mudá-lo reescreveria todo
  // saldo calculado em cima dele.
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
    // Presente na leitura para o front poder exibir o cadastro COMPLETO na edição (#856). Sem ele,
    // a tela reabre com 4 dígitos, marca a agência como incompleta e desabilita o Salvar — o beco
    // medido em produção (#942/#943).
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

// Item da listagem (#89c F1): inclui o saldo ATUAL (abertura + Σ extratos importados). Money em
// string de centavos (convenção). Distinto de openingBalanceCents (saldo de abertura).
export const cedenteAccountListItemSchema = cedenteAccountResponseSchema.extend({
  currentBalanceCents: z.string(),
});

export const cedenteAccountListResponseSchema = z.array(cedenteAccountListItemSchema);

// #293 — `status=active` filtra contas encerradas (seletor "Pagar da Conta"); ausente/`all` mantém
// a listagem geral (gestão precisa enxergar `Closed`).
export const cedenteAccountListQuerySchema = z.object({
  status: z.enum(['active', 'all']).optional(),
});

export type CedenteAccountResponseDto = z.infer<typeof cedenteAccountResponseSchema>;
export type CedenteAccountListItemDto = z.infer<typeof cedenteAccountListItemSchema>;

// Dados de referência de categorização (020 · US1) — GET /financial/categories.
export const categoryResponseSchema = z.object({
  id: uuidV4(),
  name: z.string(),
  group: z.enum(['despesa', 'receita', 'ajuste']),
  // Hierarquia auto-referente (#147 F3): pai (subcategoria). null = top-level. UUID v4 (espelha id).
  parentId: uuidV4().nullable(),
  // #341: nível Centro de Custo → Categoria. null = sem centro. Front cascateia com costCenterId + parentId.
  costCenterId: uuidV4().nullable(),
});

export const categoryListResponseSchema = z.array(categoryResponseSchema);

export type CategoryResponseDto = z.infer<typeof categoryResponseSchema>;

// Centros de custo de referência (020 · US2) — GET /financial/cost-centers.
export const costCenterResponseSchema = z.object({
  id: uuidV4(),
  code: z.string(),
  name: z.string(),
});

export const costCenterListResponseSchema = z.array(costCenterResponseSchema);

export type CostCenterResponseDto = z.infer<typeof costCenterResponseSchema>;

// Programas (020 · US3) — GET /financial/programs (passthrough da fonte canônica de `programs`).
export const programResponseSchema = z.object({
  id: uuidV4(),
  name: z.string(),
});

export const programListResponseSchema = z.array(programResponseSchema);

export type ProgramResponseDto = z.infer<typeof programResponseSchema>;

// Catálogo estático de metadados por tipo de documento (#292) — GET /financial/document-types/metadata.
// Domínio puro (document-type-metadata.ts), sem persistência; fonte única das retenções permitidas.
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

/**
 * Envelope de erro 409 das rotas de escrita de documento. Na recusa por documento duplicado, traz
 * `duplicateReason` e, quando encontrado, `existingDocumentId`; nos demais conflitos (versão,
 * transição de estado), só os campos comuns.
 */
export const writeConflictResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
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

// Widget "Últimos pagamentos" (#239, reference:read) — GET /financial/dashboard/recent-payments.
// Top-5 títulos Pagos por data de pagamento desc. `valueCents` como string de centavos (convenção de
// Money do módulo — bigint não é JSON-safe; espelha `paidPayablesToDto`). Refs estrangeiras
// (supplier/debit) como `z.string()`: o read-model NÃO revalida UUID na leitura (evita 500 na
// serialização de resposta se o payload do evento sofrer drift). IDs próprios seguem `uuidV4()`.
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

// Widget "Fornecedores sem Contrato" (DASH-F5 · #242, reference:read) — GET
// /financial/dashboard/no-contract-suppliers. Top-5 fornecedores sem contrato por total, decrescente.
// Envelope `{ suppliers: [...] }` + `totalCents: z.number()`: paridade com o REP-2/#240 do `reports`
// (mesma agregação já exposta assim), sem o `payableCount` (widget lean — não pedido pelo Dashboard).
// `.strict()` — fail-loud se o mapper de DTO vazar campo extra (padrão do módulo financial).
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

// KPI "Despesas por Centro de Custo" (DASH-F1 · #241, reference:read) — GET
// /financial/dashboard/cost-centers. Base = títulos Pagos no mês de referência (M-1); variação M-1 vs
// M-2 via o motor #237. O core devolve os NÚMEROS prontos (centavos); a formatação humana ("12,5%")
// é do BFF (#352). `percentage` da variação é a UNIÃO DISCRIMINADA do domínio (variation.ts),
// serializada COMO ESTÁ — a borda não formata. `ref`/`name` nullable (CC nulo = título sem centro).
const variationPercentageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('value'), percent: z.number() }).strict(),
  z.object({ kind: z.literal('no-change') }).strict(),
  z.object({ kind: z.literal('new') }).strict(),
]);

export const dashboardCostCentersResponseSchema = z
  .object({
    // Σ dos totais M-1 de todos os CCs (centavos).
    totalExpenses: z.number(),
    variation: z
      .object({
        absoluteCents: z.number(),
        percentage: variationPercentageSchema,
      })
      .strict(),
    // CC com maior total M-1; null quando não houve despesa paga em M-1.
    topCostCenter: z
      .object({
        ref: z.string().nullable(),
        name: z.string().nullable(),
        totalCents: z.number(),
      })
      .strict()
      .nullable(),
    // Por CC (só total M-1 > 0), ordenado por totalCents desc. `percentage` = totalCents*100/totalExpenses
    // (0 quando totalExpenses=0 — guarda divisão por zero).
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

// ─── Read-model do extrato por conta + período (#139) ──────────────────────────

export const accountStatementQuerySchema = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
  filter: z.enum(['all', 'in', 'out', 'reconciled', 'pending']).optional(),
});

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
  })
  .strict();

export type AccountStatementResponseDto = z.infer<typeof accountStatementResponseSchema>;

// ─── Lookup da conciliação ativa por transação (#175) ──────────────────────────

export const transactionReconciliationResponseSchema = z
  .object({
    id: uuidV4(),
    transactionId: uuidV4(),
    type: z.enum(['Individual', 'Multiple', 'Partial', 'ManualEntry']),
    status: z.enum(['Active', 'Undone']),
    reconciledBy: z.string(),
    // #207: nome de quem executou, resolvido server-side (ADR-0032). null = não-resolvido.
    reconciledByName: z.string().nullable(),
    reconciledAt: z.iso.datetime(),
    differenceCents: z.string().nullable(),
    items: z.array(z.object({ payableId: uuidV4(), reconciledValueCents: z.string() }).strict()),
    // Categoria do lançamento manual, resolvida server-side (ref → nome). null = sem categoria ou
    // conciliação sem lançamento manual (título real fica p/ fatia 2).
    category: z.string().nullable(),
    // #268 (dentro da M2): os 5 refs VIGENTES da conciliação, de volta na leitura. `category` acima
    // continua sendo o NOME (rótulo de tela) e não substitui isto: a tela precisa dos ids para
    // reabrir o "Editar" já posicionado na classificação atual (M2-2 — mexer só na subcategoria).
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

// ─── Listar períodos de conciliação por conta (#173) ───────────────────────────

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
    // #207: nome de quem fechou o período, resolvido server-side (ADR-0032). null = sem closer/não-resolvido.
    closedByName: z.string().nullable(),
  })
  .strict();

export const reconciliationPeriodsResponseSchema = z.array(reconciliationPeriodItemSchema);

export type ReconciliationPeriodsResponseDto = z.infer<typeof reconciliationPeriodsResponseSchema>;

// ─── Sugestões de match em lote por extrato (#174) ─────────────────────────────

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

// ─── Listagem payable-centric (#201/#222) — GET /financial/payable-titles ──────
// Grid de Contas a Pagar orientado a TÍTULO (pai + filhos como linhas). Distinto da busca de
// conciliação GET /financial/payables?status=Paid (US2, outro concern/RBAC).
export const listPayablesQuerySchema = z.object({
  status: z
    .enum(['Draft', 'Open', 'Approved', 'Transmitted', 'Refused', 'Paid', 'Reconciled'])
    .optional(),
  documentType: documentTypeSchema.optional(),
  supplierRef: uuidV4().optional(),
  dueFrom: z.iso.date().optional(),
  dueTo: z.iso.date().optional(),
  // Emissão do documento (CAS-43): cada extremo vale sozinho, inclusivo; sem emissão fica de fora.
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
    kind: z.string(), // Parent (líquido) | Child (retenção)
    retentionType: z.string().nullable(),
    valueCents: centsStringSchema,
    dueDate: z.string(),
    status: z.string(),
    supplierRef: z.string().nullable(),
    contractRef: z.string().nullable(),
    // #229: paridade com o grid por documento (derivados do documento pai).
    issueDate: z.string().nullable(),
    paymentMethod: z.string().nullable(),
    version: z.number().int(),
    grossValueCents: z.string().nullable(),
    netValueCents: z.string().nullable(),
    // #231: data de pagamento do título (ancora o match da conciliação); null enquanto não pago.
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

// ─── GET /payable-titles/counts (#536) — contagem agregada por status ─────────
// Mesmos filtros da lista, sem `status` (queremos o breakdown) nem paginação.
export const payableCountsQuerySchema = z.object({
  documentType: documentTypeSchema.optional(),
  supplierRef: uuidV4().optional(),
  dueFrom: z.iso.date().optional(),
  dueTo: z.iso.date().optional(),
  issuedFrom: z.iso.date().optional(),
  issuedTo: z.iso.date().optional(),
});

export type PayableCountsQuery = z.infer<typeof payableCountsQuerySchema>;

// `total` = títulos (qualquer status); `draft` = documentos Draft (rascunho, sem título);
// `byStatus` = contagem por status de título presente (chave ausente = 0 no front).
export const payableCountsResponseSchema = z
  .object({
    total: z.number().int().nonnegative(),
    draft: z.number().int().nonnegative(),
    byStatus: z.record(z.string(), z.number().int().nonnegative()),
  })
  .strict();

// ─── Resolução em lote (#357, ADR-0049) — POST /financial/payables:batch ──────
// Destrava o match card da Conciliação (#172) em 1 hop: payableId[] → resumo do título,
// já com supplierName/supplierDocument (fin_supplier_view). Subset de payableSummarySchema
// (sem `series`/`kind`/`retentionType`/`issueDate`/`version`/`grossValueCents`/`netValueCents`/`paidAt`
// — o batch é focado no que o match card consome) + os 2 campos de fornecedor.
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
    // UUIDs válidos sem registro correspondente — o lote não aborta por isso (degradação graciosa).
    missing: z.array(uuidV4()),
  })
  .strict();

// ─── Resolução em lote (#358, ADR-0049) — POST /financial/documents:batch ─────
// Destrava o drawer de Detalhe (#95): documentId[] → resumo do documento (refs auxiliares em 1 hop),
// já com supplierName/supplierDocument (fin_supplier_view). Subset de documentSummarySchema (linha 270)
// — sem series/grossValueCents/paymentMethod/contractRef/issueDate/version (fora do que o drawer resolve
// via batch). `ref` = documentId. Espelha o slice de payables (#357) trocando payable→documento.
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
    // UUIDs válidos sem registro correspondente — o lote não aborta por isso (degradação graciosa).
    missing: z.array(uuidV4()),
  })
  .strict();

// ─── Baixa manual de título (#219/#224) — POST /documents/:id/payables/:payableId/manual-payment ──
export const documentPayableParamsSchema = z.object({
  id: uuidV4().meta({ description: 'UUID do documento' }),
  payableId: uuidV4().meta({ description: 'UUID do título (payable)' }),
});

export const manualPaymentBodySchema = z.object({
  version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  // #232: data de pagamento (saída bancária, retroativa). Ausente → backend usa `clock.now()`.
  paidAt: z.iso.date().optional(),
  // #223: motivo opcional (a trilha já captura quem+quando).
  reason: z.string().min(1).max(500).optional(),
});

// ─── #61: desfazer baixa e transmissão — POST /documents/:id/payables/:payableId/undo-* ─────────
// Mesmo corpo para os dois. `version` segue o contrato da baixa (o front já a envia; a pré-condição
// real é o CAS por estado no título). `reason` é OBRIGATÓRIO — molde do descarte de remessa.
export const undoPayableBodySchema = z.object({
  version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  reason: z.string().trim().min(1).max(500).meta({
    description: 'Motivo do desfazimento — obrigatório, registrado no Histórico do documento',
  }),
});

// ─── Vencimento de título isolado (#270) — PATCH /documents/:id/payables/:payableId ──────────────
export const updatePayableDueDateBodySchema = z.object({
  version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  // Novo vencimento do título alvo (date-only `YYYY-MM-DD`). Não propaga ao documento-pai nem aos irmãos.
  dueDate: z.iso.date(),
  // Pré-condição do compare-and-swap: o vencimento que o cliente tinha na tela. A gravação só
  // acontece se o título ainda estiver com ele — senão, 409.
  //
  // ⚠️ OBRIGATÓRIO de propósito. Torná-lo opcional pareceria mais gentil com o front, mas a
  // ausência teria de cair num CAS mais fraco, e uma requisição sem o campo passaria a ter menos
  // garantia do que aparenta — sem nada na resposta dizendo isso. Um campo exigido quebra alto e
  // uma vez; a degradação silenciosa erra baixo e para sempre.
  expectedDueDate: z.iso.date().meta({
    description:
      'Vencimento atual do título, como exibido ao usuário. A alteração é recusada com 409 se outro operador já houver reagendado este título.',
  }),
});

// ─── #62 Ingestão de documento (POST /documents/ingest) ──────────────────────

/** Allowlist de mimeType do ingest — PDF (parser nativo) + XML (NFS-e/NF-e). */
export const INGEST_MIME_ALLOWLIST = ['application/pdf', 'text/xml', 'application/xml'] as const;

/** Query de `POST /documents/ingest` — metadados do upload (o corpo é o binário). */
export const ingestDocumentQuerySchema = z.object({
  fileName: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[^/\\:*?"<>|]+$/, 'fileName contém caractere inválido')
    // m1: veta os segmentos de traversal `.`/`..` na borda (400 limpo, não 503 do adapter).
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

/** Resposta 201 do ingest. */
export const ingestDocumentResponseSchema = z.object({
  documentId: z.string(),
  resolvedVia: z.enum(['xml', 'native-text', 'unpdf']).nullable(),
});

// #577: comprovante-fonte embutido no create (base64 no JSON). Mesma allowlist de mime do ingest;
// magic-bytes + tamanho (bytes decodificados) são revalidados no handler. Usado na rota dedicada
// e sub-scopada POST /documents/with-source-file (bodyLimit isolado).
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

// #580: leitura pura (parse-only). Query só com o mimeType (mesma allowlist do ingest); o corpo é
// octet-stream (bytes crus). Não persiste nada — devolve os campos extraídos p/ o front auto-preencher.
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

// ── Pré-voo da remessa (#720) ───────────────────────────────────────────────────────────────────
//
// Responde "o que sai e o que não sai" ANTES de gerar: sem consumir NSA, sem prender documento e
// sem tocar no bucket. O teto de ids acompanha o do `payables:batch` — a seleção do operador vem
// do mesmo grid.

export const remittancePreviewBodySchema = z
  .object({
    // ⚠️ OBRIGATÓRIO desde a #804 (CA7) — mudança de contrato. A composição dos lotes depende da
    // forma de lançamento, e a forma se decide comparando o banco do favorecido com o do CEDENTE:
    // sem saber qual conta vai pagar, não há como repartir a seleção. É a mesma conta que a geração
    // recebe, e é de propósito — pré-voo e arquivo respondem à mesma pergunta ou o pré-voo não
    // serve para conferir.
    cedenteAccountId: uuidV4(),
    // TÍTULOS, não notas: o grid de Contas a Pagar é payable-centric e é dele que a seleção sai.
    // Cada título tem forma, vencimento e ciclo de vida próprios — inclusive as retenções, que são
    // títulos a pagar como qualquer outro e podem ficar em aberto com o pai já pago.
    payableIds: z.array(uuidV4()).min(1).max(200),
  })
  .strict();

// O motivo viaja junto do campo, e não como frase: `missing` pede preenchimento, `unmappable` e
// `malformed` pedem correção do que já está lá. O operador age diferente em cada caso, e uma
// mensagem de texto obrigaria a interface a interpretar prosa para saber onde levá-lo.
const payoutGapSchema = z
  .object({
    field: z.enum([
      'pix-key',
      'payee-bank-code',
      'payee-agency',
      'payee-account-number',
      'payee-account-digit',
      // #891: a inscrição que o Segmento J-52 exige do boleto. Entra no enum pelo mesmo motivo que
      // `check-digit-mismatch` entrou — o domínio produzir um campo que o schema não lista faria a
      // resposta ser recusada na serialização, com 500 no lugar do pré-voo.
      'payee-document',
      'payment-detail',
    ]),
    // `check-digit-mismatch` (#734) entra aqui porque o enum é o contrato publicado no OpenAPI: o
    // domínio produzir um motivo que o schema não lista faria a resposta ser recusada na
    // serialização, com 500 no lugar do pré-voo.
    reason: z.enum(['missing', 'unmappable', 'malformed', 'check-digit-mismatch']),
  })
  .strict();

export const remittancePreviewResponseSchema = z
  .object({
    lines: z.array(
      z
        .object({
          payableId: uuidV4(),
          // A nota de origem, para o front agrupar os títulos dela no grid. `null` em `not-found`:
          // sem o título lido não há vínculo a declarar.
          documentId: uuidV4().nullable(),
          // `not-found` é status de linha, não erro da chamada: o id que o operador selecionou tem
          // de aparecer na resposta, ainda que o título não exista mais. `not-approved` (#736) é
          // distinto de `blocked`: falta aprovar, não falta dado do cadastro.
          // `transmitted` (#792, ADR-0065 §5): o título já saiu numa remessa. Nunca `ready` — a
          // recusa deixaria de chegar no último clique — e nunca `not-approved`, que mandaria o
          // operador aprovar o que já foi ao banco.
          // `no-issuer` (#837): cadastro completo, rota que o arquivo ainda não emite. Distinto de
          // `blocked` — não há campo a preencher — e de `out-of-van`, que é definitivo.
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
          // Valor DO TÍTULO — no filho de retenção não é o líquido da nota.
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
    // O valor fora da VAN fica FORA dos dois totais: somá-lo ao impedido inflaria o número que o
    // operador usa para decidir se vale correr atrás do cadastro — e cadastro nenhum resolve câmbio.
    blockedTotalCents: centsStringSchema,
    // Como a seleção se REPARTE no arquivo (#804, CA7). Um lote por forma de lançamento e banco do
    // favorecido — a mesma régua do emissor, que o front NÃO deve replicar.
    batches: z.array(
      z
        .object({
          // O código CNAB cru (G029), porque é o que o operador confere contra o arquivo
          // transmitido, e o rótulo legível ao lado. Os dois, e não só um: o código sozinho não
          // significa nada na tela, e o rótulo sozinho impede a conferência.
          launchForm: z.string().length(2),
          launchFormLabel: z.string(),
          // `null` no boleto: o Segmento J não carrega banco de destino — quem recebe está no
          // código de barras —, então não há banco a exibir.
          payeeBankCode: z.string().nullable(),
          count: z.number().int().positive(),
          totalCents: centsStringSchema,
        })
        .strict(),
    ),
    // O que a seleção tem e os lotes NÃO explicam (#948, CA5). Publicados para que a tela possa
    // provar `lotes + não planejado = seleção` em vez de pedir que o operador acredite nela.
    //
    // ⚠️ Não substituem `blockedCount` e companhia, e a diferença de PERGUNTA é o que justifica os
    // dois conjuntos existirem: aqueles classificam o título pela AÇÃO do operador (completar
    // cadastro, retirar da seleção, aprovar); estes medem o LOTE. O mesmo título pode contar nos
    // dois, e isso não é dupla contagem — são respostas a "o que preciso fazer?" e "a soma bate?".
    unplannedCount: z.number().int().nonnegative(),
    unplannedTotalCents: centsStringSchema,
  })
  .strict();

export type RemittancePreviewResponseDto = z.infer<typeof remittancePreviewResponseSchema>;

// Geração da remessa (#720). Nem tipo de serviço nem forma de lançamento entram: a forma é derivada
// do conteúdo, um lote por forma (#711). Recebê-las seria aceitar do cliente uma afirmação que o
// arquivo pode contradizer.
export const generateRemittanceBodySchema = z
  .object({
    cedenteAccountId: uuidV4(),
    // TÍTULOS. Mesma unidade do pré-voo e do grid — o operador confere e gera sobre a mesma lista.
    payableIds: z.array(uuidV4()).min(1).max(200),
  })
  .strict();

// Um arquivo gerado. Passou a ser item de lista na CA4 da #838: o layout do banco manda certas
// modalidades em arquivo separado, e uma seleção pode produzir mais de um — cada um com NSA, nome e
// objeto no bucket próprios.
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

// ⚠️ MUDANÇA DE CONTRATO em `/api/v2` (greenfield, ADR-0033): a resposta era o arquivo; passou a ser
// `{ files: [...] }`. Devolver o primeiro e omitir o resto faria a tela de confirmação exibir um
// comprovante que descreve metade do que foi enfileirado — e o operador confirmaria acreditando ter
// conferido, que é o defeito que o pré-voo existe para não cometer.
//
// Lista mesmo com um elemento só: um corpo que mudasse de forma conforme a seleção obrigaria o
// consumidor a tratar dois contratos, e o caso de um arquivo — o comum — seria o testado, enquanto o
// de dois seria o quebrado.
export const generateRemittanceResponseSchema = z
  .object({ files: z.array(generatedRemittanceFileSchema).min(1) })
  .strict();

export type GenerateRemittanceResponseDto = z.infer<typeof generateRemittanceResponseSchema>;

// ── Acompanhamento de remessa (#728) ────────────────────────────────────────────────────────────
//
// Leitura da tela de acompanhamento: lista paginada + detalhe. `status` sai do banco como está
// (persistido e atualizado pelo worker) — nunca derivado de prefixo de objeto.

// Objeto simples, SEM `.strict()`, como os schemas de filtro irmãos (a borda ignora chave extra na
// querystring). `page`/`limit` são coeridos (querystring chega como string) e opcionais — o handler
// aplica o default (page=1, limit=25).
export const remittanceListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

// #728: totalCents/lineCount NÃO são persistidos hoje em `fin_remittances` — exigiriam colunas +
// mudança no generate. Fora deste PR read-only. Devolvemos apenas `documentCount` (= documentIds.length).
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

// ─── quarentena do retorno da VAN (#753) ─────────────────────────────────────

/**
 * ⚠️ `z.coerce.boolean()` NÃO serve aqui, e o erro seria silencioso: a coerção é `Boolean(valor)`,
 * então `?includeReleased=false` — string não-vazia — vira `true`. O filtro faria o oposto do que o
 * cliente pediu e devolveria o histórico inteiro onde ele queria só o que está preso.
 *
 * O enum das duas grafias válidas recusa qualquer outra coisa com 400 antes do use case, que é o
 * que a dupla validação do ADR-0027 existe para dar.
 */
export const vanReturnQuarantineQuerySchema = z.object({
  includeReleased: z.enum(['true', 'false']).optional(),
});

const quarantineReasonSchema = z.enum(['missing-provenance', 'hash-mismatch', 'origin-not-logged']);

export const vanReturnQuarantineItemSchema = z
  .object({
    // Chave do objeto, não nome de arquivo: o nome é do banco e ganha sufixo desempatador em
    // colisão, então é o caminho completo que identifica.
    objectKey: z.string(),
    reason: quarantineReasonSchema,
    observedSha256: z.string(),
    // Só existe em `hash-mismatch`. `null` — e não ausente — porque o consumidor precisa distinguir
    // "não havia declaração" de "o campo não veio nesta versão da API".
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
    // As notas tocadas, deduplicadas: dois títulos da mesma nota aparecem uma vez só aqui.
    documentIds: z.array(uuidV4()),
  })
  .strict();

export type RemittanceDetailResponseDto = z.infer<typeof remittanceDetailResponseSchema>;

export const remittanceIdParamSchema = z.object({
  id: uuidV4().meta({ description: 'UUID da remessa' }),
});

// ─── POST /financial/remittances/:id/discard (#792, ADR-0065 §4) ─────────────
//
// Descarta a remessa e devolve os títulos dela a `Aprovado`. É a via de saída da VAN: depois de uma
// transmissão que falhou, o padrão do setor não é retentar pelo mesmo canal (o banco bloqueia
// duplicidade) — é tirar o título da remessa e pagá-lo à mão, registrando depois com a baixa manual.
export const discardRemittanceBodySchema = z
  .object({
    // Motivo OBRIGATÓRIO, e o `min(1)` depois do `trim` é a metade que importa: o descarte libera
    // valor para nova transmissão, e um motivo em branco tornaria a operação inauditável — que é
    // justamente o oposto do que ela existe para garantir. O domínio recusa de novo (`isBlank`); a
    // dupla validação é intencional (ADR-0027).
    reason: z.string().trim().min(1).max(500).meta({
      description: 'Por que a remessa está sendo descartada (fica na trilha de auditoria)',
    }),
  })
  .strict();

export const discardRemittanceResponseSchema = z
  .object({
    remittanceId: uuidV4(),
    // Os títulos que voltaram à fila. Devolver a lista, e não só um `ok`, é o que permite ao front
    // levar o operador ao passo seguinte (pagar fora da VAN e dar baixa manual) sem uma segunda
    // consulta — e é a lista que ele confere contra o que esperava liberar.
    releasedPayableIds: z.array(uuidV4()),
  })
  .strict();

export type DiscardRemittanceResponseDto = z.infer<typeof discardRemittanceResponseSchema>;
