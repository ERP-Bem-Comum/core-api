/**
 * Plugin HTTP do módulo financial (ADR-0025/0027/0037).
 *
 * Greenfield V2 → montado sob `/api/v2/financial` (ADR-0033; DEFAULT_API_PREFIX='/api/v2').
 * Zod contract-first (ADR-0027): schemas em schemas.ts, validação na borda, domínio recebe primitivos.
 * RBAC: requireAuth (401) + authorize(permission) (403) por rota.
 *
 * Rotas (todas sob /financial/documents):
 *   POST   /financial/documents                      fiscal-document:write  → saveDocument | saveDraft
 *   PATCH  /financial/documents/:id                  fiscal-document:write  → adjustDocument
 *   PATCH  /financial/documents/:id/payables/:pid    fiscal-document:write  → updatePayableDueDate (#270)
 *   POST   /financial/documents/:id/approve          payable:approve        → approveDocument
 *   POST   /financial/documents/:id/undo-approval    payable:approve        → undoApproval
 *   DELETE /financial/documents/:id                  fiscal-document:cancel → cancelDocument (204)
 *   GET    /financial/documents                      fiscal-document:read   → listDocuments
 *   GET    /financial/documents/:id                  fiscal-document:read   → findDocumentById
 *   GET    /financial/dashboard/recent-payments      reference:read         → listRecentPaid (#239)
 *   GET    /financial/dashboard/cost-centers         reference:read         → listDashboardCostCenters (#241)
 *   POST   /financial/payables:batch                 fiscal-document:read   → getPayablesSummaryByIds (#357)
 *   POST   /financial/documents:batch                fiscal-document:read   → getDocumentsSummaryByIds (#358)
 *
 * Mapa erro→HTTP (financial-http.md §Status codes):
 *   400 schema/ref inválida         Zod + financial-ref-invalid + document-id-invalid
 *   401/403                         requireAuth / authorize
 *   404 document-not-found
 *   409 transição inválida / cancel fora de Open
 *   422 net-value-not-positive / retention-not-allowed-for-type / document-incomplete
 */

import type { FastifyPluginAsync, FastifyReply, preHandlerAsyncHookHandler } from 'fastify';
import type {
  FastifyPluginAsyncZodOpenApi,
  FastifyZodOpenApiSchema,
  FastifyZodOpenApiTypeProvider,
} from 'fastify-zod-openapi';

import process from 'node:process';

import { ok } from '#src/shared/primitives/result.ts';
// import { resolveRbacMode } from '#src/modules/auth/public-api/http.ts';  ← descomentar junto com a guarda
import { sendResult } from '#src/shared/http/reply.ts';
import { toErrorEnvelope } from '#src/shared/http/errors.ts';
import { currentCorrelationId } from '#src/shared/observability/correlation.ts';
import { writeErrorStatus, toPublicCode, toPublicMessage } from './error-mapping.ts';

import * as DocumentId from '../../domain/shared/document-id.ts';
import type { SourceFileRef, SourceFileRefInput } from '../../domain/document/source-file-ref.ts';
import * as CedenteAccountId from '../../domain/cedente/cedente-account-id.ts';
import * as UserRef from '../../../../shared/kernel/user-ref.ts';
import type { CedenteAccount } from '../../domain/cedente/types.ts';
import { allMetadata } from '../../domain/document/document-type-metadata.ts';
import type { RetentionInput } from '../../domain/shared/retention.ts';
import type { SaveDraftCommand } from '../../application/use-cases/save-draft.ts';
import type { FindDuplicateDocumentQuery } from '../../application/use-cases/find-duplicate-document.ts';
import type { DocumentType } from '../../domain/document/types.ts';
import type { RegisteredTaxInput } from '../../domain/shared/registered-tax.ts';
import { FINANCIAL_PERMISSION } from '../../public-api/permissions.ts';
import {
  documentToDto,
  parseResultToDto,
  listItemToSummaryDto,
  timelineToDto,
  statementTransactionsToDto,
  paidPayablesToDto,
  suggestionsToDto,
  counterpartSuggestionsToDto,
  accountStatementToDto,
  transactionReconciliationToDto,
  reconciliationPeriodsToDto,
  statementSuggestionsToDto,
  categoriesToDto,
  costCentersToDto,
  programsToDto,
  documentTypeMetadataToDto,
  recentPaymentsToDto,
  noContractSuppliersToDto,
  dashboardCostCentersToDto,
  payableBatchItemToDto,
  documentBatchItemToDto,
  remittancePreviewToDto,
  generatedRemittanceToDto,
  discardedRemittanceToDto,
  remittanceToListItemDto,
  remittanceToDetailDto,
} from './dto.ts';
import type { DocumentListFilter } from '../../domain/document/query.ts';
import type { PayableListFilter, PayableListItem } from '../../domain/payable/query.ts';
import { isProductionEnv } from '#src/shared/runtime/node-env.ts';
import type { FinancialHttpDeps } from './composition.ts';
import { DATE_WINDOW_QUERY_FIELDS, dateWindowFromQuery } from './date-window-query.ts';
import {
  createDocumentBodySchema,
  adjustDocumentBodySchema,
  bulkUpdateDueDateBodySchema,
  bulkUpdateDueDateResponseSchema,
  approveBodySchema,
  cancelDocumentBodySchema,
  documentIdParamSchema,
  documentPayableParamsSchema,
  manualPaymentBodySchema,
  undoPayableBodySchema,
  updatePayableDueDateBodySchema,
  listDocumentsQuerySchema,
  documentResponseSchema,
  documentListResponseSchema,
  listPayablesQuerySchema,
  payableListResponseSchema,
  payableCountsQuerySchema,
  payableCountsResponseSchema,
  type PayableSummaryDto,
  payablesBatchBodySchema,
  payablesBatchResponseSchema,
  documentsBatchBodySchema,
  documentsBatchResponseSchema,
  remittancePreviewBodySchema,
  remittancePreviewResponseSchema,
  generateRemittanceBodySchema,
  generateRemittanceResponseSchema,
  remittanceListQuerySchema,
  vanReturnQuarantineQuerySchema,
  vanReturnQuarantineResponseSchema,
  remittanceListResponseSchema,
  remittanceDetailResponseSchema,
  remittanceIdParamSchema,
  discardRemittanceBodySchema,
  discardRemittanceResponseSchema,
  documentTimelineResponseSchema,
  importBankStatementBodySchema,
  importBankStatementResponseSchema,
  bankStatementIdParamSchema,
  statementTransactionsResponseSchema,
  confirmReconciliationBodySchema,
  confirmReconciliationResponseSchema,
  reconciliationIdParamSchema,
  undoReconciliationBodySchema,
  undoReconciliationResponseSchema,
  paidPayablesQuerySchema,
  paidPayablesResponseSchema,
  statementTransactionIdParamSchema,
  suggestionsResponseSchema,
  counterpartSuggestionsResponseSchema,
  confirmCounterpartBodySchema,
  confirmCounterpartResponseSchema,
  rejectSuggestionBodySchema,
  rejectSuggestionResponseSchema,
  manualEntryBodySchema,
  manualEntryResponseSchema,
  batchBodySchema,
  batchResponseSchema,
  closePeriodBodySchema,
  closePeriodResponseSchema,
  reopenPeriodResponseSchema,
  reconciliationPeriodIdParamSchema,
  exportReconciliationQuerySchema,
  exportReconciliationByRangeQuerySchema,
  createCedenteAccountBodySchema,
  editCedenteAccountBodySchema,
  cedenteAccountIdParamSchema,
  cedenteAccountResponseSchema,
  cedenteAccountListResponseSchema,
  cedenteAccountListQuerySchema,
  categoryListResponseSchema,
  costCenterListResponseSchema,
  programListResponseSchema,
  documentTypeMetadataListResponseSchema,
  recentPaymentsResponseSchema,
  noContractSuppliersResponseSchema,
  dashboardCostCentersResponseSchema,
  type CedenteAccountResponseDto,
  accountStatementQuerySchema,
  accountStatementResponseSchema,
  transactionReconciliationResponseSchema,
  reconciliationPeriodsQuerySchema,
  reconciliationPeriodsResponseSchema,
  statementSuggestionsResponseSchema,
  ingestDocumentQuerySchema,
  octetStreamIngestBody,
  createDocumentWithSourceFileBodySchema,
  submitDraftBodySchema,
  type SubmitDraftBody,
  parseDocumentQuerySchema,
  parseDocumentResponseSchema,
  ingestDocumentResponseSchema,
  duplicateCheckQuerySchema,
  duplicateCheckResponseSchema,
  writeConflictResponseSchema,
  type DuplicateCheckResponseDto,
  type DuplicateReason,
} from './schemas.ts';

export type FinancialHttpHooks = Readonly<{
  requireAuth: preHandlerAsyncHookHandler;
  /** Fábrica de preHandler RBAC — espelha ContractsHttpHooks. */
  authorize: (permissionName: string) => preHandlerAsyncHookHandler;
}>;

// ─── Classificação de erros → status HTTP + envelope público (OWASP API8 — #52) ──

const sendDomainError = (reply: FastifyReply, error: string): Promise<void> => {
  const requestId = currentCorrelationId() ?? reply.request.id;
  const status = writeErrorStatus(error);

  // 5xx não revela o componente interno (ex.: 'document-repository-failure', 'outbox-append-failed'):
  // envelope genérico ao cliente, code real apenas no log do servidor (espelha shared/http/reply.ts).
  if (status >= 500) {
    reply.request.log.error({ errorCode: error, status, requestId }, 'financial-domain-error-5xx');
    return reply
      .code(status)
      .send(
        toErrorEnvelope('internal', 'An internal error occurred', requestId),
      ) as unknown as Promise<void>;
  }

  // 4xx: o slug interno (mecanismo de concorrência, máquina de estados) NUNCA vaza no body —
  // code público estável + message PT-BR; o slug fica só no log (OWASP API8:2023).
  reply.request.log.debug({ errorCode: error, status, requestId }, 'financial-domain-error-4xx');
  return reply
    .code(status)
    .send(
      toErrorEnvelope(toPublicCode(error), toPublicMessage(error), requestId),
    ) as unknown as Promise<void>;
};

// #579: 400 de body inválido via FastifyReply plano (o type-provider da rota restringe `.code()` aos
// status declarados no response schema; o helper recebe o reply widened, como o sendDomainError).
const sendBadRequest = (reply: FastifyReply, message: string): Promise<void> =>
  reply
    .code(400)
    .send(
      toErrorEnvelope('validation', message, currentCorrelationId() ?? reply.request.id),
    ) as unknown as Promise<void>;

type DocumentIdentityFields = Readonly<{
  type?: DocumentType | null | undefined;
  supplierRef?: string | null | undefined;
  documentNumber?: string | null | undefined;
  series?: string | null | undefined;
  accessKey?: string | null | undefined;
}>;

const DUPLICATE_REASONS: ReadonlyMap<string, DuplicateReason> = new Map([
  ['document-duplicate-access-key', 'access-key'],
  ['document-duplicate-number', 'number'],
]);

const duplicateQueryOf = (
  fields: DocumentIdentityFields,
  documentId?: string,
): FindDuplicateDocumentQuery | null =>
  fields.type == null
    ? null
    : {
        type: fields.type,
        ...(fields.supplierRef != null ? { supplierRef: fields.supplierRef } : {}),
        ...(fields.documentNumber != null ? { documentNumber: fields.documentNumber } : {}),
        ...(fields.series != null ? { series: fields.series } : {}),
        ...(fields.accessKey != null ? { accessKey: fields.accessKey } : {}),
        ...(documentId !== undefined ? { documentId } : {}),
      };

const storedDuplicateQuery = async (
  deps: FinancialHttpDeps,
  rawId: string,
): Promise<FindDuplicateDocumentQuery | null> => {
  const id = DocumentId.rehydrate(rawId);
  if (!id.ok) return null;
  const found = await deps.findDocumentById(id.value);
  if (!found.ok) return null;
  const doc = found.value.document;
  return duplicateQueryOf(
    {
      type: doc.type,
      supplierRef: doc.supplier === null ? null : String(doc.supplier),
      documentNumber: doc.documentNumber,
      series: doc.series,
      accessKey: doc.accessKey,
    },
    rawId,
  );
};

const ingestDuplicateQuery = async (
  deps: FinancialHttpDeps,
  bytes: Uint8Array,
  mimeType: string,
): Promise<FindDuplicateDocumentQuery | null> => {
  const parsed = await deps.parseDocument({ bytes, mimeType });
  if (!parsed.ok) return null;
  return duplicateQueryOf({
    type: parsed.value.result?.type ?? null,
    supplierRef: parsed.value.supplierRef,
    documentNumber: parsed.value.result?.documentNumber ?? null,
  });
};

