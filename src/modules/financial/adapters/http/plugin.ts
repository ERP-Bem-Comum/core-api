import type { FastifyPluginAsync, FastifyReply, preHandlerAsyncHookHandler } from 'fastify';
import type {
  FastifyPluginAsyncZodOpenApi,
  FastifyZodOpenApiSchema,
  FastifyZodOpenApiTypeProvider,
} from 'fastify-zod-openapi';

import process from 'node:process';

import { ok } from '#src/shared/primitives/result.ts';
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

const sendDomainError = (reply: FastifyReply, error: string): Promise<void> => {
  const requestId = currentCorrelationId() ?? reply.request.id;
  const status = writeErrorStatus(error);

  if (status >= 500) {
    reply.request.log.error({ errorCode: error, status, requestId }, 'financial-domain-error-5xx');
    return reply
      .code(status)
      .send(
        toErrorEnvelope('internal', 'An internal error occurred', requestId),
      ) as unknown as Promise<void>;
  }

  reply.request.log.debug({ errorCode: error, status, requestId }, 'financial-domain-error-4xx');
  return reply
    .code(status)
    .send(
      toErrorEnvelope(toPublicCode(error), toPublicMessage(error), requestId),
    ) as unknown as Promise<void>;
};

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

const payableListItemToDto = (it: PayableListItem): PayableSummaryDto => ({
  payableId: it.payableId,
  documentId: it.documentId,
  documentNumber: it.documentNumber,
  series: it.series,
  documentType: it.documentType,
  kind: it.kind,
  retentionType: it.retentionType,
  valueCents: String(it.valueCents),
  dueDate: it.dueDate.toISOString().slice(0, 10),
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

const MAX_INGEST_BYTES = 20 * 1024 * 1024;
const MAX_CREATE_WITH_FILE_BYTES = Math.ceil(MAX_INGEST_BYTES * 1.4);
const PDF_MAGIC = Buffer.from('%PDF');
const XML_MIMES: ReadonlySet<string> = new Set(['text/xml', 'application/xml']);
const magicBytesMatch = (mimeType: string, bytes: Buffer): boolean => {
  if (mimeType === 'application/pdf') return bytes.subarray(0, 4).equals(PDF_MAGIC);
  if (XML_MIMES.has(mimeType)) {
    let i = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
    while (i < bytes.length) {
      const b = bytes[i];
      if (b !== 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) break;
      i += 1;
    }
    return bytes[i] === 0x3c;
  }
  return true;
};
// eslint-disable-next-line no-control-regex
const FILENAME_UNSAFE = /["\\\r\n\x00-\x1F\x7F]/g;
const sanitizeFilename = (name: string): string => {
  const cleaned = name.replace(FILENAME_UNSAFE, '_').trim();
  return cleaned.length > 0 ? cleaned : 'document';
};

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
    await scope.register(async (ingestScope: typeof scope) => {
      ingestScope.addContentTypeParser(
        'application/octet-stream',
        { parseAs: 'buffer', bodyLimit: MAX_INGEST_BYTES },
        (_req, body, done) => {
          done(null, body);
        },
      );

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
            bytes,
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
          actor: req.userId,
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
          ...(body.paymentDetail !== undefined ? { paymentDetail: body.paymentDetail } : {}),
          ...(body.paymentMethod !== undefined ? { paymentMethod: body.paymentMethod } : {}),
          ...(body.taxonomy !== undefined ? { taxonomy: body.taxonomy } : {}),
        });
        if (!result.ok) {
          const identity = DUPLICATE_REASONS.has(result.error.error)
            ? await storedDuplicateQuery(deps, req.params.id)
            : null;
          return sendWriteError(deps, reply, result.error.error, identity);
        }
        return loadAndSerialize(deps, reply, req.params.id);
      },
    });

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
          expectedVersion: req.body.version,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return loadAndSerialize(deps, reply, req.params.id);
      },
    });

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
          expectedVersion: req.body.version,
          ...(req.body.paidAt !== undefined ? { paidAt: req.body.paidAt } : {}),
          ...(req.body.reason !== undefined ? { reason: req.body.reason } : {}),
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return loadAndSerialize(deps, reply, req.params.id);
      },
    });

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
          expectedVersion: req.body.version,
          dueDate: new Date(req.body.dueDate),
          expectedDueDate: new Date(req.body.expectedDueDate),
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return loadAndSerialize(deps, reply, req.params.id);
      },
    });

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
          expectedVersion: req.body.version,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return loadAndSerialize(deps, reply, req.params.id);
      },
    });

    scope.route({
      method: 'POST',
      url: '/financial/documents/:id/submit',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.write)],
      schema: {
        params: documentIdParamSchema,
        response: { 200: documentResponseSchema, 409: writeConflictResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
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

    scope.route({
      method: 'DELETE',
      url: '/financial/documents/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.cancel)],
      schema: {
        params: documentIdParamSchema,
        body: cancelDocumentBodySchema,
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
          ...(q.q !== undefined ? { q: q.q } : {}),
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
        const payableFilter: PayableListFilter = {
          ...(q.documentType !== undefined ? { documentType: q.documentType } : {}),
          ...(q.supplierRef !== undefined ? { supplierRef: q.supplierRef } : {}),
          ...dateWindowFromQuery(q, DATE_WINDOW_QUERY_FIELDS),
        };
        const counts = await deps.countPayableTitles(payableFilter);
        if (!counts.ok) return sendDomainError(reply, counts.error);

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

    scope.route({
      method: 'POST',
      url: '/financial/remittances:action(^:preview$)',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.remittanceRead)],
      schema: {
        body: remittancePreviewBodySchema,
        response: { 200: remittancePreviewResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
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

          reply.header('content-type', 'application/octet-stream');
          reply.header(
            'content-disposition',
            `attachment; filename="${sanitizeFilename(result.value.fileName)}"`,
          );
          reply.header('x-van-object-key', result.value.key);
          return reply.send(Buffer.from(result.value.bytes)) as unknown as Promise<void>;
        },
      });
    }

    scope.route({
      method: 'GET',
      url: '/financial/van-returns/quarantine',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.remittanceRead)],
      schema: {
        querystring: vanReturnQuarantineQuerySchema,
        response: { 200: vanReturnQuarantineResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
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

    scope.route({
      method: 'GET',
      url: '/financial/documents/:id/timeline',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.read)],
      schema: {
        params: documentIdParamSchema,
        response: { 200: documentTimelineResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const idR = DocumentId.rehydrate(req.params.id);
        if (!idR.ok) return sendDomainError(reply, 'document-id-invalid');

        const found = await deps.findDocumentById(idR.value);
        if (!found.ok) return sendDomainError(reply, found.error);

        const result = await deps.getDocumentTimeline({ documentId: req.params.id });
        if (!result.ok) return sendDomainError(reply, result.error);

        return sendResult(reply, ok(timelineToDto(result.value)), { ok: 200 });
      },
    });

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

    scope.route({
      method: 'DELETE',
      url: '/financial/bank-statements/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationImport)],
      schema: {
        params: bankStatementIdParamSchema,
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.deleteBankStatement({ statementId: req.params.id });
        if (!result.ok) return sendDomainError(reply, result.error);
        return reply.code(204).send() as unknown as Promise<void>;
      },
    });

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
        const reconciledByName = await deps.resolveUserName(result.value.audit.reconciledBy);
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
            budgetPlanRef: body.budgetPlanRef ?? null,
            subcategoryRef: body.subcategoryRef ?? null,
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
            failed: result.value.failed.map((f) => ({
              transactionId: f.transactionId,
              error: toPublicCode(f.error),
            })),
          }),
          { ok: 201 },
        );
      },
    });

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

    scope.route({
      method: 'GET',
      url: '/financial/reconciliation-periods/:id/export',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationRead)],
      schema: {
        params: reconciliationPeriodIdParamSchema,
        querystring: exportReconciliationQuerySchema,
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

    scope.route({
      method: 'GET',
      url: '/financial/reconciliation/export',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.reconciliationRead)],
      schema: {
        querystring: exportReconciliationByRangeQuerySchema,
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const { debitAccountRef, periodStart, periodEnd, format } = req.query;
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

    scope.route({
      method: 'GET',
      url: '/financial/cedente-accounts',
      preHandler: [hooks.requireAuth, hooks.authorize(FINANCIAL_PERMISSION.bankAccountRead)],
      schema: {
        querystring: cedenteAccountListQuerySchema,
        response: { 200: cedenteAccountListResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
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
