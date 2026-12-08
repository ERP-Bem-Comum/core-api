import type { FastifyPluginAsync, FastifyReply, preHandlerAsyncHookHandler } from 'fastify';
import type {
  FastifyPluginAsyncZodOpenApi,
  FastifyZodOpenApiSchema,
  FastifyZodOpenApiTypeProvider,
} from 'fastify-zod-openapi';

import { ok, err, type Result } from '#src/shared/primitives/result.ts';
import { sendResult, type SendResultOptions } from '#src/shared/http/reply.ts';
import { toErrorEnvelope } from '#src/shared/http/errors.ts';
import { publicMessageResolver } from '#src/shared/http/public-message.ts';
import { currentCorrelationId } from '#src/shared/observability/correlation.ts';
import { replaceAsciiControl } from '#src/shared/utils/string.ts';

import type { ContractsHttpDeps } from './composition.ts';
import {
  CONTRACTS_PUBLIC_MESSAGES,
  type ContractsErrorCode,
  type ContractsHttpError,
} from './error-messages.ts';
import type { ContractorId } from '../../domain/shared/contractor.ts';
import { contractToListItem, contractToDetailDto } from './contract-dto.ts';
import { programBlockFromSnapshots } from './program-composition.ts';
import type { ContractMetadataPatch } from '../../application/use-cases/update-contract-metadata.ts';
import { timelineEntryToDto } from './timeline-dto.ts';
import { amendmentToDto } from './amendment-dto.ts';
import { documentToDto } from './document-dto.ts';
import { contractsToCsv } from './contracts-csv.ts';
import { CONTRACT_PERMISSION } from '../../public-api/permissions.ts';
import {
  contractListPagedSchema,
  contractListQuerySchema,
  contractDetailSchema,
  contractFullDetailSchema,
  patchContractMetadataBodySchema,
  contractIdParamSchema,
  timelineSchema,
  createContractBodySchema,
  activateContractBodySchema,
  endContractBodySchema,
  createAmendmentBodySchema,
  homologateBodySchema,
  amendmentParamSchema,
  amendmentSchema,
  uploadDocumentQuerySchema,
  amendmentDocumentUploadQuerySchema,
  supersedeDocumentBodySchema,
  deleteDocumentBodySchema,
  documentParamSchema,
  documentSchema,
  octetStreamUploadBody,
  csvResponse,
} from './schemas.ts';

export type ContractsHttpHooks = Readonly<{
  requireAuth: preHandlerAsyncHookHandler;
  /** Fábrica de preHandler RBAC por nome de permissão (auth/public-api). */
  authorize: (permissionName: string) => preHandlerAsyncHookHandler;
}>;

const toErrorCode = (e: ContractsHttpError): ContractsErrorCode =>
  typeof e === 'string' ? e : e.tag;

const BAD_REQUEST_CODES: ReadonlySet<string> = new Set([
  'contract-id-invalid',
  'amendment-id-invalid',
  'document-id-invalid',
]);

const CONFLICT_CODES: ReadonlySet<string> = new Set([
  'contract-sequential-number-duplicated',
  'contract-not-pending',
  'amendment-contract-mismatch',
  'activate-contract-no-signed-document',
  'amendment-retroactive-to-contract-start',
  'ContractNotActive',
  'ContractNotPending',
  'contract-repo-conflict',
  'amendment-repo-conflict',
  'contract-repo-duplicate',
  'amendment-repo-duplicate',
  'document-already-deleted',
  'document-already-superseded',
  'document-contract-mismatch',
]);
const NOT_FOUND_CODES: ReadonlySet<string> = new Set([
  'contract-not-found',
  'amendment-not-found',
  'contract-repo-not-found',
  'amendment-repo-not-found',
  'parent-not-found',
  'signed-document-not-found',
  'document-not-found',
  'supersede-target-not-found',
  'storage-not-found',
  'document-not-owned',
]);
const REPO_UNAVAILABLE_CODES: ReadonlySet<string> = new Set([
  'contract-repo-unavailable',
  'contract-sequential-number-generation-exhausted',
  'amendment-repo-unavailable',
  'document-repository-unavailable',
  'storage-unavailable',
]);
const STORAGE_BAD_GATEWAY_CODES: ReadonlySet<string> = new Set([
  'storage-upload-failed',
  'storage-permission-denied',
]);

