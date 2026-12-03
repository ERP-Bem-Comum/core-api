import * as z from 'zod/v4';

import { uuidV4 } from '#src/shared/http/uuid-schema.ts';

const moneySchema = z.object({
  cents: z.number().int().nonnegative().meta({ description: 'Valor em centavos (inteiro)' }),
});

const periodSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('Fixed'), start: z.string(), end: z.string() }),
  z.object({ kind: z.literal('Indefinite'), start: z.string() }),
]);

const programSnapshotSchema = z.object({
  name: z.string(),
  sigla: z.string().meta({ description: 'Sigla do programa (popula a coluna Programa do grid)' }),
  programNumber: z.number().int().meta({ description: 'Número sequencial do programa' }),
});
const programBlockSchema = z
  .object({ id: z.string(), snapshot: programSnapshotSchema.nullable() })
  .nullable();

const registrationShape = {
  id: z.string(),
  sequentialNumber: z.string(),
  title: z.string(),
  objective: z.string(),
  originalValue: moneySchema,
  originalPeriod: periodSchema,
  classification: z.enum(['CT', 'OS']),
  programId: z.string().nullable(),
  budgetPlanId: z.string().nullable(),
  categorizacao: z.string().nullable(),
  centroDeCusto: z.string().nullable(),
  costCenterRef: z.string().nullable(),
  categoryRef: z.string().nullable(),
  subcategoryRef: z.string().nullable(),
  program: programBlockSchema,
  contractorId: z.string(),
  contractorType: z.enum(['supplier', 'financier', 'collaborator', 'act']),
};

const effectiveShape = {
  signedAt: z.string().meta({ description: 'Data/hora de assinatura (ISO 8601)' }),
  currentValue: moneySchema,
  currentPeriod: periodSchema,
};

export const contractListItemSchema = z.discriminatedUnion('status', [
  z.object({ ...registrationShape, status: z.literal('Pending') }),
  z.object({ ...registrationShape, ...effectiveShape, status: z.literal('Active') }),
  z.object({
    ...registrationShape,
    ...effectiveShape,
    status: z.literal('Expired'),
    endedAt: z.string(),
  }),
  z.object({
    ...registrationShape,
    ...effectiveShape,
    status: z.literal('Terminated'),
    endedAt: z.string(),
    terminationReason: z.string().nullable(),
  }),
  z.object({ ...registrationShape, status: z.literal('Cancelled'), endedAt: z.string() }),
]);

export const contractListSchema = z.array(contractListItemSchema);

const LIST_LIMIT_MAX = 100;
const LIST_LIMIT_DEFAULT = 20;

export const contractListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(LIST_LIMIT_MAX).default(LIST_LIMIT_DEFAULT),
  order: z.enum(['ASC', 'DESC']).default('ASC'),
  search: z.string().min(1).optional(),
  status: z.enum(['Pending', 'Active', 'Expired', 'Terminated', 'Cancelled']).optional(),
  contractorId: uuidV4().optional(),
  contractorType: z.enum(['supplier', 'financier', 'collaborator', 'act']).optional(),
});

export type ContractListQuery = z.infer<typeof contractListQuerySchema>;

/**
 * Meta de paginação devolvida no envelope `{ items, meta }`.
 * Shape canônico harmonizado (HTTP-PAGINATION-HARMONIZE) — espelha partners:
 * `currentPage`, `itemsPerPage`, `itemCount`, `totalItems`, `totalPages`.
 */
const contractListMetaSchema = z.object({
  currentPage: z.number().int().meta({ description: 'Página atual (1-based)' }),
  itemsPerPage: z.number().int().meta({ description: 'Tamanho da página (limit)' }),
  itemCount: z.number().int().nonnegative().meta({ description: 'Nº de itens nesta página' }),
  totalItems: z
    .number()
    .int()
    .nonnegative()
    .meta({ description: 'Total de itens (todos os filtros)' }),
  totalPages: z.number().int().nonnegative().meta({ description: 'ceil(totalItems/itemsPerPage)' }),
});

/** Response paginado do GET /contracts (CTR-HTTP-CONTRACT-LIST-FILTERS). */
export const contractListPagedSchema = z.object({
  items: z.array(contractListItemSchema),
  meta: contractListMetaSchema,
});

export type ContractListPagedDto = z.infer<typeof contractListPagedSchema>;