/**
 * Erro de escrita de documento. Na duplicidade, o 409 leva `duplicateReason` e, quando a consulta
 * acha o documento já lançado, `existingDocumentId`; os demais erros saem no envelope comum.
 *
 * @param deps - dependências HTTP do módulo
 * @param reply - resposta Fastify
 * @param error - slug interno do erro
 * @param identity - identidade do documento recusado, ou `null` quando não se conhece
 * @returns a resposta enviada
 * @see tests/modules/financial/adapters/http/document-duplicate.http.test.ts
 */
const sendWriteError = async (
  deps: FinancialHttpDeps,
  reply: FastifyReply,
  error: string,
  identity: FindDuplicateDocumentQuery | null,
): Promise<void> => {
  const duplicateReason = DUPLICATE_REASONS.get(error);
  if (duplicateReason === undefined) return sendDomainError(reply, error);

  const found = identity === null ? null : await deps.findDuplicateDocument(identity);
  const existingId = found?.ok === true && found.value !== null ? found.value.existingId : null;

  const requestId = currentCorrelationId() ?? reply.request.id;
  reply.request.log.debug({ errorCode: error, requestId }, 'financial-domain-error-4xx');
  const envelope = toErrorEnvelope(toPublicCode(error), toPublicMessage(error), requestId);
  return reply.code(writeErrorStatus(error)).send({
    error: {
      ...envelope.error,
      duplicateReason,
      ...(existingId !== null ? { existingDocumentId: String(existingId) } : {}),
    },
  }) as unknown as Promise<void>;
};

// ─── Helper: carrega stored document e serializa ──────────────────────────────

// Lê o estado pós-mutação do repositório e envia como DTO.
// `reply` já deve ter o status code correto definido pelo caller (200 ou 201).
// `composePayee=true` resolve o bloco bancário do favorecido via ADR-0032 (só no GET /:id).
const loadAndSerialize = async (
  deps: FinancialHttpDeps,
  reply: FastifyReply,
  rawId: string,
  composePayee = false,
): Promise<void> => {
  const idR = DocumentId.rehydrate(rawId);
  if (!idR.ok) return sendDomainError(reply, 'document-id-invalid');

  const found = await deps.findDocumentById(idR.value);
  if (!found.ok) return sendDomainError(reply, found.error);

  const { document, payables, version } = found.value;
  const payeeBank = composePayee
    ? await deps.resolvePayeeBank({
        kind: document.payeeKind ?? null,
        id: document.supplier !== null ? String(document.supplier) : null,
      })
    : null;

  return sendResult(reply, ok(documentToDto(document, payables, version, payeeBank)), {
    ok: reply.statusCode === 201 ? 201 : 200,
  });
};

// ─── Mapeadores de body Zod → command (bridge undefined→null para exactOptionalPropertyTypes) ──

// Campos opcionais do Zod chegam como `string | undefined`; os commands do domínio tipam como
// `string | null` (exactOptionalPropertyTypes proíbe undefined onde não é explícito). A ponte
// `?? null` converte antes de passar ao use case.

const toRetentionInputs = (
  retentions: readonly {
    type: 'ISS' | 'IRRF' | 'INSS' | 'CSRF';
    baseCents: string;
    rateBps: number;
    valueCents: string;
  }[],
): RetentionInput[] =>
  retentions.map((r) => ({
    type: r.type,
    baseCents: Number(r.baseCents),
    rateBps: r.rateBps,
    valueCents: Number(r.valueCents),
  }));

const toRegisteredTaxInputs = (
  taxes: readonly {
    type: 'ICMS' | 'IPI' | 'PIS' | 'COFINS' | 'CBS' | 'IBS_Municipal' | 'IBS_Estadual';
    baseCents: string;
    rateBps: number;
    valueCents: string;
  }[],
): RegisteredTaxInput[] =>
  taxes.map((t) => ({
    type: t.type,
    baseCents: Number(t.baseCents),
    rateBps: t.rateBps,
    valueCents: Number(t.valueCents),
  }));

// #579: campos crus do body → comando do rascunho (sem id/sourceFile — o caller adiciona). Defaults de
// cents/arrays garantidos pelo schema. Espelha o mapeamento do POST /documents asDraft.
const buildSaveDraftCommand = (
  body: SubmitDraftBody,
): Omit<SaveDraftCommand, 'id' | 'sourceFile'> => ({
  documentNumber: body.documentNumber ?? null,
  series: body.series ?? null,
  type: body.type ?? null,
  supplierRef: body.supplierRef ?? null,
  ...(body.payeeKind !== undefined ? { payeeKind: body.payeeKind } : {}),
  approverRef: body.approverRef ?? null,
  contractRef: body.contractRef ?? null,
  budgetPlanRef: body.budgetPlanRef ?? null,
  categoryRef: body.categoryRef ?? null,
  subcategoryRef: body.subcategoryRef ?? null,
  costCenterRef: body.costCenterRef ?? null,
  programRef: body.programRef ?? null,
  paymentMethod: body.paymentMethod ?? null,
  grossValueCents: body.grossValueCents !== undefined ? Number(body.grossValueCents) : null,
  sourceDiscountsCents: Number(body.sourceDiscountsCents),
  discountsCents: Number(body.discountsCents),
  penaltyCents: Number(body.penaltyCents),
  interestCents: Number(body.interestCents),
  retentions: toRetentionInputs(body.retentions),
  registeredTaxes: toRegisteredTaxInputs(body.registeredTaxes),
  dueDate: body.dueDate !== undefined ? new Date(body.dueDate) : null,
  issueDate: body.issueDate !== undefined ? new Date(body.issueDate) : null,
  description: body.description ?? null,
  accessKey: body.accessKey ?? null,
  competencia: body.competencia ?? null,
  contaDebitoRef: body.contaDebitoRef ?? null,
  paymentDetail: body.paymentDetail ?? null,
});

// Serializa a conta-cedente (019). Money em string (convenção); opcionais → null.
// #222: item da listagem payable-centric → DTO (centavos em string; data ISO).
const payableListItemToDto = (it: PayableListItem): PayableSummaryDto => ({
  payableId: it.payableId,
  documentId: it.documentId,
  documentNumber: it.documentNumber,
  series: it.series,
  documentType: it.documentType,
  kind: it.kind,
  retentionType: it.retentionType,
  valueCents: String(it.valueCents),
  dueDate: it.dueDate.toISOString().slice(0, 10), // #229: date-only (YYYY-MM-DD)
  status: it.status,
  supplierRef: it.supplierRef,
  contractRef: it.contractRef,
  issueDate: it.issueDate === null ? null : it.issueDate.toISOString().slice(0, 10),
  paymentMethod: it.paymentMethod,
  version: it.version,
  grossValueCents: it.grossValueCents === null ? null : String(it.grossValueCents),
  netValueCents: it.netValueCents === null ? null : String(it.netValueCents),
  paidAt: it.paidAt === null ? null : it.paidAt.toISOString().slice(0, 10),
});

const cedenteAccountToDto = (a: CedenteAccount): CedenteAccountResponseDto => ({
  id: String(a.id),
  bankCode: a.bankCode,
  bankName: a.bankName ?? null,
  type: a.type ?? null,
  typeLabel: a.typeLabel ?? null,
  agency: a.agency,
  agencyDigit: a.agencyDigit ?? null,
  accountNumber: a.accountNumber,
  accountDigit: a.accountDigit,
  convenio: a.convenio,
  document: a.document,
  status: a.status,
  nickname: a.nickname ?? null,
  openingBalanceCents: a.openingBalanceCents !== undefined ? String(a.openingBalanceCents) : null,
  openingBalanceDate: a.openingBalanceDate ?? null,
});