const writeErrorStatus = (code: string): number => {
  if (BAD_REQUEST_CODES.has(code)) return 400;
  if (NOT_FOUND_CODES.has(code)) return 404;
  if (CONFLICT_CODES.has(code)) return 409;
  if (REPO_UNAVAILABLE_CODES.has(code)) return 503;
  if (STORAGE_BAD_GATEWAY_CODES.has(code)) return 502;
  return 422;
};

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

const PDF_MAGIC = Buffer.from('%PDF');
const magicBytesMatch = (mimeType: string, bytes: Buffer): boolean => {
  if (mimeType === 'application/pdf') return bytes.subarray(0, 4).equals(PDF_MAGIC);
  return true;
};

const QUOTE_OR_BACKSLASH = /["\\]/g;
const sanitizeFilename = (name: string): string => {
  const cleaned = replaceAsciiControl(name.replace(QUOTE_OR_BACKSLASH, '_'), '_').trim();
  return cleaned.length > 0 ? cleaned : 'document.pdf';
};

const publicMessage = publicMessageResolver(CONTRACTS_PUBLIC_MESSAGES);

/** `sendResult` com a mensagem pública da tabela do contracts nas respostas de erro. */
const sendContractsResult = <T, E extends ContractsErrorCode>(
  reply: FastifyReply,
  result: Result<T, E>,
  opts: Omit<SendResultOptions<E>, 'publicMessage'> = {},
): Promise<void> => sendResult(reply, result, { ...opts, publicMessage });

const sendDomainError = (reply: FastifyReply, error: ContractsHttpError): Promise<void> => {
  const code = toErrorCode(error);
  const requestId = currentCorrelationId() ?? reply.request.id;
  const status = writeErrorStatus(code);
  return reply
    .code(status)
    .send(
      toErrorEnvelope(code, publicMessage(code, status), requestId),
    ) as unknown as Promise<void>;
};

const contractsRoutes =
  (deps: ContractsHttpDeps, hooks: ContractsHttpHooks): FastifyPluginAsyncZodOpenApi =>
  async (scope) => {
    const listItemWithProgram = async (
      contract: Parameters<typeof contractToListItem>[0],
    ): Promise<ReturnType<typeof contractToListItem>> =>
      contractToListItem(contract, await deps.getProgramBlock(contract.programId));

    scope.route({
      method: 'GET',
      url: '/contracts',
      preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.read)],
      schema: {
        querystring: contractListQuerySchema,
        response: { 200: contractListPagedSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const q = req.query;
        const result = await deps.listContracts({
          page: q.page,
          limit: q.limit,
          order: q.order,
          ...(q.search !== undefined ? { search: q.search } : {}),
          ...(q.status !== undefined ? { status: q.status } : {}),
          ...(q.contractorId !== undefined ? { contractorId: q.contractorId as ContractorId } : {}),
          ...(q.contractorType !== undefined ? { contractorType: q.contractorType } : {}),
        });
        if (!result.ok) {
          return sendContractsResult(reply, err(toErrorCode(result.error)), {
            errors: { 'contract-repo-unavailable': 503 },
          });
        }
        const { items } = result.value;
        const snapshots = await deps.getProgramSnapshots(items.map((c) => c.programId));
        return sendContractsResult(
          reply,
          ok({
            items: items.map((c) =>
              contractToListItem(c, programBlockFromSnapshots(c.programId, snapshots)),
            ),
            meta: result.value.meta,
          }),
          { ok: 200 },
        );
      },
    });

    scope.route({
      method: 'GET',
      url: '/contracts/export.csv',
      preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.read)],
      schema: {
        response: { 200: csvResponse() },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (_req, reply) => {
        const result = await deps.listAllContracts();
        if (!result.ok) {
          return sendContractsResult(reply, err(toErrorCode(result.error)), {
            errors: { 'contract-repo-unavailable': 503 },
          });
        }
        return reply
          .code(200)
          .header('content-disposition', 'attachment; filename="contracts.csv"')
          .type('text/csv; charset=utf-8')
          .send(contractsToCsv(result.value)) as unknown as Promise<void>;
      },
    });

    scope.route({
      method: 'GET',
      url: '/contracts/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.read)],
      schema: {
        params: contractIdParamSchema,
        response: { 200: contractFullDetailSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.getContractDetail({ contractId: req.params.id });
        if (!result.ok) {
          return sendContractsResult(reply, err(toErrorCode(result.error)), {
            errors: {
              'contract-id-invalid': 400,
              'contract-not-found': 404,
              'contract-repo-unavailable': 503,
              'amendment-repo-unavailable': 503,
              'document-repository-unavailable': 503,
            },
          });
        }
        const contractor = await deps.getContractorBlock(result.value.contract.contractor);
        const program = await deps.getProgramBlock(result.value.contract.programId);
        reply.header('Deprecation', 'true');
        reply.header('Sunset', 'quando o BFF v2 assumir a composição do contratado');
        return sendContractsResult(
          reply,
          ok(contractToDetailDto(result.value, contractor, program)),
          {
            ok: 200,
          },
        );
      },
    });

    scope.route({
      method: 'PATCH',
      url: '/contracts/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.write)],
      schema: {
        params: contractIdParamSchema,
        body: patchContractMetadataBodySchema,
        response: { 200: contractFullDetailSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const updated = await deps.updateContractMetadata({
          contractId: req.params.id,
          patch: req.body as ContractMetadataPatch,
        });
        if (!updated.ok) {
          return sendContractsResult(reply, err(toErrorCode(updated.error)), {
            errors: {
              'contract-id-invalid': 400,
              'contract-not-found': 404,
              'contract-repo-unavailable': 503,
            },
          });
        }
        const detail = await deps.getContractDetail({ contractId: req.params.id });
        if (!detail.ok) {
          return sendContractsResult(reply, err(toErrorCode(detail.error)), {
            errors: {
              'contract-id-invalid': 400,
              'contract-not-found': 404,
              'contract-repo-unavailable': 503,
              'amendment-repo-unavailable': 503,
              'document-repository-unavailable': 503,
            },
          });
        }
        const contractor = await deps.getContractorBlock(detail.value.contract.contractor);
        const program = await deps.getProgramBlock(detail.value.contract.programId);
        reply.header('Deprecation', 'true');
        reply.header('Sunset', 'quando o BFF v2 assumir a composição do contratado');
        return sendContractsResult(
          reply,
          ok(contractToDetailDto(detail.value, contractor, program)),
          {
            ok: 200,
          },
        );
      },
    });

    scope.route({
      method: 'DELETE',
      url: '/contracts/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.write)],
      schema: {
        params: contractIdParamSchema,
        response: { 200: contractDetailSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.cancelContract({ contractId: req.params.id });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendContractsResult(reply, ok(await listItemWithProgram(result.value.contract)), {
          ok: 200,
        });
      },
    });

    scope.route({
      method: 'GET',
      url: '/contracts/:id/history',
      preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.read)],
      schema: {
        params: contractIdParamSchema,
        response: { 200: timelineSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const exists = await deps.getContract({ contractId: req.params.id });
        if (!exists.ok) {
          return sendContractsResult(reply, err(toErrorCode(exists.error)), {
            errors: {
              'contract-id-invalid': 400,
              'contract-not-found': 404,
              'contract-repo-unavailable': 503,
            },
          });
        }
        const result = await deps.getContractTimeline({ contractId: req.params.id });
        if (!result.ok) {
          return sendContractsResult(reply, err(toErrorCode(result.error)), {
            errors: { 'timeline-repo-unavailable': 503 },
          });
        }
        return sendContractsResult(reply, ok(result.value.map(timelineEntryToDto)), { ok: 200 });
      },
    });

    scope.route({
      method: 'POST',
      url: '/contracts',
      preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.write)],
      schema: {
        body: createContractBodySchema,
        response: { 201: contractDetailSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const body = req.body;
        if (body.mode === 'Pending') {
          const result = await deps.createPendingContract({
            ...(body.sequentialNumber !== undefined
              ? { sequentialNumber: body.sequentialNumber }
              : {}),
            title: body.title,
            objective: body.objective,
            originalValueCents: body.originalValueCents,
            periodStart: body.periodStart,
            periodEnd: body.periodEnd,
            contractorType: body.contractor.type,
            contractorId: body.contractor.id,
            ...(body.classification !== undefined ? { classification: body.classification } : {}),
            programId: body.programId ?? null,
            budgetPlanId: body.budgetPlanId ?? null,
            categorizacao: body.categorizacao ?? null,
            centroDeCusto: body.centroDeCusto ?? null,
            costCenterRef: body.costCenterRef ?? null,
            categoryRef: body.categoryRef ?? null,
            subcategoryRef: body.subcategoryRef ?? null,
          });
          if (!result.ok) return sendDomainError(reply, result.error);
          reply.header('location', `/api/v2/contracts/${String(result.value.contract.id)}`);
          return sendContractsResult(reply, ok(await listItemWithProgram(result.value.contract)), {
            ok: 201,
          });
        }
        const result = await deps.createContract({
          ...(body.sequentialNumber !== undefined
            ? { sequentialNumber: body.sequentialNumber }
            : {}),
          title: body.title,
          objective: body.objective,
          signedAt: body.signedAt,
          originalValueCents: body.originalValueCents,
          originalPeriodStart: body.periodStart,
          originalPeriodEnd: body.periodEnd,
          contractorType: body.contractor.type,
          contractorId: body.contractor.id,
          ...(body.classification !== undefined ? { classification: body.classification } : {}),
          programId: body.programId ?? null,
          budgetPlanId: body.budgetPlanId ?? null,
          categorizacao: body.categorizacao ?? null,
          centroDeCusto: body.centroDeCusto ?? null,
          costCenterRef: body.costCenterRef ?? null,
          categoryRef: body.categoryRef ?? null,
          subcategoryRef: body.subcategoryRef ?? null,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        reply.header('location', `/api/v2/contracts/${String(result.value.contract.id)}`);
        return sendContractsResult(reply, ok(await listItemWithProgram(result.value.contract)), {
          ok: 201,
        });
      },
    });

    scope.route({
      method: 'POST',
      url: '/contracts/:id/activate',
      preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.write)],
      schema: {
        params: contractIdParamSchema,
        body: activateContractBodySchema,
        response: { 200: contractDetailSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.activateContract({
          contractId: req.params.id,
          signedAt: req.body.signedAt,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendContractsResult(reply, ok(await listItemWithProgram(result.value.contract)), {
          ok: 200,
        });
      },
    });

    scope.route({
      method: 'POST',
      url: '/contracts/:id/end',
      preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.write)],
      schema: {
        params: contractIdParamSchema,
        body: endContractBodySchema,
        response: { 200: contractDetailSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const body = req.body;
        const command =
          body.kind === 'Terminate'
            ? {
                contractId: req.params.id,
                kind: body.kind,
                terminatedAt: body.terminatedAt,
                reason: body.reason,
              }
            : { contractId: req.params.id, kind: body.kind };
        const result = await deps.endContract(command);
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendContractsResult(reply, ok(await listItemWithProgram(result.value.contract)), {
          ok: 200,
        });
      },
    });

    scope.route({
      method: 'POST',
      url: '/contracts/:id/amendments',
      preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.write)],
      schema: {
        params: contractIdParamSchema,
        body: createAmendmentBodySchema,
        response: { 201: amendmentSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const body = req.body;
        const base = {
          contractId: req.params.id,
          description: body.description,
        };
        const command =
          body.kind === 'TermChange'
            ? { ...base, kind: body.kind, newEndDate: body.newEndDate }
            : body.kind === 'Misc'
              ? { ...base, kind: body.kind }
              : { ...base, kind: body.kind, impactValueCents: body.impactValueCents };
        const result = await deps.createAmendment(command);
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendContractsResult(reply, ok(amendmentToDto(result.value.amendment)), { ok: 201 });
      },
    });

    scope.route({
      method: 'POST',
      url: '/contracts/:id/amendments/:amendmentId/homologate',
      preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.write)],
      schema: {
        params: amendmentParamSchema,
        body: homologateBodySchema,
        response: { 200: contractDetailSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.homologateAmendment({
          amendmentId: req.params.amendmentId,
          contractId: req.params.id,
          homologatedBy: req.body.homologatedBy,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        return sendContractsResult(reply, ok(await listItemWithProgram(result.value.contract)), {
          ok: 200,
        });
      },
    });

    await scope.register(async (uploadScope: typeof scope) => {
      uploadScope.addContentTypeParser(
        'application/octet-stream',
        { parseAs: 'buffer', bodyLimit: MAX_UPLOAD_BYTES },
        (_req, body, done) => {
          done(null, body);
        },
      );

      uploadScope.route({
        method: 'POST',
        url: '/contracts/:id/documents',
        preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.write)],
        schema: {
          params: contractIdParamSchema,
          querystring: uploadDocumentQuerySchema,
          body: octetStreamUploadBody(),
          response: { 201: documentSchema },
        } satisfies FastifyZodOpenApiSchema,
        handler: async (req, reply) => {
          const bytes = req.body as unknown as Buffer;
          const q = req.query;
          if (!magicBytesMatch(q.mimeType, bytes)) {
            return sendDomainError(reply, 'document-magic-bytes-mismatch');
          }
          const result = await deps.uploadDocument({
            parentType: 'Contract',
            parentId: req.params.id,
            categoria: q.categoria,
            fileName: q.fileName,
            mimeType: q.mimeType,
            bytes: new Uint8Array(bytes),
            signedElectronically: q.signedElectronically,
            uploadedBy: req.userId,
            retentionUntil: null,
            bucket: deps.documentBucket,
            storageKeyPrefix: deps.documentKeyPrefix,
          });
          if (!result.ok) return sendDomainError(reply, result.error);
          return sendContractsResult(reply, ok(documentToDto(result.value.document)), { ok: 201 });
        },
      });

      uploadScope.route({
        method: 'POST',
        url: '/contracts/:id/amendments/:amendmentId/documents',
        preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.write)],
        schema: {
          params: amendmentParamSchema,
          querystring: amendmentDocumentUploadQuerySchema,
          body: octetStreamUploadBody(),
          response: { 201: documentSchema },
        } satisfies FastifyZodOpenApiSchema,
        handler: async (req, reply) => {
          const bytes = req.body as unknown as Buffer;
          const q = req.query;
          if (!magicBytesMatch(q.mimeType, bytes)) {
            return sendDomainError(reply, 'document-magic-bytes-mismatch');
          }
          const amendment = await deps.getAmendment(req.params.amendmentId);
          if (!amendment.ok) return sendDomainError(reply, amendment.error);
          if (amendment.value === null) return sendDomainError(reply, 'amendment-not-found');
          if (String(amendment.value.contractId) !== req.params.id) {
            return sendDomainError(reply, 'amendment-contract-mismatch');
          }
          const uploaded = await deps.uploadDocument({
            parentType: 'Amendment',
            parentId: req.params.amendmentId,
            categoria: q.categoria,
            fileName: q.fileName,
            mimeType: q.mimeType,
            bytes: new Uint8Array(bytes),
            signedElectronically: q.signedElectronically,
            uploadedBy: req.userId,
            retentionUntil: null,
            bucket: deps.documentBucket,
            storageKeyPrefix: deps.documentKeyPrefix,
          });
          if (!uploaded.ok) return sendDomainError(reply, uploaded.error);
          const attached = await deps.attachSignedDocument({
            amendmentId: req.params.amendmentId,
            signedDocumentRef: uploaded.value.document.id,
            signedAt: q.signedAt,
          });
          if (!attached.ok) return sendDomainError(reply, attached.error);
          return sendContractsResult(reply, ok(documentToDto(uploaded.value.document)), {
            ok: 201,
          });
        },
      });

      uploadScope.route({
        method: 'POST',
        url: '/contracts/:id/documents/:documentId/supersede',
        preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.write)],
        schema: {
          params: documentParamSchema,
          body: supersedeDocumentBodySchema,
          response: { 200: documentSchema },
        } satisfies FastifyZodOpenApiSchema,
        handler: async (req, reply) => {
          const doc = await deps.getDocument(req.params.documentId);
          if (!doc.ok) return sendDomainError(reply, doc.error);
          if (doc.value === null) return sendDomainError(reply, 'document-not-found');
          if (doc.value.parentType === 'Amendment') {
            const amendment = await deps.getAmendment(String(doc.value.parentId));
            if (!amendment.ok) return sendDomainError(reply, amendment.error);
            if (amendment.value === null) return sendDomainError(reply, 'amendment-not-found');
            if (String(amendment.value.contractId) !== req.params.id) {
              return sendDomainError(reply, 'document-contract-mismatch');
            }
          } else if (String(doc.value.parentId) !== req.params.id) {
            return sendDomainError(reply, 'document-contract-mismatch');
          }
          const result = await deps.supersedeDocument({
            documentId: req.params.documentId,
            supersededByDocumentId: req.body.supersededByDocumentId,
            supersededBy: req.userId,
          });
          if (!result.ok) return sendDomainError(reply, result.error);
          return sendContractsResult(reply, ok(documentToDto(result.value.document)), { ok: 200 });
        },
      });
    });

    scope.route({
      method: 'DELETE',
      url: '/contracts/:id/documents/:documentId',
      preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.write)],
      schema: {
        params: documentParamSchema,
        body: deleteDocumentBodySchema,
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const doc = await deps.getDocument(req.params.documentId);
        if (!doc.ok) return sendDomainError(reply, doc.error);
        if (doc.value === null) return sendDomainError(reply, 'document-not-found');
        if (doc.value.parentType === 'Amendment') {
          const amendment = await deps.getAmendment(String(doc.value.parentId));
          if (!amendment.ok) return sendDomainError(reply, amendment.error);
          if (amendment.value === null) return sendDomainError(reply, 'amendment-not-found');
          if (String(amendment.value.contractId) !== req.params.id) {
            return sendDomainError(reply, 'document-contract-mismatch');
          }
        } else if (String(doc.value.parentId) !== req.params.id) {
          return sendDomainError(reply, 'document-contract-mismatch');
        }
        const result = await deps.deleteDocument({
          documentId: req.params.documentId,
          deletedReason: req.body.reason,
          deletedBy: req.userId,
        });
        const mapped = result.ok ? ok(undefined) : err(toErrorCode(result.error));
        return sendContractsResult(reply, mapped, {
          ok: 204,
          errors: {
            'document-id-invalid': 400,
            'document-not-found': 404,
            'document-already-deleted': 404,
            'document-already-superseded': 404,
            'document-repository-unavailable': 503,
          },
        });
      },
    });

    scope.route({
      method: 'GET',
      url: '/contracts/:id/documents/:documentId/content',
      preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.read)],
      schema: {
        params: documentParamSchema,
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.getDocumentContent({
          contractId: req.params.id,
          documentId: req.params.documentId,
        });
        if (!result.ok) return sendDomainError(reply, result.error);
        const { bytes, fileName, contentType } = result.value;
        return reply
          .header('content-type', contentType)
          .header('content-disposition', `attachment; filename="${sanitizeFilename(fileName)}"`)
          .send(bytes);
      },
    });
  };

export const contractsHttpPlugin =
  (deps: ContractsHttpDeps, hooks: ContractsHttpHooks): FastifyPluginAsync =>
  async (app) => {
    await app
      .withTypeProvider<FastifyZodOpenApiTypeProvider>()
      .register(contractsRoutes(deps, hooks));
  };