/**
 * Detalhe "enxuto" de um contrato — mesmo shape do item de lista. Resposta das rotas
 * de ESCRITA (POST /contracts, activate, end, homologate) que serializam o agregado
 * via `contractToListItem` pós-save. NÃO inclui filhos.
 */
export const contractDetailSchema = contractListItemSchema;

export type ContractListItemDto = z.infer<typeof contractListItemSchema>;

/** Param de rota `:id` — UUID do contrato. Falha de formato → 400 (Zod, antes do domínio). */
export const contractIdParamSchema = z.object({
  id: uuidV4().meta({ description: 'UUID do contrato' }),
});

/**
 * Entrada da timeline (read-model, ADR-0022). `kind` é o discriminador EN do evento
 * de origem; o rótulo PT-BR é responsabilidade do formatter, fora da borda HTTP.
 * `actor`/`subjectAmendmentId` são best-effort (nem todo marco os carrega).
 */
export const timelineEntrySchema = z.object({
  eventId: z.string(),
  contractId: z.string(),
  kind: z.string().meta({ description: 'Tipo do evento de origem (discriminador EN)' }),
  occurredAt: z.string().meta({ description: 'Data/hora do marco (ISO 8601)' }),
  actor: z.string().nullable(),
  subjectAmendmentId: z.string().nullable(),
});

export const timelineSchema = z.array(timelineEntrySchema);

export type TimelineEntryDto = z.infer<typeof timelineEntrySchema>;

export const SEQUENTIAL_NUMBER_MAX_LENGTH = 16;

const contractWriteShape = {
  sequentialNumber: z.string().trim().max(SEQUENTIAL_NUMBER_MAX_LENGTH).optional(),
  title: z.string(),
  objective: z.string(),
  originalValueCents: z.number().int(),
  periodStart: z.string(),
  periodEnd: z.string().nullable(),
  contractor: z.object({
    type: z.enum(['supplier', 'financier', 'collaborator', 'act']),
    id: uuidV4(),
  }),
  classification: z.enum(['CT', 'OS']).optional(),
  programId: uuidV4().nullable().optional(),
  budgetPlanId: uuidV4().nullable().optional(),
  categorizacao: z.string().min(1).max(255).nullable().optional(),
  centroDeCusto: z.string().min(1).max(255).nullable().optional(),
  costCenterRef: uuidV4().nullable().optional(),
  categoryRef: uuidV4().nullable().optional(),
  subcategoryRef: uuidV4().nullable().optional(),
};

/** Body `POST /contracts` — discrimina cadastro (`Pending`) vs cadastro+assinatura (`Active`). */
export const createContractBodySchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('Pending'), ...contractWriteShape }),
  z.object({ mode: z.literal('Active'), ...contractWriteShape, signedAt: z.string() }),
]);

/**
 * Body `PATCH /contracts/:id` — só metadados de cadastro (US-002). `.strict()` rejeita
 * chaves não declaradas (incl. campos imutáveis como `originalValue` → 400 na borda, não
 * 422); `.refine` exige ≥1 campo (corpo vazio → 400). `title`/`objective` `min(1)`.
 */
export const patchContractMetadataBodySchema = z
  .object({
    title: z.string().min(1).optional(),
    objective: z.string().min(1).optional(),
    observations: z.string().max(1000).nullable().optional(),
    email: z.email().nullable().optional(),
    telephone: z.string().max(32).nullable().optional(),
    costCenterRef: uuidV4().nullable().optional(),
    categoryRef: uuidV4().nullable().optional(),
    subcategoryRef: uuidV4().nullable().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, {
    message: 'pelo menos um campo deve ser informado',
  });

/** Body `POST /contracts/:id/activate`. */
export const activateContractBodySchema = z.object({ signedAt: z.string() });

/**
 * Body `POST /contracts/:id/end` — `Expire` (chegada da data fim) ou `Terminate` (distrato).
 *
 * Distrato (`Terminate`) captura a **data efetiva** (`terminatedAt`, obrigatória) e o
 * **motivo** (`reason`, obrigatório) — CTR-HTTP-DISTRATO-DOCUMENTO. A validação de data
 * não-futura é do use case (comparada ao clock) → 422 `terminate-invalid-date`; a exigência
 * de documento `signed_termination` vinculado também → 422 `terminate-no-signed-document`.
 * `Expire` permanece sem campos extras (encerramento por chegada da data fim).
 */
export const endContractBodySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('Terminate'),
    terminatedAt: z
      .string()
      .min(1)
      .meta({ description: 'Data efetiva do distrato (ISO 8601, não-futura)' }),
    reason: z.string().min(1).meta({ description: 'Motivo/justificativa do distrato' }),
  }),
  z.object({ kind: z.literal('Expire') }),
]);