// #62: upload seguro da ingestão (portado de contracts/http/plugin.ts:125-167). bodyLimit por rota
// (não vaza o global de 1 MiB); magic-bytes contra mimeType mentido; sanitização anti header-injection.
const MAX_INGEST_BYTES = 20 * 1024 * 1024; // 20 MiB
// #577: base64 infla ~33%; + envelope JSON. bodyLimit ISOLADO na rota /with-source-file (não vaza p/
// as demais /financial — mesmo princípio do sub-scope octet-stream do ingest). ~28 MiB cobre 20 MiB
// em base64 + os campos do create; acima disso o Fastify rejeita no parse (413).
const MAX_CREATE_WITH_FILE_BYTES = Math.ceil(MAX_INGEST_BYTES * 1.4);
const PDF_MAGIC = Buffer.from('%PDF');
const XML_MIMES: ReadonlySet<string> = new Set(['text/xml', 'application/xml']);
// Sniff de conteúdo vs mimeType declarado (M2, CWE-434): PDF começa com `%PDF`; XML, com `<` (após
// BOM/whitespace). Bloqueia upload de blob arbitrário com Content-Type mentido.
const magicBytesMatch = (mimeType: string, bytes: Buffer): boolean => {
  if (mimeType === 'application/pdf') return bytes.subarray(0, 4).equals(PDF_MAGIC);
  if (XML_MIMES.has(mimeType)) {
    let i = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0; // pula BOM UTF-8
    while (i < bytes.length) {
      const b = bytes[i];
      if (b !== 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) break; // pula whitespace
      i += 1;
    }
    return bytes[i] === 0x3c; // '<'
  }
  return true;
};
// eslint-disable-next-line no-control-regex
const FILENAME_UNSAFE = /["\\\r\n\x00-\x1F\x7F]/g;
const sanitizeFilename = (name: string): string => {
  const cleaned = name.replace(FILENAME_UNSAFE, '_').trim();
  return cleaned.length > 0 ? cleaned : 'document';
};

// ─── Rotas ───────────────────────────────────────────────────────────────────

// A guarda `refuseUnderRbacBypass` viveu aqui (#634 / ADR-0052 / PR #723) e foi RETIRADA, não
// comentada — o mecanismo que a substitui está na rota `POST /financial/remittances`, no
// `hooks.authorize(..., { strict: true })`, com o raciocínio da troca escrito lá.
//
// Por que não sobreviveu: ela recusava com 503 sempre que o modo fosse `bypass`. Quando o bypass
// passou a ser o modo permanente da homologação, a condição deixou de discriminar coisa alguma —
// recusaria em todo ambiente, o tempo todo. Uma guarda que não distingue os casos que existem não
// protege: ou está desligada, ou derruba tudo.
//
// O que ela acertava, e o substituto preserva: a rota que move dinheiro não pode herdar a permissão
// aberta que o bypass concede às demais. O que ela acertava e se PERDEU: recusar antes da
// autenticação — ver a nota na rota.

/**
 * Força o registro de `GET /financial/remittances/:id/file` em TODO ambiente — decisão do dono
 * (Gabriel, 24/08/2026), risco assumido.
 *
 * MECANISMO, e a razão de ele ser um OR: a condição original (`!isProductionEnv`) fica **intacta**
 * logo ao lado. Para desfazer, apaga-se esta constante e o `|| FORCE_REMITTANCE_FILE_ROUTE` do `if`
 * — a validação de origem volta a valer sozinha, sem ninguém precisar reconstruí-la de memória.
 *
 * POR QUE existe: o comentário da rota promete "homologação apenas", mas o discriminador é o
 * `NODE_ENV`, e `Dockerfile:96` fixa `NODE_ENV=production` em toda imagem. Para o helper,
 * homologação **é** produção — então a rota não existia em nenhum ambiente containerizado, só em dev
 * local. O front recebia `404 Route not found` e o operador via o texto cru em inglês.
 *
 * ⚠️ O QUE ISSO ABRE: a rota passa a existir em produção, e serve um arquivo com o cadastro bancário
 * de TODOS os favorecidos do lote. O `authorize(remittanceRead)` dela não segura mais nada enquanto
 * `resolveRbacMode` estiver fixo em `bypass` — e o comentário da própria rota (logo abaixo) dizia que
 * não-registrar era a defesa justamente contra isso. Enquanto este toggle estiver `true`, não há
 * defesa nenhuma nessa rota. A via segura é território da #822.
 *
 * O `eslint-disable` no ponto de uso é parte do mecanismo, não descuido: o TS estreita esta const
 * para o literal `true`, e o `no-unnecessary-condition` está CERTO ao dizer que o OR é sempre
 * verdadeiro — é exatamente o que se quer aqui. Anotar `: boolean` para escapar dele apenas troca o
 * erro pelo `no-inferrable-types`. O disable fica como marcador visível da dívida e sai junto com o
 * resto do toggle.
 */
const FORCE_REMITTANCE_FILE_ROUTE = true;

const financialRoutes =
  (deps: FinancialHttpDeps, hooks: FinancialHttpHooks): FastifyPluginAsyncZodOpenApi =>
  async (scope) => {
    // #62 (M1): parser + rota de ingest ISOLADOS num sub-scope — o parser octet-stream (bodyLimit
    // 20 MiB) fica encapsulado aqui e NÃO vaza para as demais rotas de /financial. Sem isolamento, o
    // Parsing (que ocorre ANTES do preHandler no lifecycle do Fastify) alocaria 20 MiB pré-auth em
    // qualquer POST /financial/* com Content-Type: application/octet-stream.
    await scope.register(async (ingestScope: typeof scope) => {
      ingestScope.addContentTypeParser(
        'application/octet-stream',
        { parseAs: 'buffer', bodyLimit: MAX_INGEST_BYTES },
        (_req, body, done) => {
          done(null, body);
        },
      );

      // #62: POST /financial/documents/ingest — lê o PDF/XML, guarda o comprovante-fonte, cria
      // rascunho pré-preenchido (humano confere/submete). Upload seguro: magic-bytes + mime allowlist + auth.
      ingestScope.route({
        method: 'POST',
        url: '/financial/documents/ingest',
        preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.write)],
        schema: {
          querystring: ingestDocumentQuerySchema,
          body: octetStreamIngestBody(),
          response: { 201: ingestDocumentResponseSchema, 409: writeConflictResponseSchema },
        } satisfies FastifyZodOpenApiSchema,
        handler: async (req, reply) => {
          const bytes = req.body as unknown as Buffer;
          const q = req.query;
          if (!magicBytesMatch(q.mimeType, bytes)) {
            return sendDomainError(reply, 'document-magic-bytes-mismatch');
          }
          const result = await deps.ingestDocument({
            bytes, // Buffer é Uint8Array — sem cópia extra (m2)
            fileName: sanitizeFilename(q.fileName),
            mimeType: q.mimeType,
            uploadedBy: req.userId,
          });
          if (!result.ok) {
            const identity = DUPLICATE_REASONS.has(result.error)
              ? await ingestDuplicateQuery(deps, bytes, q.mimeType)
              : null;
            return sendWriteError(deps, reply, result.error, identity);
          }
          return reply.code(201).send({
            documentId: String(result.value.documentId),
            resolvedVia: result.value.resolvedVia,
          }) as unknown as Promise<void>;
        },
      });

      // #580: POST /financial/documents/parse — leitura PURA. Roda o mesmo leitor da ingestão e devolve
      // os campos extraídos (incl. supplierRef casado por CNPJ) SEM criar rascunho nem persistir nada.
      // Reusa o parser octet-stream + magic-bytes deste sub-scope. Restaura o auto-fill do fornecedor
      // no upload (que caiu quando o upload deixou de criar rascunho) p/ todos os layouts do leitor.
      ingestScope.route({
        method: 'POST',
        url: '/financial/documents/parse',
        preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.write)],
        schema: {
          querystring: parseDocumentQuerySchema,
          body: octetStreamIngestBody(),
          response: { 200: parseDocumentResponseSchema },
        } satisfies FastifyZodOpenApiSchema,
        handler: async (req, reply) => {
          const bytes = req.body as unknown as Buffer;
          const q = req.query;
          if (!magicBytesMatch(q.mimeType, bytes)) {
            return sendDomainError(reply, 'document-magic-bytes-mismatch');
          }
          const result = await deps.parseDocument({ bytes, mimeType: q.mimeType });
          if (!result.ok) return sendDomainError(reply, result.error);
          return sendResult(reply, ok(parseResultToDto(result.value)), { ok: 200 });
        },
      });
    });

    // #577: POST /financial/documents/with-source-file — cria o documento (Draft OU Open) JÁ COM o
    // comprovante, em UMA chamada atômica (base64 no JSON). Rota ISOLADA num sub-scope com bodyLimit
    // próprio (~28 MiB) — o base64 não vaza o limite p/ o create comum (parsing é pré-auth). Substitui
    // o fluxo ingest→rascunho-fantasma: o arquivo nasce no MESMO doc que o usuário salva.
    await scope.register(async (withFileScope: typeof scope) => {
      withFileScope.route({
        method: 'POST',
        url: '/financial/documents/with-source-file',
        bodyLimit: MAX_CREATE_WITH_FILE_BYTES,
        preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.write)],
        schema: {
          body: createDocumentWithSourceFileBodySchema,
          response: { 201: documentResponseSchema, 409: writeConflictResponseSchema },
        } satisfies FastifyZodOpenApiSchema,
        handler: async (req, reply) => {
          const body = req.body;

          // 1. Anexo (opcional): decodifica + revalida magic-bytes/tamanho (a allowlist de mime já
          //    é garantida pelo schema). Sem anexo → segue o fluxo normal, sem `sourceFile`.
          let sourceFileInput: SourceFileRefInput | undefined = undefined;
          let storedRef: SourceFileRef | undefined = undefined;
          const documentId = DocumentId.generate();
          if (body.sourceFile !== undefined) {
            const bytes = Buffer.from(body.sourceFile.base64, 'base64');
            if (bytes.length === 0 || !magicBytesMatch(body.sourceFile.mimeType, bytes)) {
              return sendDomainError(reply, 'document-magic-bytes-mismatch');
            }
            if (bytes.length > MAX_INGEST_BYTES) return sendDomainError(reply, 'source-too-large');

            const stored = await deps.uploadSourceFile({
              documentId,
              bytes,
              mimeType: body.sourceFile.mimeType,
              fileName: sanitizeFilename(body.sourceFile.fileName),
            });
            if (!stored.ok) return sendDomainError(reply, stored.error);
            storedRef = stored.value;
            sourceFileInput = {
              bucket: stored.value.bucket,
              key: stored.value.key,
              hashSha256: stored.value.hashSha256,
              sizeBytes: stored.value.sizeBytes,
              mimeType: stored.value.mimeType,
            };
          }

          // Compensação (F4): remove o comprovante órfão se o save falhar depois do upload.
          const compensate = async (): Promise<void> => {
            if (storedRef !== undefined) await deps.removeSourceFile(storedRef);
          };

          if (body.asDraft) {
            const result = await deps.saveDraft({
              id: documentId,
              documentNumber: body.documentNumber ?? null,
              series: body.series ?? null,
              type: body.type ?? null,
              supplierRef: body.supplierRef ?? null,
              ...(body.payeeKind !== undefined ? { payeeKind: body.payeeKind } : {}),
              approverRef: body.approverRef ?? null,
              contractRef: body.contractRef ?? null,
              budgetPlanRef: body.budgetPlanRef ?? null,
              categoryRef: body.categoryRef ?? null,
              subcategoryRef: body.subcategoryRef ?? null,
              costCenterRef: body.costCenterRef ?? null,
              programRef: body.programRef ?? null,
              paymentMethod: body.paymentMethod ?? null,
              grossValueCents:
                body.grossValueCents !== undefined ? Number(body.grossValueCents) : null,
              sourceDiscountsCents: Number(body.sourceDiscountsCents),
              discountsCents: Number(body.discountsCents),
              penaltyCents: Number(body.penaltyCents),
              interestCents: Number(body.interestCents),
              retentions: toRetentionInputs(body.retentions),
              registeredTaxes: toRegisteredTaxInputs(body.registeredTaxes),
              dueDate: body.dueDate !== undefined ? new Date(body.dueDate) : null,
              issueDate: body.issueDate !== undefined ? new Date(body.issueDate) : null,
              description: body.description ?? null,
              accessKey: body.accessKey ?? null,
              competencia: body.competencia ?? null,
              contaDebitoRef: body.contaDebitoRef ?? null,
              paymentDetail: body.paymentDetail ?? null,
              ...(sourceFileInput !== undefined ? { sourceFile: sourceFileInput } : {}),
            });
            if (!result.ok) {
              await compensate();
              return sendWriteError(deps, reply, result.error, duplicateQueryOf(body));
            }
            const idStr = String(result.value.documentId);
            reply.header('location', `/api/v2/financial/documents/${idStr}`);
            reply.code(201);
            return loadAndSerialize(deps, reply, idStr);
          }

          if (
            body.dueDate === undefined ||
            body.type === undefined ||
            body.documentNumber === undefined ||
            body.supplierRef === undefined ||
            body.paymentMethod === undefined ||
            body.grossValueCents === undefined
          ) {
            await compensate();
            return sendDomainError(reply, 'document-incomplete');
          }
          const result = await deps.saveDocument({
            id: documentId,
            documentNumber: body.documentNumber,
            series: body.series ?? null,
            type: body.type,
            supplierRef: body.supplierRef,
            ...(body.payeeKind !== undefined ? { payeeKind: body.payeeKind } : {}),
            approverRef: body.approverRef ?? null,
            contractRef: body.contractRef ?? null,
            budgetPlanRef: body.budgetPlanRef ?? null,
            categoryRef: body.categoryRef ?? null,
            subcategoryRef: body.subcategoryRef ?? null,
            costCenterRef: body.costCenterRef ?? null,
            programRef: body.programRef ?? null,
            paymentMethod: body.paymentMethod,
            grossValueCents: Number(body.grossValueCents),
            sourceDiscountsCents: Number(body.sourceDiscountsCents),
            discountsCents: Number(body.discountsCents),
            penaltyCents: Number(body.penaltyCents),
            interestCents: Number(body.interestCents),
            retentions: toRetentionInputs(body.retentions),
            registeredTaxes: toRegisteredTaxInputs(body.registeredTaxes),
            dueDate: new Date(body.dueDate),
            issueDate: body.issueDate !== undefined ? new Date(body.issueDate) : null,
            description: body.description ?? null,
            accessKey: body.accessKey ?? null,
            competencia: body.competencia ?? null,
            contaDebitoRef: body.contaDebitoRef ?? null,
            paymentDetail: body.paymentDetail ?? null,
            ...(sourceFileInput !== undefined ? { sourceFile: sourceFileInput } : {}),
          });
          if (!result.ok) {
            await compensate();
            return sendWriteError(deps, reply, result.error, duplicateQueryOf(body));
          }
          const idStr = String(result.value.documentId);
          reply.header('location', `/api/v2/financial/documents/${idStr}`);
          reply.code(201);
          return loadAndSerialize(deps, reply, idStr);
        },
      });
    });

    // POST /financial/documents — cria documento (Open ou Draft).
    scope.route({
      method: 'POST',
      url: '/financial/documents',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.write)],
      schema: {
        body: createDocumentBodySchema,
        response: { 201: documentResponseSchema, 409: writeConflictResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const body = req.body;

        if (body.asDraft) {
          // Rascunho — campos opcionais. `undefined` → `null` (exactOptionalPropertyTypes).
          const result = await deps.saveDraft({
            documentNumber: body.documentNumber ?? null,
            series: body.series ?? null,
            type: body.type ?? null,
            supplierRef: body.supplierRef ?? null,
            ...(body.payeeKind !== undefined ? { payeeKind: body.payeeKind } : {}),
            approverRef: body.approverRef ?? null,
            contractRef: body.contractRef ?? null,
            budgetPlanRef: body.budgetPlanRef ?? null,
            categoryRef: body.categoryRef ?? null,
            subcategoryRef: body.subcategoryRef ?? null,
            costCenterRef: body.costCenterRef ?? null,
            programRef: body.programRef ?? null,
            paymentMethod: body.paymentMethod ?? null,
            grossValueCents:
              body.grossValueCents !== undefined ? Number(body.grossValueCents) : null,
            sourceDiscountsCents: Number(body.sourceDiscountsCents),
            discountsCents: Number(body.discountsCents),
            penaltyCents: Number(body.penaltyCents),
            interestCents: Number(body.interestCents),
            retentions: toRetentionInputs(body.retentions),
            registeredTaxes: toRegisteredTaxInputs(body.registeredTaxes),
            dueDate: body.dueDate !== undefined ? new Date(body.dueDate) : null,
            issueDate: body.issueDate !== undefined ? new Date(body.issueDate) : null,
            description: body.description ?? null,
            accessKey: body.accessKey ?? null,
            competencia: body.competencia ?? null,
            contaDebitoRef: body.contaDebitoRef ?? null,
            paymentDetail: body.paymentDetail ?? null,
          });
          if (!result.ok) {
            return sendWriteError(deps, reply, result.error, duplicateQueryOf(body));
          }
          const idStr = String(result.value.documentId);
          reply.header('location', `/api/v2/financial/documents/${idStr}`);
          reply.code(201);
          return loadAndSerialize(deps, reply, idStr);
        }

        // Open — dueDate + os 5 campos do #534 obrigatórios (o superRefine já garante o 400; este
        // guard estreita os opcionais do tipo para o saveDocument sem non-null assertion).
        if (
          body.dueDate === undefined ||
          body.type === undefined ||
          body.documentNumber === undefined ||
          body.supplierRef === undefined ||
          body.paymentMethod === undefined ||
          body.grossValueCents === undefined
        ) {
          return sendDomainError(reply, 'document-incomplete');
        }
        const result = await deps.saveDocument({
          documentNumber: body.documentNumber,
          series: body.series ?? null,
          type: body.type,
          supplierRef: body.supplierRef,
          ...(body.payeeKind !== undefined ? { payeeKind: body.payeeKind } : {}),
          approverRef: body.approverRef ?? null,
          contractRef: body.contractRef ?? null,
          budgetPlanRef: body.budgetPlanRef ?? null,
          categoryRef: body.categoryRef ?? null,
          subcategoryRef: body.subcategoryRef ?? null,
          costCenterRef: body.costCenterRef ?? null,
          programRef: body.programRef ?? null,
          paymentMethod: body.paymentMethod,
          grossValueCents: Number(body.grossValueCents),
          sourceDiscountsCents: Number(body.sourceDiscountsCents),
          discountsCents: Number(body.discountsCents),
          penaltyCents: Number(body.penaltyCents),
          interestCents: Number(body.interestCents),
          retentions: toRetentionInputs(body.retentions),
          registeredTaxes: toRegisteredTaxInputs(body.registeredTaxes),
          dueDate: new Date(body.dueDate),
          issueDate: body.issueDate !== undefined ? new Date(body.issueDate) : null,
          description: body.description ?? null,
          accessKey: body.accessKey ?? null,
          competencia: body.competencia ?? null,
          contaDebitoRef: body.contaDebitoRef ?? null,
          paymentDetail: body.paymentDetail ?? null,
        });
        if (!result.ok) {
          return sendWriteError(deps, reply, result.error, duplicateQueryOf(body));
        }
        const idStr = String(result.value.documentId);
        reply.header('location', `/api/v2/financial/documents/${idStr}`);
        reply.code(201);
        return loadAndSerialize(deps, reply, idStr);
      },
    });

    // PATCH /financial/documents/due-date — alteração de vencimento em LOTE (#162).
    // Rota ESTÁTICA: no find-my-way precede `/:id` (não é sombreada pelo parametrico).
    // Falha PARCIAL por item — sempre 200 com o mapa de resultados; 400 só p/ payload inválido.
    scope.route({
      method: 'PATCH',
      url: '/financial/documents/due-date',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.write)],
      schema: {
        body: bulkUpdateDueDateBodySchema,
        response: { 200: bulkUpdateDueDateResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const body = req.body;
        const result = await deps.bulkUpdateDueDate({
          items: body.items.map((i) => ({ documentId: i.id, expectedVersion: i.version })),
          dueDate: new Date(body.dueDate),
          actor: req.userId,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok({ results: result.value }), { ok: 200 });
      },
    });

    // PATCH /financial/documents/:id — ajusta documento Open.
    scope.route({
      method: 'PATCH',
      url: '/financial/documents/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.write)],
      schema: {
        params: documentIdParamSchema,
        body: adjustDocumentBodySchema,
        response: { 200: documentResponseSchema, 409: writeConflictResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const body = req.body;
        const result = await deps.adjustDocument({
          documentId: req.params.id,
          // #1057: autor do ajuste na trilha.
          actor: req.userId,
          // Optimistic lock (FR-009): propaga `body.version` → `cmd.expectedVersion`.
          expectedVersion: body.version,
          ...(body.grossValueCents !== undefined
            ? { grossValueCents: Number(body.grossValueCents) }
            : {}),
          ...(body.sourceDiscountsCents !== undefined
            ? { sourceDiscountsCents: Number(body.sourceDiscountsCents) }
            : {}),
          ...(body.discountsCents !== undefined
            ? { discountsCents: Number(body.discountsCents) }
            : {}),
          ...(body.penaltyCents !== undefined ? { penaltyCents: Number(body.penaltyCents) } : {}),
          ...(body.interestCents !== undefined
            ? { interestCents: Number(body.interestCents) }
            : {}),
          ...(body.retentions !== undefined
            ? { retentions: toRetentionInputs(body.retentions) }
            : {}),
          ...(body.dueDate !== undefined ? { dueDate: new Date(body.dueDate) } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          // #273 US2: null apaga; undefined preserva (exactOptionalPropertyTypes).
          ...(body.paymentDetail !== undefined ? { paymentDetail: body.paymentDetail } : {}),
          // #1057: edição do Aprovado — forma do título pai e categorização (5 níveis).
          ...(body.paymentMethod !== undefined ? { paymentMethod: body.paymentMethod } : {}),
          ...(body.taxonomy !== undefined ? { taxonomy: body.taxonomy } : {}),
        });
        // `.error.error` é o preço do envelope discriminado (`AdjustDocumentFailure`): ambos os
        // `kind` carregam o slug, então o mapeamento atual segue valendo sem ramificar. Quando a
        // evidência da recusa por título preso for ligada, é aqui que `kind === 'held-payables'`
        // ganha tratamento próprio — e é aqui que a exceção à regra de não vazar detalhe no body
        // (linhas 201-202) precisará da justificativa por escrito, ao lado dela.
        if (!result.ok) {
          const identity = DUPLICATE_REASONS.has(result.error.error)
            ? await storedDuplicateQuery(deps, req.params.id)
            : null;
          return sendWriteError(deps, reply, result.error.error, identity);
        }
        return loadAndSerialize(deps, reply, req.params.id);
      },
    });

    // POST /financial/documents/:id/approve — Open → Approved.
    scope.route({
      method: 'POST',
      url: '/financial/documents/:id/approve',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.payableApprove)],
      schema: {
        params: documentIdParamSchema,
        body: approveBodySchema,
        response: { 200: documentResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.approveDocument({
          documentId: req.params.id,
          approvedBy: req.userId,
          // Optimistic lock (FR-009): propaga `body.version` → `cmd.expectedVersion`.
          expectedVersion: req.body.version,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return loadAndSerialize(deps, reply, req.params.id);
      },
    });

    // POST /financial/documents/:id/payables/:payableId/manual-payment — baixa manual de UM título
    // (Aprovado→Pago, por título — #201/#219). RBAC payable:approve; actor = usuário autenticado.
    scope.route({
      method: 'POST',
      url: '/financial/documents/:id/payables/:payableId/manual-payment',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.payableApprove)],
      schema: {
        params: documentPayableParamsSchema,
        body: manualPaymentBodySchema,
        response: { 200: documentResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.registerManualPayment({
          documentId: req.params.id,
          payableId: req.params.payableId,
          paidBy: req.userId,
          // Optimistic lock (FR-009): propaga `body.version` → `cmd.expectedVersion`.
          expectedVersion: req.body.version,
          // #232: data de pagamento informada pelo operador (ancora o match da conciliação).
          ...(req.body.paidAt !== undefined ? { paidAt: req.body.paidAt } : {}),
          ...(req.body.reason !== undefined ? { reason: req.body.reason } : {}),
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return loadAndSerialize(deps, reply, req.params.id);
      },
    });

    // #61 — desfazer a baixa de UM título: `Paid` → status anterior à baixa (Aprovado ou Transmitido),
    // data de pagamento some, motivo obrigatório na trilha. Mesma permissão da baixa (decisão da P.O.).
    scope.route({
      method: 'POST',
      url: '/financial/documents/:id/payables/:payableId/undo-manual-payment',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.payableApprove)],
      schema: {
        params: documentPayableParamsSchema,
        body: undoPayableBodySchema,
        response: { 200: documentResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.undoManualPayment({
          documentId: req.params.id,
          payableId: req.params.payableId,
          undoneBy: req.userId,
          reason: req.body.reason,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return loadAndSerialize(deps, reply, req.params.id);
      },
    });

    // PATCH /financial/documents/:id/payables/:payableId — vencimento de UM título isolado (#270).
    // Não propaga ao documento-pai nem aos irmãos (contrasta com PATCH /documents/:id → editMetadata).
    scope.route({
      method: 'PATCH',
      url: '/financial/documents/:id/payables/:payableId',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.write)],
      schema: {
        params: documentPayableParamsSchema,
        body: updatePayableDueDateBodySchema,
        response: { 200: documentResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.updatePayableDueDate({
          documentId: req.params.id,
          payableId: req.params.payableId,
          // `version` segue no contrato, mas não protege mais esta escrita: ela não altera o
          // documento. Quem protege é o `expectedDueDate` abaixo, comparado no próprio título.
          expectedVersion: req.body.version,
          dueDate: new Date(req.body.dueDate),
          expectedDueDate: new Date(req.body.expectedDueDate),
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return loadAndSerialize(deps, reply, req.params.id);
      },
    });

    // POST /financial/documents/:id/undo-approval — Approved → Open.
    scope.route({
      method: 'POST',
      url: '/financial/documents/:id/undo-approval',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.payableApprove)],
      schema: {
        params: documentIdParamSchema,
        body: approveBodySchema,
        response: { 200: documentResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.undoApproval({
          documentId: req.params.id,
          // Optimistic lock (FR-009): propaga `body.version` → `cmd.expectedVersion`.
          expectedVersion: req.body.version,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return loadAndSerialize(deps, reply, req.params.id);
      },
    });

    // POST /financial/documents/:id/submit — finaliza rascunho (Draft → Open) (#91).
    scope.route({
      method: 'POST',
      url: '/financial/documents/:id/submit',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.write)],
      // #579: body OPCIONAL com os campos revisados (não declarado no schema p/ preservar o submit
      // SEM corpo — backward-compat; validado por safeParse abaixo).
      schema: {
        params: documentIdParamSchema,
        response: { 200: documentResponseSchema, 409: writeConflictResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        // #579: promover NO LUGAR com os campos revisados (sem duplicata). Se o corpo traz campos,
        // atualiza o rascunho (upsert por id, preservando o comprovante) e então promove — numa chamada.
        const raw = req.body;
        const hasFields = raw != null && typeof raw === 'object' && Object.keys(raw).length > 0;
        if (hasFields) {
          const parsed = submitDraftBodySchema.safeParse(raw);
          if (!parsed.success) {
            return sendBadRequest(reply, 'Corpo inválido para finalizar o rascunho.');
          }
          const idR = DocumentId.rehydrate(req.params.id);
          if (!idR.ok) return sendDomainError(reply, 'document-id-invalid');
          const found = await deps.findDocumentById(idR.value);
          if (!found.ok) return sendDomainError(reply, found.error);

          // Preserva o comprovante-fonte já anexado ao rascunho (a remontagem zeraria a ref sem isto).
          const ref = found.value.document.sourceFileRef;
          const draftResult = await deps.saveDraft({
            id: idR.value,
            ...buildSaveDraftCommand(parsed.data),
            ...(ref !== null
              ? {
                  sourceFile: {
                    bucket: ref.bucket,
                    key: ref.key,
                    hashSha256: ref.hashSha256,
                    sizeBytes: ref.sizeBytes,
                    mimeType: ref.mimeType,
                  },
                }
              : {}),
          });
          if (!draftResult.ok) {
            const identity = duplicateQueryOf(parsed.data, req.params.id);
            return sendWriteError(deps, reply, draftResult.error, identity);
          }
        }

        const result = await deps.submitDraft({ documentId: req.params.id });
        if (!result.ok) {
          const identity = DUPLICATE_REASONS.has(result.error)
            ? await storedDuplicateQuery(deps, req.params.id)
            : null;
          return sendWriteError(deps, reply, result.error, identity);
        }
        return loadAndSerialize(deps, reply, req.params.id);
      },
    });

    // DELETE /financial/documents/:id — cancela (só Open); hard delete. 204 sem corpo.
    // Exige `version` no body (optimistic lock — #55/FR-009): versão defasada → 409.
    scope.route({
      method: 'DELETE',
      url: '/financial/documents/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.cancel)],
      schema: {
        params: documentIdParamSchema,
        body: cancelDocumentBodySchema,
        // 204 sem body → sem response schema (convenção das rotas 204 deste projeto).
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.cancelDocument({
          documentId: req.params.id,
          expectedVersion: req.body.version,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return reply.code(204).send() as unknown as Promise<void>;
      },
    });

    // GET /financial/documents — listagem paginada real (US1; read path no writer pool — ADR-0003).
    scope.route({
      method: 'GET',
      url: '/financial/documents',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        querystring: listDocumentsQuerySchema,
        response: { 200: documentListResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const q = req.query;
        // #164: type/supplierRef aceitam single (retrocompat) ou lista → normaliza para o campo certo.
        const supplierFilter = Array.isArray(q.supplierRef)
          ? { supplierRefs: q.supplierRef }
          : q.supplierRef !== undefined
            ? { supplierRef: q.supplierRef }
            : {};
        const typeFilter = Array.isArray(q.type)
          ? { types: q.type }
          : q.type !== undefined
            ? { type: q.type }
            : {};
        const filter: DocumentListFilter = {
          ...(q.status !== undefined ? { status: q.status } : {}),
          ...supplierFilter,
          ...typeFilter,
          ...dateWindowFromQuery(q, DATE_WINDOW_QUERY_FIELDS),
          ...(q.q !== undefined ? { q: q.q } : {}), // #167: busca textual (já trimada pelo schema)
          ...(q.contractRef !== undefined ? { contractRef: q.contractRef } : {}),
          ...(q.programRef !== undefined ? { programRef: q.programRef } : {}),
          ...(q.valorMin !== undefined ? { valorMin: q.valorMin } : {}),
          ...(q.valorMax !== undefined ? { valorMax: q.valorMax } : {}),
          ...(q.sort !== undefined ? { sort: q.sort } : {}),
          ...(q.order !== undefined ? { order: q.order } : {}),
        };
        const result = await deps.listDocuments(filter, q.page, q.pageSize);
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(
          reply,
          ok({
            items: result.value.items.map(listItemToSummaryDto),
            page: result.value.page,
            pageSize: result.value.pageSize,
            total: result.value.total,
          }),
          { ok: 200 },
        );
      },
    });

    // GET /financial/payable-titles/counts — contagem agregada por status (#536). 1 request no lugar
    // de ~6 (chips do grid). Rota estática — precede a lista `/payable-titles` (sem conflito no find-my-way).
    scope.route({
      method: 'GET',
      url: '/financial/payable-titles/counts',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        querystring: payableCountsQuerySchema,
        response: { 200: payableCountsResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const q = req.query;
        // Filtro dos TÍTULOS (sem `status` — queremos o breakdown completo).
        const payableFilter: PayableListFilter = {
          ...(q.documentType !== undefined ? { documentType: q.documentType } : {}),
          ...(q.supplierRef !== undefined ? { supplierRef: q.supplierRef } : {}),
          ...dateWindowFromQuery(q, DATE_WINDOW_QUERY_FIELDS),
        };
        const counts = await deps.countPayableTitles(payableFilter);
        if (!counts.ok) return sendDomainError(reply, counts.error);

        // Rascunho (Draft) vive na tabela de documentos (sem título) — reusa a listagem com pageSize 1
        // só para o `total`, aplicando os mesmos filtros da lista.
        const draftFilter: DocumentListFilter = {
          status: 'Draft',
          ...(q.supplierRef !== undefined ? { supplierRef: q.supplierRef } : {}),
          ...(q.documentType !== undefined ? { type: q.documentType } : {}),
          ...dateWindowFromQuery(q, DATE_WINDOW_QUERY_FIELDS),
        };
        const drafts = await deps.listDocuments(draftFilter, 1, 1);
        if (!drafts.ok) return sendDomainError(reply, drafts.error);

        return sendResult(
          reply,
          ok({
            total: counts.value.total,
            draft: drafts.value.total,
            byStatus: counts.value.byStatus,
          }),
          { ok: 200 },
        );
      },
    });

    // GET /financial/payable-titles — listagem payable-centric (#201/#222): pai + filhos como linhas
    // pagáveis (status próprio por título). Distinta da busca de conciliação GET /payables?status=Paid.
    scope.route({
      method: 'GET',
      url: '/financial/payable-titles',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        querystring: listPayablesQuerySchema,
        response: { 200: payableListResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const q = req.query;
        const filter: PayableListFilter = {
          ...(q.status !== undefined ? { status: q.status } : {}),
          ...(q.documentType !== undefined ? { documentType: q.documentType } : {}),
          ...(q.supplierRef !== undefined ? { supplierRef: q.supplierRef } : {}),
          ...dateWindowFromQuery(q, DATE_WINDOW_QUERY_FIELDS),
        };
        const result = await deps.listPayables(filter, q.page, q.pageSize);
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(
          reply,
          ok({
            items: result.value.items.map(payableListItemToDto),
            page: result.value.page,
            pageSize: result.value.pageSize,
            total: result.value.total,
          }),
          { ok: 200 },
        );
      },
    });

    // POST /financial/payables:batch — resolve payableId[] em lote (#357, ADR-0049). Custom method
    // AIP-136: find-my-way trata ':' como início de parâmetro, então `/payables:batch` cru capturaria
    // qualquer `/payables*` (ex.: POST /payablesXYZ → 200). A regex `^:batch$` fixa o literal e devolve
    // 404 p/ paths irmãos fora do custom method (ver 000-request.md §Decisão de roteamento). Declarada
    // como rota estática, antes de eventuais `/:id` irmãs.
    scope.route({
      method: 'POST',
      url: '/financial/payables:action(^:batch$)',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        body: payablesBatchBodySchema,
        response: { 200: payablesBatchResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const { refs } = req.body;
        const result = await deps.getPayablesSummaryByIds(refs);
        if (!result.ok) return sendDomainError(reply, result.error);
        const rows = result.value;
        const found = new Set(rows.map((r) => r.payableId));
        const missing = refs.filter((ref) => !found.has(ref));
        return sendResult(reply, ok({ items: rows.map(payableBatchItemToDto), missing }), {
          ok: 200,
        });
      },
    });

    // POST /financial/documents:batch — resolve documentId[] em lote (#358, ADR-0049). Custom method
    // AIP-136: mesma técnica do payables:batch — a regex `^:batch$` fixa o literal e devolve 404 p/
    // paths irmãos (ex.: POST /documentsXYZ). Declarada como rota estática, antes da `/:id` irmã.
    scope.route({
      method: 'POST',
      url: '/financial/documents:action(^:batch$)',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        body: documentsBatchBodySchema,
        response: { 200: documentsBatchResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const { refs } = req.body;
        const result = await deps.getDocumentsSummaryByIds(refs);
        if (!result.ok) return sendDomainError(reply, result.error);
        const rows = result.value;
        const found = new Set(rows.map((r) => r.documentId));
        const missing = refs.filter((ref) => !found.has(ref));
        return sendResult(reply, ok({ items: rows.map(documentBatchItemToDto), missing }), {
          ok: 200,
        });
      },
    });

    // POST /financial/remittances — GERA a remessa (#720).
    //
    // ⚠️ Única rota do módulo cuja chamada MOVE DINHEIRO: consome NSA, prende os documentos e grava
    // em `saida/`, e gravar ali é enfileirar pagamento no banco (ADR-0060).
    //
    // ⚠️ ESTA ROTA NÃO TEM GUARDA DE AUTORIZAÇÃO EFETIVA HOJE, e isso é decisão, não esquecimento.
    //
    // `hooks.authorize` abaixo é no-op sob `AUTH_RBAC_MODE=bypass` (ADR-0052), que é como todo
    // ambiente roda — inclusive produção, por decisão do dono (#634). Na prática: **qualquer usuário
    // autenticado gera remessa**, o que consome NSA, prende os documentos e grava em `saida/` —
    // enfileirar pagamento no banco (ADR-0060), sem desfazer.
    //
    // Uma guarda por MODO viveu aqui e foi retirada (bloco acima). Uma guarda por PERMISSÃO chegou a
    // ser desenhada e medida — `authorize` com `{ strict: true }`, cobrando `remittance:generate`
    // mesmo sob bypass — e foi **recusada em 25/08/2026 pelo dono**: enquanto o modelo de permissões
    // não for validado com a gerência e o time de negócio, nenhuma rota exige permissão, e a que
    // move dinheiro não é exceção. Fixar permissão em código antes desse acordo é congelar um
    // desenho que ainda vai mudar.
    //
    // **O gatilho para reabrir é de negócio, não técnico:** o aceite do modelo de permissões. Quem
    // for reabrir, a análise já está feita (H1+H3, sessão de 25/08) e o custo medido: ~6 arquivos.
    scope.route({
      method: 'POST',
      url: '/financial/remittances',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.remittanceGenerate)],
      schema: {
        body: generateRemittanceBodySchema,
        response: { 201: generateRemittanceResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const cedenteAccountId = CedenteAccountId.rehydrate(req.body.cedenteAccountId);
        if (!cedenteAccountId.ok) return sendDomainError(reply, 'financial-ref-invalid');
        // #823: o autor do marco "Transmitido" na trilha de cada título.
        const generatedBy = UserRef.rehydrate(req.userId);
        if (!generatedBy.ok) return sendDomainError(reply, generatedBy.error);

        const result = await deps.generateRemittance({
          cedenteAccountId: cedenteAccountId.value,
          payableIds: req.body.payableIds,
          generatedBy: generatedBy.value,
        });
        if (!result.ok) return sendDomainError(reply, result.error);

        return sendResult(reply, ok(generatedRemittanceToDto(result.value)), { ok: 201 });
      },
    });

    // POST /financial/remittances/:id/discard — DESCARTA a remessa e devolve os títulos (#792,
    // ADR-0065 §4).
    //
    // ⚠️ **A assimetria com a geração, logo acima, é deliberada — não a "corrija".** A geração leva
    // `refuseUnderRbacBypass` porque gravar em `saida/` é enfileirar pagamento no banco (ADR-0060), e
    // sob `AUTH_RBAC_MODE=bypass` todo autenticado é super-usuário (ADR-0052): a rota se recusa
    // sozinha em vez de confiar na disciplina de deploy.
    //
    // O descarte NÃO tem essa guarda, por decisão do Gabriel (24/08): ele **desfaz** um registro
    // nosso e devolve títulos a `Approved` — nenhum efeito no banco, nenhum dinheiro em movimento —,
    // e precisa funcionar em ambiente com bypass, que é como a demo roda. Copiar a guarda para cá
    // deixaria a operação de correção indisponível justamente onde ela é mais necessária.
    //
    // A alçada é a MESMA da geração (`remittance:generate`), e não uma permissão nova: descartar
    // libera título para entrar em remessa nova, então quem pode descartar é quem já pode disparar.
    // Uma `remittance:discard` própria exigiria semeadura (#462/#496) sem separar poder algum.
    scope.route({
      method: 'POST',
      url: '/financial/remittances/:id/discard',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.remittanceGenerate)],
      schema: {
        params: remittanceIdParamSchema,
        body: discardRemittanceBodySchema,
        response: { 200: discardRemittanceResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.discardRemittance({
          remittanceId: req.params.id,
          reason: req.body.reason,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(discardedRemittanceToDto(result.value)), { ok: 200 });
      },
    });

    // POST /financial/remittances:preview — pré-voo do lote (#720). Custom method AIP-136, mesma
    // técnica do `payables:batch`: a regex `^:preview$` fixa o literal, senão `/remittances*`
    // capturaria paths irmãos.
    //
    // Leitura pura, e é isso que a separa da geração: não consome NSA, não prende documento e não
    // toca no bucket. Por isso exige `remittance:read`, não `remittance:generate` — conferir o que
    // sai não é disparar pagamento.
    scope.route({
      method: 'POST',
      url: '/financial/remittances:action(^:preview$)',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.remittanceRead)],
      schema: {
        body: remittancePreviewBodySchema,
        response: { 200: remittancePreviewResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        // Mesma reidratação da geração: o Zod garante o SHAPE (uuid bem-formado), o smart
        // constructor garante a REGRA. A dupla validação é intencional (ADR-0027).
        const cedenteAccountId = CedenteAccountId.rehydrate(req.body.cedenteAccountId);
        if (!cedenteAccountId.ok) return sendDomainError(reply, 'financial-ref-invalid');

        const result = await deps.previewRemittance({
          cedenteAccountId: cedenteAccountId.value,
          payableIds: req.body.payableIds,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(remittancePreviewToDto(result.value)), { ok: 200 });
      },
    });

    // GET /financial/remittances — lista paginada de acompanhamento (#728). Leitura pura: não
    // consome NSA nem toca no bucket, por isso exige `remittance:read`. Ordem por generatedAt DESC.
    scope.route({
      method: 'GET',
      url: '/financial/remittances',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.remittanceRead)],
      schema: {
        querystring: remittanceListQuerySchema,
        response: { 200: remittanceListResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const page = req.query.page ?? 1;
        const limit = req.query.limit ?? 25;
        const result = await deps.listRemittances({ limit, offset: (page - 1) * limit });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(
          reply,
          ok({
            remittances: result.value.items.map(remittanceToListItemDto),
            total: result.value.total,
            page,
            limit,
          }),
          { ok: 200 },
        );
      },
    });

    // GET /financial/remittances/:id — detalhe de uma remessa (#728), com os documentIds presos.
    // `null` (não existe) → 404; id malformado → 400 (remittance-id-invalid). Ambos via sendResult
    // com o mapa de erros da rota, sem inflar o error-mapping de escrita.
    scope.route({
      method: 'GET',
      url: '/financial/remittances/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.remittanceRead)],
      schema: {
        params: remittanceIdParamSchema,
        response: { 200: remittanceDetailResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.getRemittance(req.params.id);
        if (!result.ok) return sendDomainError(reply, result.error);
        if (result.value === null) return sendDomainError(reply, 'remittance-not-found');
        return sendResult(reply, ok(remittanceToDetailDto(result.value)), { ok: 200 });
      },
    });

    // GET /financial/remittances/:id/file — baixa o arquivo QUE FOI AO BANCO.
    //
    // ⚠️ A restrição descrita abaixo está SUSPENSA por `FORCE_REMITTANCE_FILE_ROUTE` (ver o docblock
    // da constante). Hoje a rota é registrada em TODO ambiente, produção inclusive. O texto original
    // segue aqui porque é a intenção de origem e volta a valer inteira quando o toggle sair — não é
    // descrição do comportamento atual.
    //
    // [intenção original] **Homologação apenas.** Não existe em produção: a rota nem é registrada,
    // então lá o caminho é 404 por ausência, não 403 por decisão. É o mesmo mecanismo do Swagger em
    // `shared/http/app.ts:148` e a diferença importa — um 403 confirma que o recurso existe, e a
    // superfície que não se registra não tem como vazar por erro de permissão, de ordem de preHandler
    // ou de bypass de RBAC (ADR-0052).
    //
    // [intenção original] Por que homologação: o arquivo carrega o cadastro bancário de todos os
    // favorecidos do lote. Em homologação o dado é sintético e baixá-lo é como se confere layout com
    // o banco; em produção o mesmo GET é uma exportação de dados de pagamento por HTTP, e isso pede
    // decisão de negócio e trilha de auditoria que esta rota não tem.
    //
    // ⚠️ O discriminador nunca cumpriu a promessa, e é por isso que o toggle existe: `isProductionEnv`
    // lê o `NODE_ENV`, e `Dockerfile:96` fixa `NODE_ENV=production` em toda imagem. Homologação, PBE e
    // demo são `production` para o helper — a rota só existia em dev local. Corrigir de verdade é
    // escolher um discriminador que saiba o que o `NODE_ENV` não sabe, e isso é a #822.
    //
    // Serve BYTES do objeto, nunca regeração (ver o docblock do use case) e nunca URL assinada
    // (ADR-0050) — o backend lê do storage privado e repassa, como o proxy do comprovante-fonte.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- o OR é sempre verdadeiro DE PROPÓSITO; ver FORCE_REMITTANCE_FILE_ROUTE
    if (!isProductionEnv(process.env) || FORCE_REMITTANCE_FILE_ROUTE) {
      scope.route({
        method: 'GET',
        url: '/financial/remittances/:id/file',
        preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.remittanceRead)],
        schema: {
          params: remittanceIdParamSchema,
        } satisfies FastifyZodOpenApiSchema,
        handler: async (req, reply) => {
          const result = await deps.downloadRemittanceFile(req.params.id);
          if (!result.ok) return sendDomainError(reply, result.error);

          // `application/octet-stream` mesmo o conteúdo sendo texto posicional: o que se entrega é um
          // arquivo para conferir ou reenviar, não um documento para o browser interpretar. Com
          // `text/plain` o navegador abriria na aba e poderia normalizar quebra de linha ao salvar —
          // e CNAB com terminador trocado é arquivo recusado pelo banco.
          reply.header('content-type', 'application/octet-stream');
          reply.header(
            'content-disposition',
            `attachment; filename="${sanitizeFilename(result.value.fileName)}"`,
          );
          // De qual prefixo veio. `falhas/` significa que o envio não completou, e quem baixa
          // precisa saber disso ANTES de comparar bytes com o banco.
          reply.header('x-van-object-key', result.value.key);
          return reply.send(Buffer.from(result.value.bytes)) as unknown as Promise<void>;
        },
      });
    }

    // GET /financial/van-returns/quarantine — o que do prefixo de retorno NÃO tem direito de entrar
    // (#753). É o que fecha o "consultável" da issue: sem esta rota a quarentena existiria só para
    // quem tem acesso ao banco.
    //
    // Reusa `remittance:read` em vez de estrear uma permissão própria, e a escolha é deliberada:
    // quem acompanha remessa é quem investiga o retorno — é a mesma frente operacional —, e uma
    // permissão nova nasceria sem estar atribuída a papel nenhum, produzindo o 403 mudo do #403 no
    // primeiro operador que abrisse a tela. Separar passa a valer no dia em que a quarentena expuser
    // conteúdo do arquivo; hoje ela devolve chave, motivo e hash, que é menos do que a lista de
    // remessas já mostra.
    scope.route({
      method: 'GET',
      url: '/financial/van-returns/quarantine',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.remittanceRead)],
      schema: {
        querystring: vanReturnQuarantineQuerySchema,
        response: { 200: vanReturnQuarantineResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        // Default = só o que está PRESO. A pergunta operacional é "o que está parado agora"; o
        // histórico sai apenas quando pedido explicitamente.
        const includeReleased = req.query.includeReleased === 'true';
        const result = await deps.listVanReturnQuarantine({ includeReleased });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(
          reply,
          ok({
            quarantined: result.value.items.map((q) => ({
              objectKey: q.key,
              reason: q.reason,
              observedSha256: q.observedSha256,
              // O port omite o campo quando não há declaração; o DTO o expõe como `null`, para o
              // consumidor distinguir "não havia" de "a API não manda este campo".
              expectedSha256: q.expectedSha256 ?? null,
              firstSeenAt: q.firstSeenAt,
              lastSeenAt: q.lastSeenAt,
              releasedAt: q.releasedAt ?? null,
            })),
            total: result.value.total,
          }),
          { ok: 200 },
        );
      },
    });

    // GET /financial/documents/:id — detalhe completo.
    scope.route({
      method: 'GET',
      url: '/financial/documents/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        params: documentIdParamSchema,
        response: { 200: documentResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        return loadAndSerialize(deps, reply, req.params.id, true);
      },
    });

    // GET /financial/documents/:id/timeline — trilha por-campo (Time Travel, US2).
    scope.route({
      method: 'GET',
      url: '/financial/documents/:id/timeline',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        params: documentIdParamSchema,
        response: { 200: documentTimelineResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        // 1. Verificar existência do documento → 404 se não encontrado.
        const idR = DocumentId.rehydrate(req.params.id);
        if (!idR.ok) return sendDomainError(reply, 'document-id-invalid');

        const found = await deps.findDocumentById(idR.value);
        if (!found.ok) return sendDomainError(reply, found.error);

        // 2. Buscar trilha.
        const result = await deps.getDocumentTimeline({ documentId: req.params.id });
        if (!result.ok) return sendDomainError(reply, result.error);

        return sendResult(reply, ok(timelineToDto(result.value)), { ok: 200 });
      },
    });

    // GET /financial/documents/:id/source-file — serve o comprovante-fonte INLINE (#62/Feature 2).
    // Proxy: o backend lê os bytes do storage privado e os repassa (nunca URL/presigned — ADR-0050);
    // a área de OCR da tela de edição renderiza o arquivo. 404 quando o documento não tem anexo.
    scope.route({
      method: 'GET',
      url: '/financial/documents/:id/source-file',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        params: documentIdParamSchema,
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const idR = DocumentId.rehydrate(req.params.id);
        if (!idR.ok) return sendDomainError(reply, 'document-id-invalid');

        const found = await deps.findDocumentById(idR.value);
        if (!found.ok) return sendDomainError(reply, found.error);

        const ref = found.value.document.sourceFileRef;
        if (ref === null) return sendDomainError(reply, 'source-file-not-found');

        const dl = await deps.downloadSourceFile(ref);
        if (!dl.ok) return sendDomainError(reply, 'source-file-not-found');

        const rawName = ref.key.slice(ref.key.lastIndexOf('/') + 1);
        const fileName = rawName.length > 0 ? rawName : 'document';
        reply.header('content-type', dl.value.mimeType);
        reply.header('content-disposition', `inline; filename="${sanitizeFilename(fileName)}"`);
        return reply.send(Buffer.from(dl.value.bytes)) as unknown as Promise<void>;
      },
    });

    // POST /financial/bank-statements — importa extrato OFX/CSV (US1 conciliação).
    scope.route({
      method: 'POST',
      url: '/financial/bank-statements',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationImport)],
      schema: {
        body: importBankStatementBodySchema,
        response: { 201: importBankStatementResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const body = req.body;
        const result = await deps.importBankStatement({
          debitAccountRef: body.debitAccountRef,
          format: body.format,
          content: body.content,
          ...(body.fileName !== undefined ? { fileName: body.fileName } : {}),
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(
          reply,
          ok({
            statementId: String(result.value.statementId),
            imported: result.value.imported,
            duplicatesDiscarded: result.value.discardedDuplicates,
            period: {
              start: result.value.period.start.toISOString(),
              end: result.value.period.end.toISOString(),
            },
          }),
          { ok: 201 },
        );
      },
    });

    // GET /financial/bank-statements/:id/transactions — transações do extrato importado.
    scope.route({
      method: 'GET',
      url: '/financial/bank-statements/:id/transactions',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationRead)],
      schema: {
        params: bankStatementIdParamSchema,
        response: { 200: statementTransactionsResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.listStatementTransactions(req.params.id);
        if (!result.ok) return sendDomainError(reply, result.error);
        if (result.value === null) return sendDomainError(reply, 'bank-statement-not-found');
        return sendResult(reply, ok(statementTransactionsToDto(result.value)), { ok: 200 });
      },
    });

    // DELETE /financial/bank-statements/:id — exclui o extrato importado (hard delete; transações somem
    // por FK cascade). GUARDA (sem cascata): 409 se houver transação conciliada (desfaça antes) ou período
    // fechado (reabra antes); 404 se inexistente. 204 sem corpo.
    scope.route({
      method: 'DELETE',
      url: '/financial/bank-statements/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationImport)],
      schema: {
        params: bankStatementIdParamSchema,
        // 204 sem body → sem response schema (convenção das rotas 204 deste projeto).
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.deleteBankStatement({ statementId: req.params.id });
        if (!result.ok) return sendDomainError(reply, result.error);
        return reply.code(204).send() as unknown as Promise<void>;
      },
    });

    // GET /financial/bank-statements/:id/suggestions — palpite de topo por transação (#174, lote).
    scope.route({
      method: 'GET',
      url: '/financial/bank-statements/:id/suggestions',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationRead)],
      schema: {
        params: bankStatementIdParamSchema,
        response: { 200: statementSuggestionsResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.getStatementSuggestions({ statementId: req.params.id });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(statementSuggestionsToDto(result.value)), { ok: 200 });
      },
    });

    // POST /financial/reconciliations — concilia transação↔título(s) (US2/US4). Nunca automático (R1).
    scope.route({
      method: 'POST',
      url: '/financial/reconciliations',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationWrite)],
      schema: {
        body: confirmReconciliationBodySchema,
        response: { 201: confirmReconciliationResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const body = req.body;
        // exactOptionalPropertyTypes: monta a diferença omitindo chaves opcionais ausentes (não
        // pode passar `categoryRef: undefined`). Mantém valueCents/treatment e só inclui o que veio.
        const difference =
          body.difference !== undefined
            ? {
                valueCents: body.difference.valueCents,
                treatment: body.difference.treatment,
                ...(body.difference.categoryRef !== undefined
                  ? { categoryRef: body.difference.categoryRef }
                  : {}),
                ...(body.difference.costCenterRef !== undefined
                  ? { costCenterRef: body.difference.costCenterRef }
                  : {}),
                ...(body.difference.note !== undefined ? { note: body.difference.note } : {}),
              }
            : undefined;
        const result = await deps.confirmReconciliation({
          transactionId: body.transactionId,
          payableIds: body.payableIds,
          ...(difference !== undefined ? { difference } : {}),
          ...(body.allocations !== undefined ? { allocations: body.allocations } : {}),
          // M2: os 5 refs viajam JUNTOS ou nenhum. O schema já garante que o bloco, quando presente,
          // está completo — nada de espalhar aqui, que é como o #505 nasceu no caminho vizinho.
          ...(body.taxonomy !== undefined ? { taxonomy: body.taxonomy } : {}),
          reconciledBy: req.userId,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(
          reply,
          ok({
            reconciliationId: String(result.value.reconciliationId),
            type: result.value.type,
            itemCount: result.value.itemCount,
          }),
          { ok: 201 },
        );
      },
    });

    // POST /financial/reconciliations/:id/undo — desfaz a conciliação (US3, R7).
    scope.route({
      method: 'POST',
      url: '/financial/reconciliations/:id/undo',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationWrite)],
      schema: {
        params: reconciliationIdParamSchema,
        body: undoReconciliationBodySchema,
        response: { 200: undoReconciliationResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.undoReconciliation({
          reconciliationId: req.params.id,
          undoneBy: req.userId,
          ...(req.body.reason !== undefined ? { reason: req.body.reason } : {}),
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(
          reply,
          ok({
            reconciliationId: String(result.value.reconciliationId),
            status: result.value.status,
          }),
          { ok: 200 },
        );
      },
    });

    // GET /financial/payables?status=Paid — títulos disponíveis para conciliar (US2).
    scope.route({
      method: 'GET',
      url: '/financial/payables',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationRead)],
      schema: {
        querystring: paidPayablesQuerySchema,
        response: { 200: paidPayablesResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (_req, reply) => {
        const result = await deps.searchPaidPayables({});
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(paidPayablesToDto(result.value)), { ok: 200 });
      },
    });

    // GET /financial/statement-transactions/:id/suggestions — sugestões de match (US2, read; R1).
    scope.route({
      method: 'GET',
      url: '/financial/statement-transactions/:id/suggestions',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationRead)],
      schema: {
        params: statementTransactionIdParamSchema,
        response: { 200: suggestionsResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.suggestMatches(req.params.id);
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(suggestionsToDto(result.value)), { ok: 200 });
      },
    });

    // GET /financial/statement-transactions/:id/counterpart-suggestions — casa a transação real de B
    // com a contrapartida esperada da transferência (#269/US2, read; R1).
    scope.route({
      method: 'GET',
      url: '/financial/statement-transactions/:id/counterpart-suggestions',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationRead)],
      schema: {
        params: statementTransactionIdParamSchema,
        response: { 200: counterpartSuggestionsResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.suggestCounterpartMatches(req.params.id);
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(counterpartSuggestionsToDto(result.value)), { ok: 200 });
      },
    });

    // POST /financial/reconciliations/counterpart — confirma o casamento transação×contrapartida:
    // concilia a perna de B (ManualEntry Transfer) e consome a contrapartida (#269/US2).
    scope.route({
      method: 'POST',
      url: '/financial/reconciliations/counterpart',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationWrite)],
      schema: {
        body: confirmCounterpartBodySchema,
        response: { 201: confirmCounterpartResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.confirmCounterpartMatch({
          transactionId: req.body.transactionId,
          counterpartId: req.body.counterpartId,
          reconciledBy: req.userId,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(
          reply,
          ok({
            reconciliationId: String(result.value.reconciliationId),
            counterpartId: result.value.counterpartId,
          }),
          { ok: 201 },
        );
      },
    });

    // GET /financial/statement-transactions/:id/reconciliation — conciliação ativa da transação (#175).
    // Destrava o "Desfazer" pós-reload (id p/ POST /reconciliations/:id/undo) + modal de detalhes.
    scope.route({
      method: 'GET',
      url: '/financial/statement-transactions/:id/reconciliation',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationRead)],
      schema: {
        params: statementTransactionIdParamSchema,
        response: { 200: transactionReconciliationResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.getTransactionReconciliation({ transactionId: req.params.id });
        if (!result.ok) return sendDomainError(reply, result.error);
        // #207: compõe o nome do executor server-side (ADR-0032). Graceful → null.
        const reconciledByName = await deps.resolveUserName(result.value.audit.reconciledBy);
        // Categoria (ref → nome) — modal "Conciliação realizada". Lançamento manual tem precedência
        // (fatia 1); senão, vem do documento do 1º título conciliado (fatia 2).
        //
        // #268: além do NOME (rótulo), a resposta passa a devolver os 5 refs vigentes — é deles que a
        // tela precisa para reabrir o "Editar" já posicionado na classificação atual. O nome sozinho
        // não serve: não dá para pré-selecionar um `<select>` com um rótulo.
        const manualEntry = result.value.manualEntry;
        let taxonomy =
          manualEntry === null
            ? null
            : {
                programRef: manualEntry.programRef,
                budgetPlanRef: manualEntry.budgetPlanRef,
                costCenterRef: manualEntry.costCenterRef,
                categoryRef: manualEntry.categoryRef,
                subcategoryRef: manualEntry.subcategoryRef,
              };
        if (taxonomy === null) {
          const firstItem = result.value.items[0];
          if (firstItem !== undefined) {
            taxonomy = await deps.resolveTitleTaxonomy(String(firstItem.payableId));
          }
        }
        const category = await deps.resolveCategoryName(taxonomy?.categoryRef ?? null);
        return sendResult(
          reply,
          ok(transactionReconciliationToDto(result.value, reconciledByName, category, taxonomy)),
          { ok: 200 },
        );
      },
    });

    // POST /financial/statement-transactions/:id/reject-suggestion — rejeita sugestão (US2).
    scope.route({
      method: 'POST',
      url: '/financial/statement-transactions/:id/reject-suggestion',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationWrite)],
      schema: {
        params: statementTransactionIdParamSchema,
        body: rejectSuggestionBodySchema,
        response: { 200: rejectSuggestionResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.rejectSuggestion({
          transactionId: req.params.id,
          payableId: req.body.payableId,
          rejectedBy: req.userId,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(result.value), { ok: 200 });
      },
    });

    // POST /financial/statement-transactions/:id/manual-entry — lançamento manual (US5; transação sem título).
    scope.route({
      method: 'POST',
      url: '/financial/statement-transactions/:id/manual-entry',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationWrite)],
      schema: {
        params: statementTransactionIdParamSchema,
        body: manualEntryBodySchema,
        response: { 201: manualEntryResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const body = req.body;
        const result = await deps.recordManualEntry({
          transactionId: req.params.id,
          type: body.type,
          ...(body.supplierRef !== undefined ? { supplierRef: body.supplierRef } : {}),
          ...(body.budgetPlanRef !== undefined ? { budgetPlanRef: body.budgetPlanRef } : {}),
          ...(body.subcategoryRef !== undefined ? { subcategoryRef: body.subcategoryRef } : {}),
          ...(body.categoryRef !== undefined ? { categoryRef: body.categoryRef } : {}),
          ...(body.costCenterRef !== undefined ? { costCenterRef: body.costCenterRef } : {}),
          ...(body.programRef !== undefined ? { programRef: body.programRef } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.destinationAccountRef !== undefined
            ? { destinationAccountRef: body.destinationAccountRef }
            : {}),
          ...(body.productLabel !== undefined ? { productLabel: body.productLabel } : {}),
          ...(body.documentNumber !== undefined ? { documentNumber: body.documentNumber } : {}),
          ...(body.documentType !== undefined ? { documentType: body.documentType } : {}),
          ...(body.issueDate !== undefined ? { issueDate: new Date(body.issueDate) } : {}),
          ...(body.documentValueCents !== undefined
            ? { documentValueCents: Number(body.documentValueCents) }
            : {}),
          reconciledBy: req.userId,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(
          reply,
          ok({
            reconciliationId: String(result.value.reconciliationId),
            type: 'ManualEntry' as const,
            manualEntryId: String(result.value.manualEntryId),
            // #502/S2: ecoa o carimbo de taxonomia recebido (opaco; null quando ausente — back-compat).
            budgetPlanRef: body.budgetPlanRef ?? null,
            subcategoryRef: body.subcategoryRef ?? null,
            // #370: eco dos campos de documento (documentValueCents já com o default do domínio aplicado).
            documentNumber: result.value.documentNumber,
            documentType: result.value.documentType,
            issueDate:
              result.value.issueDate === null
                ? null
                : result.value.issueDate.toISOString().slice(0, 10),
            documentValueCents: String(result.value.documentValueCents),
          }),
          { ok: 201 },
        );
      },
    });

    // POST /financial/reconciliations/batch — conciliação em lote (US5; N transações × 1 template).
    scope.route({
      method: 'POST',
      url: '/financial/reconciliations/batch',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationWrite)],
      schema: {
        body: batchBodySchema,
        response: { 201: batchResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const body = req.body;
        const t = body.template;
        const result = await deps.confirmBatch({
          transactionIds: body.transactionIds,
          // Bridge undefined→omitido (exactOptionalPropertyTypes vs Zod .optional()).
          // #505: os CINCO níveis atravessam. `budgetPlanRef` e `subcategoryRef` sempre existiram no
          // `manualEntryBodySchema` (o mesmo schema desta rota) e no `recordManualEntry` do outro
          // lado — o descarte acontecia AQUI, neste mapeamento, e por isso não havia erro nenhum
          // para investigar: o lote gravava três de cinco e reportava sucesso.
          template: {
            type: t.type,
            ...(t.supplierRef !== undefined ? { supplierRef: t.supplierRef } : {}),
            ...(t.budgetPlanRef !== undefined ? { budgetPlanRef: t.budgetPlanRef } : {}),
            ...(t.categoryRef !== undefined ? { categoryRef: t.categoryRef } : {}),
            ...(t.subcategoryRef !== undefined ? { subcategoryRef: t.subcategoryRef } : {}),
            ...(t.costCenterRef !== undefined ? { costCenterRef: t.costCenterRef } : {}),
            ...(t.programRef !== undefined ? { programRef: t.programRef } : {}),
            ...(t.description !== undefined ? { description: t.description } : {}),
          },
          reconciledBy: req.userId,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(
          reply,
          ok({
            created: result.value.created,
            reconciliationIds: result.value.reconciliationIds.map((id) => String(id)),
            // Code público estável por transação falha (não vaza o slug interno — OWASP API8).
            failed: result.value.failed.map((f) => ({
              transactionId: f.transactionId,
              error: toPublicCode(f.error),
            })),
          }),
          { ok: 201 },
        );
      },
    });

    // GET /financial/reconciliation-periods?debitAccountRef=... — lista períodos da conta (#173).
    scope.route({
      method: 'GET',
      url: '/financial/reconciliation-periods',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationRead)],
      schema: {
        querystring: reconciliationPeriodsQuerySchema,
        response: { 200: reconciliationPeriodsResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.listReconciliationPeriods({
          debitAccountRef: req.query.debitAccountRef,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        // #207: resolve o nome de cada closer distinto server-side (ADR-0032). Graceful → null.
        const closerIds = [
          ...new Set(result.value.flatMap((p) => (p.closedBy !== null ? [p.closedBy] : []))),
        ];
        const names = new Map<string, string | null>(
          await Promise.all(
            closerIds.map(
              async (id): Promise<readonly [string, string | null]> => [
                id,
                await deps.resolveUserName(id),
              ],
            ),
          ),
        );
        return sendResult(reply, ok(reconciliationPeriodsToDto(result.value, names)), { ok: 200 });
      },
    });

    // POST /financial/reconciliation-periods/close — fecha o período (US6, FR-013).
    scope.route({
      method: 'POST',
      url: '/financial/reconciliation-periods/close',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationClose)],
      schema: {
        body: closePeriodBodySchema,
        response: { 200: closePeriodResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const body = req.body;
        const result = await deps.closeReconciliationPeriod({
          debitAccountRef: body.debitAccountRef,
          periodStart: new Date(body.periodStart),
          periodEnd: new Date(body.periodEnd),
          closedBy: req.userId,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(
          reply,
          ok({ periodId: String(result.value.periodId), status: result.value.status }),
          { ok: 200 },
        );
      },
    });

    // POST /financial/reconciliation-periods/:id/reopen — reabre o período (#203, Closed → Open).
    scope.route({
      method: 'POST',
      url: '/financial/reconciliation-periods/:id/reopen',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationClose)],
      schema: {
        params: reconciliationPeriodIdParamSchema,
        response: { 200: reopenPeriodResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.reopenReconciliationPeriod({
          periodId: req.params.id,
          reopenedBy: req.userId,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(
          reply,
          ok({ periodId: String(result.value.periodId), status: result.value.status }),
          { ok: 200 },
        );
      },
    });

    // GET /financial/reconciliation-periods/:id/export?format=ofx|csv|csv-nibo — exporta a conciliação (US6 + #146).
    scope.route({
      method: 'GET',
      url: '/financial/reconciliation-periods/:id/export',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationRead)],
      schema: {
        params: reconciliationPeriodIdParamSchema,
        querystring: exportReconciliationQuerySchema,
        // Resposta é arquivo texto (OFX/CSV) — sem response schema JSON (convenção das rotas não-JSON).
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const { format } = req.query;
        if (format === 'csv-nibo') {
          const result = await deps.exportReconciliationNibo({
            by: 'period',
            periodId: req.params.id,
          });
          if (!result.ok) return sendDomainError(reply, result.error);
          return reply
            .code(200)
            .header('content-type', 'text/csv; charset=utf-8')
            .send(result.value.content) as unknown as Promise<void>;
        }
        // format narrowed to 'ofx' | 'csv' após o branch csv-nibo acima.
        const result = await deps.exportReconciliation({
          by: 'period',
          periodId: req.params.id,
          format,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        const contentType = result.value.format === 'csv' ? 'text/csv' : 'application/x-ofx';
        return reply
          .code(200)
          .header('content-type', `${contentType}; charset=utf-8`)
          .send(result.value.content) as unknown as Promise<void>;
      },
    });

    // GET /financial/reconciliation/export?debitAccountRef=…&periodStart=…&periodEnd=…&format=… (#649)
    // Export por CONTA + INTERVALO, sem periodId — exporta a qualquer momento, sem período fechado
    // (o export nunca dependeu de `status`; o período era só carona da tripla). Mantém a rota `:id`.
    scope.route({
      method: 'GET',
      url: '/financial/reconciliation/export',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationRead)],
      schema: {
        querystring: exportReconciliationByRangeQuerySchema,
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const { debitAccountRef, periodStart, periodEnd, format } = req.query;
        // `new Date('YYYY-MM-DD')` = UTC 00:00 — IDÊNTICO ao close (schemas.ts) → export idêntico.
        const range = {
          by: 'range' as const,
          debitAccountRef,
          periodStart: new Date(periodStart),
          periodEnd: new Date(periodEnd),
        };
        if (format === 'csv-nibo') {
          const result = await deps.exportReconciliationNibo(range);
          if (!result.ok) return sendDomainError(reply, result.error);
          return reply
            .code(200)
            .header('content-type', 'text/csv; charset=utf-8')
            .send(result.value.content) as unknown as Promise<void>;
        }
        const result = await deps.exportReconciliation({ ...range, format });
        if (!result.ok) return sendDomainError(reply, result.error);
        const contentType = result.value.format === 'csv' ? 'text/csv' : 'application/x-ofx';
        return reply
          .code(200)
          .header('content-type', `${contentType}; charset=utf-8`)
          .send(result.value.content) as unknown as Promise<void>;
      },
    });

    // ─── Conta-cedente (019 — CRUD + encerrar) ─────────────────────────────────
    // POST /financial/cedente-accounts — cria conta (bank-account:write).
    scope.route({
      method: 'POST',
      url: '/financial/cedente-accounts',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.bankAccountWrite)],
      schema: {
        body: createCedenteAccountBodySchema,
        response: { 201: cedenteAccountResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const b = req.body;
        const result = await deps.createCedenteAccount({
          bankCode: b.bankCode,
          type: b.type,
          agency: b.agency,
          accountNumber: b.accountNumber,
          accountDigit: b.accountDigit,
          document: b.document,
          ...(b.agencyDigit !== undefined ? { agencyDigit: b.agencyDigit } : {}),
          ...(b.typeLabel !== undefined ? { typeLabel: b.typeLabel } : {}),
          ...(b.bankName !== undefined ? { bankName: b.bankName } : {}),
          ...(b.convenio !== undefined ? { convenio: b.convenio } : {}),
          ...(b.nickname !== undefined ? { nickname: b.nickname } : {}),
          ...(b.openingBalanceCents !== undefined
            ? { openingBalanceCents: Number(b.openingBalanceCents) }
            : {}),
          ...(b.openingBalanceDate !== undefined
            ? { openingBalanceDate: b.openingBalanceDate }
            : {}),
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        reply.header('location', `/api/v2/financial/cedente-accounts/${String(result.value.id)}`);
        return sendResult(reply, ok(cedenteAccountToDto(result.value)), { ok: 201 });
      },
    });

    // GET /financial/categories — dados de referência de categorização (020 · US1, reference:read).
    scope.route({
      method: 'GET',
      url: '/financial/categories',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.referenceRead)],
      schema: {
        response: { 200: categoryListResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (_req, reply) => {
        const result = await deps.listCategories();
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(categoriesToDto(result.value)), { ok: 200 });
      },
    });

    // GET /financial/cost-centers — dados de referência de rateio (020 · US2, reference:read).
    scope.route({
      method: 'GET',
      url: '/financial/cost-centers',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.referenceRead)],
      schema: {
        response: { 200: costCenterListResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (_req, reply) => {
        const result = await deps.listCostCenters();
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(costCentersToDto(result.value)), { ok: 200 });
      },
    });

    // GET /financial/programs — passthrough da fonte canônica de programa (020 · US3, reference:read).
    scope.route({
      method: 'GET',
      url: '/financial/programs',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.referenceRead)],
      schema: {
        response: { 200: programListResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (_req, reply) => {
        const result = await deps.listPrograms();
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(programsToDto(result.value)), { ok: 200 });
      },
    });

    scope.route({
      method: 'GET',
      url: '/financial/documents/duplicate-check',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        querystring: duplicateCheckQuerySchema,
        response: { 200: duplicateCheckResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const q = req.query;
        const identity = duplicateQueryOf(q, q.documentId);
        if (identity === null) return sendDomainError(reply, 'document-incomplete');
        const result = await deps.findDuplicateDocument(identity);
        if (!result.ok) return sendDomainError(reply, result.error);
        const finding = result.value;
        const dto: DuplicateCheckResponseDto =
          finding === null
            ? { duplicate: false, reason: null, existingDocumentId: null, message: null }
            : {
                duplicate: true,
                reason: finding.error === 'document-duplicate-access-key' ? 'access-key' : 'number',
                existingDocumentId: String(finding.existingId),
                message: toPublicMessage(finding.error),
              };
        return sendResult(reply, ok(dto), { ok: 200 });
      },
    });

    // GET /financial/document-types/metadata — catálogo estático por tipo de documento (#292,
    // reference:read). Domínio PURO (sem I/O): não usa `deps`/port, só `allMetadata()`.
    scope.route({
      method: 'GET',
      url: '/financial/document-types/metadata',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.referenceRead)],
      schema: {
        response: { 200: documentTypeMetadataListResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (_req, reply) => {
        return sendResult(reply, ok(documentTypeMetadataToDto(allMetadata())), { ok: 200 });
      },
    });

    // GET /financial/dashboard/recent-payments — widget "Últimos pagamentos" (#239, reference:read).
    // Top-5 títulos Pagos, ordenados por data de pagamento (paidAt) desc. Read-model `fin_payable_view`
    // (#235/ADR-0022) alimentado assincronamente pelo worker payable-view-projection.
    scope.route({
      method: 'GET',
      url: '/financial/dashboard/recent-payments',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.referenceRead)],
      schema: {
        response: { 200: recentPaymentsResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (_req, reply) => {
        const result = await deps.listRecentPaid(5);
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(recentPaymentsToDto(result.value)), { ok: 200 });
      },
    });

    // GET /financial/dashboard/no-contract-suppliers — widget "Fornecedores sem Contrato" (#242,
    // reference:read). Top-5 fornecedores sem contrato por total desc (corte no SQL — reader.listTop;
    // desempate estável por supplier_ref asc). Reusa o read path do REP-2/#240 (mesma agregação de
    // fin_payable_view ⟕ fin_supplier_view). Molde: GET /financial/dashboard/recent-payments (#239).
    scope.route({
      method: 'GET',
      url: '/financial/dashboard/no-contract-suppliers',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.referenceRead)],
      schema: {
        response: { 200: noContractSuppliersResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (_req, reply) => {
        const result = await deps.listTopSuppliersWithoutContract(5);
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(noContractSuppliersToDto(result.value)), { ok: 200 });
      },
    });

    // GET /financial/dashboard/cost-centers — KPI "Despesas por Centro de Custo" (#241, reference:read).
    // Base = títulos Pagos no mês de referência (M-1, paid_at); variação M-1 vs M-2 (motor #237). O
    // reader agrega fin_payable_view por CC em 2 baldes de mês (as janelas vêm do clock da composição);
    // o assembler puro monta totalExpenses/variation/topCostCenter/distribution. Molde: no-contract-suppliers.
    scope.route({
      method: 'GET',
      url: '/financial/dashboard/cost-centers',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.referenceRead)],
      schema: {
        response: { 200: dashboardCostCentersResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (_req, reply) => {
        const result = await deps.listDashboardCostCenters();
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(dashboardCostCentersToDto(result.value)), { ok: 200 });
      },
    });

    // GET /financial/cedente-accounts — lista (bank-account:read).
    scope.route({
      method: 'GET',
      url: '/financial/cedente-accounts',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.bankAccountRead)],
      schema: {
        querystring: cedenteAccountListQuerySchema,
        response: { 200: cedenteAccountListResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        // #89c F1: saldo atual (abertura + Σ extratos) por conta junto da listagem.
        // #293: `?status=active` filtra contas encerradas para o seletor "Pagar da Conta".
        const result = await deps.listCedenteAccountsWithBalance({
          onlyActive: req.query.status === 'active',
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(
          reply,
          ok(
            result.value.map((a) => ({
              ...cedenteAccountToDto(a.account),
              currentBalanceCents: String(a.currentBalanceCents),
            })),
          ),
          { ok: 200 },
        );
      },
    });

    // GET /financial/cedente-accounts/:id — consulta por id (bank-account:read).
    scope.route({
      method: 'GET',
      url: '/financial/cedente-accounts/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.bankAccountRead)],
      schema: {
        params: cedenteAccountIdParamSchema,
        response: { 200: cedenteAccountResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const idR = CedenteAccountId.rehydrate(req.params.id);
        if (!idR.ok) return sendDomainError(reply, idR.error);
        const result = await deps.findCedenteAccountById(idR.value);
        if (!result.ok) return sendDomainError(reply, result.error);
        if (result.value === null) return sendDomainError(reply, 'cedente-account-not-found');
        return sendResult(reply, ok(cedenteAccountToDto(result.value)), { ok: 200 });
      },
    });

    // GET /financial/cedente-accounts/:id/statement — read-model do extrato por período (#139).
    // `to` é estendido ao fim do dia (UTC) para incluir todo o dia final do intervalo.
    scope.route({
      method: 'GET',
      url: '/financial/cedente-accounts/:id/statement',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationRead)],
      schema: {
        params: cedenteAccountIdParamSchema,
        querystring: accountStatementQuerySchema,
        response: { 200: accountStatementResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.getAccountStatement({
          accountId: req.params.id,
          from: new Date(`${req.query.from}T00:00:00.000Z`),
          to: new Date(`${req.query.to}T23:59:59.999Z`),
          ...(req.query.filter !== undefined ? { filter: req.query.filter } : {}),
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(accountStatementToDto(result.value)), { ok: 200 });
      },
    });

    // PATCH /financial/cedente-accounts/:id — edita (bank-account:write; FR-008 trava dados bancários).
    scope.route({
      method: 'PATCH',
      url: '/financial/cedente-accounts/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.bankAccountWrite)],
      schema: {
        params: cedenteAccountIdParamSchema,
        body: editCedenteAccountBodySchema,
        response: { 200: cedenteAccountResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const b = req.body;
        const result = await deps.editCedenteAccount({
          id: req.params.id,
          ...(b.convenio !== undefined ? { convenio: b.convenio } : {}),
          ...(b.bankCode !== undefined ? { bankCode: b.bankCode } : {}),
          ...(b.agency !== undefined ? { agency: b.agency } : {}),
          ...(b.agencyDigit !== undefined ? { agencyDigit: b.agencyDigit } : {}),
          ...(b.accountNumber !== undefined ? { accountNumber: b.accountNumber } : {}),
          ...(b.accountDigit !== undefined ? { accountDigit: b.accountDigit } : {}),
          ...(b.type !== undefined ? { type: b.type } : {}),
          ...(b.typeLabel !== undefined ? { typeLabel: b.typeLabel } : {}),
          ...(b.nickname !== undefined ? { nickname: b.nickname } : {}),
          ...(b.bankName !== undefined ? { bankName: b.bankName } : {}),
          // Money em string de centavos na borda (convenção do módulo) → número no domínio.
          ...(b.openingBalanceCents !== undefined
            ? { openingBalanceCents: Number(b.openingBalanceCents) }
            : {}),
          ...(b.openingBalanceDate !== undefined
            ? { openingBalanceDate: b.openingBalanceDate }
            : {}),
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(cedenteAccountToDto(result.value)), { ok: 200 });
      },
    });

    // POST /financial/cedente-accounts/:id/close — encerra (bank-account:write).
    scope.route({
      method: 'POST',
      url: '/financial/cedente-accounts/:id/close',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.bankAccountWrite)],
      schema: {
        params: cedenteAccountIdParamSchema,
        response: { 200: cedenteAccountResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.closeCedenteAccount({ id: req.params.id });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(cedenteAccountToDto(result.value)), { ok: 200 });
      },
    });

    // POST /financial/cedente-accounts/:id/reopen — desfaz o encerramento (#995 B1).
    //
    // ⚠️ POST e não PATCH: é uma TRANSIÇÃO de estado nomeada, irmã do `close`, e não a edição de um
    // campo. O `PATCH` do recurso segue sem aceitar `status` — o que impede que reabrir vire efeito
    // colateral de quem só queria trocar o apelido.
    scope.route({
      method: 'POST',
      url: '/financial/cedente-accounts/:id/reopen',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.bankAccountWrite)],
      schema: {
        params: cedenteAccountIdParamSchema,
        response: { 200: cedenteAccountResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.reopenCedenteAccount({ id: req.params.id });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(cedenteAccountToDto(result.value)), { ok: 200 });
      },
    });

    // DELETE /financial/cedente-accounts/:id — exclui (#995 B3). SOFT delete: a linha permanece.
    //
    // ⚠️ Responde 200 com o recurso, e não 204: a conta continua EXISTINDO (é soft delete), e o
    // corpo é o que permite ao front confirmar o novo `status` sem uma segunda chamada. Um 204 diria
    // "não há mais nada aqui", que é falso — o histórico segue alcançável por este mesmo id.
    scope.route({
      method: 'DELETE',
      url: '/financial/cedente-accounts/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.bankAccountWrite)],
      schema: {
        params: cedenteAccountIdParamSchema,
        response: { 200: cedenteAccountResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.deleteCedenteAccount({ id: req.params.id });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendResult(reply, ok(cedenteAccountToDto(result.value)), { ok: 200 });
      },
    });
  };

export const financialHttpPlugin =
  (deps: FinancialHttpDeps, hooks: FinancialHttpHooks): FastifyPluginAsync =>
  async (app) => {
    await app
      .withTypeProvider<FastifyZodOpenApiTypeProvider>()
      .register(financialRoutes(deps, hooks));
  };