const amendmentWriteShape = {
  description: z.string(),
};

/** Body `POST /contracts/:id/amendments` — discrimina pelo `kind` do aditivo. */
export const createAmendmentBodySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('Addition'),
    ...amendmentWriteShape,
    impactValueCents: z.number().int(),
  }),
  z.object({
    kind: z.literal('Suppression'),
    ...amendmentWriteShape,
    impactValueCents: z.number().int(),
  }),
  z.object({ kind: z.literal('TermChange'), ...amendmentWriteShape, newEndDate: z.string() }),
  z.object({ kind: z.literal('Misc'), ...amendmentWriteShape }),
]);

/** Body `POST /contracts/:id/amendments/:amendmentId/homologate`. */
export const homologateBodySchema = z.object({ homologatedBy: z.string() });

/** Params da rota de homologação — contrato + aditivo (ambos UUID). */
export const amendmentParamSchema = z.object({
  id: uuidV4().meta({ description: 'UUID do contrato' }),
  amendmentId: uuidV4().meta({ description: 'UUID do aditivo' }),
});

const amendmentDtoShape = {
  id: z.string(),
  contractId: z.string(),
  amendmentNumber: z.string(),
  description: z.string(),
  status: z.string(),
  createdAt: z.string().meta({ description: 'Data/hora de criação (ISO 8601)' }),
  signedAt: z.string().nullable().meta({ description: 'Data de assinatura do aditivo (ISO 8601)' }),
};

/** Resposta de `POST /contracts/:id/amendments` — aditivo recém-criado (Pending). */
export const amendmentSchema = z.discriminatedUnion('kind', [
  z.object({
    ...amendmentDtoShape,
    kind: z.literal('Addition'),
    impactValueCents: z.number().int(),
  }),
  z.object({
    ...amendmentDtoShape,
    kind: z.literal('Suppression'),
    impactValueCents: z.number().int(),
  }),
  z.object({ ...amendmentDtoShape, kind: z.literal('TermChange'), newEndDate: z.string() }),
  z.object({ ...amendmentDtoShape, kind: z.literal('Misc') }),
]);

export type AmendmentDto = z.infer<typeof amendmentSchema>;

const DOCUMENT_CATEGORIES = [
  'signed_contract',
  'signed_amendment',
  'signed_termination',
  'opinion',
  'certificate',
  'justification',
  'technical_attachment',
  'publication',
  'other',
] as const;

/** Allowlist de mimeType aceito no upload (estende conforme o domínio exigir). */
const UPLOAD_MIME_ALLOWLIST = ['application/pdf'] as const;

/** Query de `POST …/documents` (E1/E2) — metadados do upload. */
export const uploadDocumentQuerySchema = z.object({
  categoria: z.enum(DOCUMENT_CATEGORIES),
  fileName: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[^/\\:*?"<>|]+$/, 'fileName contém caractere inválido'),
  mimeType: z.enum(UPLOAD_MIME_ALLOWLIST),
  signedElectronically: z.enum(['true', 'false']).transform((s) => s === 'true'),
});

/**
 * Query do upload+attach de documento ASSINADO ao aditivo (G2). Estende a query de upload
 * com `signedAt` (data de assinatura do aditivo), capturado no mesmo passo do attach. A
 * validade da data é do domínio (`Amendment.attachSignedDocument`) → 422; aqui só exige presença.
 */
export const amendmentDocumentUploadQuerySchema = uploadDocumentQuerySchema.extend({
  signedAt: z.string().min(1).meta({ description: 'Data de assinatura do aditivo (ISO 8601)' }),
});

/** Body de `POST …/documents/:documentId/supersede` (E3). */
export const supersedeDocumentBodySchema = z.object({
  supersededByDocumentId: uuidV4().meta({ description: 'UUID do documento substituto' }),
});

/**
 * Body de `DELETE …/documents/:documentId` (E4) — exclusão LÓGICA (RN-11, princípio #14).
 * `reason` é obrigatório (auditoria): não-vazio, ≤ 500 chars. Reason inválido → 400 (Zod).
 */
export const deleteDocumentBodySchema = z.object({
  reason: z
    .string()
    .min(1)
    .max(500)
    .meta({ description: 'Motivo da exclusão lógica (auditoria; 1..500 chars)' }),
});

/** Params da rota de supersede — contrato + documento. */
export const documentParamSchema = z.object({
  id: uuidV4().meta({ description: 'UUID do contrato' }),
  documentId: uuidV4().meta({ description: 'UUID do documento' }),
});

/** Resposta das rotas de documento — serialização do agregado `ContractDocument`. */
export const documentSchema = z.object({
  id: z.string(),
  parentType: z.enum(['Contract', 'Amendment']),
  parentId: z.string(),
  categoria: z.string(),
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  hashSha256: z.string(),
  bucket: z.string(),
  storageKey: z.string(),
  version: z.number().int(),
  status: z.string(),
  uploadedAt: z.string().meta({ description: 'Data/hora do upload (ISO 8601)' }),
});

export type DocumentDto = z.infer<typeof documentSchema>;

const childrenShape = {
  amendments: z.array(amendmentSchema),
  documents: z.array(documentSchema),
};

const bankAccountSchema = z.object({
  bank: z.string(),
  agency: z.string(),
  accountNumber: z.string(),
  checkDigit: z.string(),
});
const pixKeySchema = z.object({ keyType: z.string(), key: z.string() });
const contractorSnapshotSchema = z.object({
  name: z.string(),
  document: z.string(),
  updatedAt: z.string(),
  bankAccount: bankAccountSchema.nullable().optional(),
  pixKey: pixKeySchema.nullable().optional(),
});
const contractorBlockSchema = z.object({
  type: z.enum(['supplier', 'financier', 'collaborator', 'act']),
  id: z.string(),
  snapshot: contractorSnapshotSchema.nullable(),
});

const contractorDetailShape = {
  contractor: contractorBlockSchema,
  observations: z.string().nullable(),
  email: z.string().nullable(),
  telephone: z.string().nullable(),
};

export const contractFullDetailSchema = z.discriminatedUnion('status', [
  z.object({
    ...registrationShape,
    status: z.literal('Pending'),
    ...contractorDetailShape,
    ...childrenShape,
  }),
  z.object({
    ...registrationShape,
    ...effectiveShape,
    status: z.literal('Active'),
    ...contractorDetailShape,
    ...childrenShape,
  }),
  z.object({
    ...registrationShape,
    ...effectiveShape,
    status: z.literal('Expired'),
    endedAt: z.string(),
    ...contractorDetailShape,
    ...childrenShape,
  }),
  z.object({
    ...registrationShape,
    ...effectiveShape,
    status: z.literal('Terminated'),
    endedAt: z.string(),
    ...contractorDetailShape,
    ...childrenShape,
  }),
  z.object({
    ...registrationShape,
    status: z.literal('Cancelled'),
    endedAt: z.string(),
    ...contractorDetailShape,
    ...childrenShape,
  }),
]);

export type ContractDetailDto = z.infer<typeof contractFullDetailSchema>;

/**
 * `requestBody` das rotas de upload (E1/E2) — documenta o corpo binário no OpenAPI sem
 * reativar a validação Zod do corpo: o content-type `application/octet-stream` (≠
 * `application/json`) faz o validator pular o body, que segue opaco (`Buffer` via
 * `addContentTypeParser`, D1 do C3). É um `ZodOpenApiRequestBodyObject`, não um schema de validação.
 */
export const octetStreamUploadBody = (): {
  content: Record<string, { schema: z.ZodType }>;
} => ({
  content: {
    'application/octet-stream': {
      schema: z
        .instanceof(Buffer)
        .meta({ type: 'string', format: 'binary', description: 'Bytes do documento' }),
    },
  },
});

/**
 * Response `text/csv` do export (C4) — documenta o OpenAPI sem forçar serialização JSON. Factory
 * (instância nova por uso) pela mesma razão do corpo binário: evita reuso de referência no zod-openapi.
 */
export const csvResponse = (): { content: Record<string, { schema: z.ZodType }> } => ({
  content: {
    'text/csv': {
      schema: z.string().meta({ description: 'Listagem de contratos em CSV (RFC 4180)' }),
    },
  },
});
