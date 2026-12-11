import type { FastifyPluginAsync, preHandlerAsyncHookHandler } from 'fastify';
import type {
  FastifyPluginAsyncZodOpenApi,
  FastifyZodOpenApiSchema,
  FastifyZodOpenApiTypeProvider,
} from 'fastify-zod-openapi';

import { ok, err } from '#src/shared/primitives/result.ts';
import { sendResult } from '#src/shared/http/reply.ts';

import * as UserId from '../../domain/identity/user-id.ts';
import type { listUsers } from '../../application/use-cases/list-users.ts';
import type { getUser } from '../../application/use-cases/get-user.ts';
import type { createUserByAdmin } from '../../application/use-cases/create-user-by-admin.ts';
import type { updateUserProfile } from '../../application/use-cases/update-user-profile.ts';
import type {
  activateUser,
  deactivateUser,
} from '../../application/use-cases/activate-deactivate-user.ts';
import type {
  setProfilePhoto,
  removeProfilePhoto,
} from '../../application/use-cases/set-profile-photo.ts';
import type { getProfilePhoto } from '../../application/use-cases/get-profile-photo.ts';
import type { UserStatusFilter } from '../../application/ports/user-query.ts';
import {
  userListQuerySchema,
  userListResponseSchema,
  userIdParamSchema,
  userDetailResponseSchema,
  createUserBodySchema,
  createUserResponseSchema,
  updateUserBodySchema,
  uploadPhotoQuerySchema,
} from './users-schemas.ts';
import {
  magicBytesMatch,
  PHOTO_BODY_LIMIT,
  PHOTO_SET_ERROR_STATUS,
  PHOTO_REMOVE_ERROR_STATUS,
  PHOTO_GET_ERROR_STATUS,
} from './photo-upload.ts';
import { AUTH_ERROR_STATUS } from './error-status.ts';
import { TELEPHONE_ERROR_STATUS } from './telephone-error-status.ts';

export type UsersHttpDeps = Readonly<{
  /** Use cases ja instanciados pela composition — nao re-instanciar aqui. */
  listUsers: ReturnType<typeof listUsers>;
  getUser: ReturnType<typeof getUser>;
  createUserByAdmin: ReturnType<typeof createUserByAdmin>;
  updateUserProfile: ReturnType<typeof updateUserProfile>;
  activateUser: ReturnType<typeof activateUser>;
  deactivateUser: ReturnType<typeof deactivateUser>;
  setProfilePhoto: ReturnType<typeof setProfilePhoto>;
  removeProfilePhoto: ReturnType<typeof removeProfilePhoto>;
  getProfilePhoto: ReturnType<typeof getProfilePhoto>;
}>;

export type UsersHttpHooks = Readonly<{
  requireAuth: preHandlerAsyncHookHandler;
  authorize: (permissionName: string) => preHandlerAsyncHookHandler;
}>;

const toStatusFilter = (httpStatus: 'active' | 'inactive' | 'all'): UserStatusFilter =>
  httpStatus === 'inactive' ? 'disabled' : httpStatus;

const USER_LIST_PERMISSION = 'user:list';
const USER_READ_PERMISSION = 'user:read';
const USER_CREATE_PERMISSION = 'user:create';
const USER_UPDATE_PERMISSION = 'user:update';
const USER_ACTIVATE_PERMISSION = 'user:activate';
const USER_DEACTIVATE_PERMISSION = 'user:deactivate';

const WRITE_RATE_LIMIT = { max: 30, timeWindow: '1 minute' } as const;

const FIELD_VALIDATION_STATUS = {
  ...AUTH_ERROR_STATUS,
  'name-required': 422,
  'email-empty': 422,
  'email-invalid-format': 422,
  'email-too-long': 422,
  'cpf-empty': 422,
  'cpf-invalid-length': 422,
  'cpf-invalid-checksum': 422,
  ...TELEPHONE_ERROR_STATUS,
} as const;

const usersRoutes =
  (deps: UsersHttpDeps, hooks: UsersHttpHooks): FastifyPluginAsyncZodOpenApi =>
  async (scope) => {
    scope.addContentTypeParser(
      'application/octet-stream',
      { parseAs: 'buffer', bodyLimit: PHOTO_BODY_LIMIT },
      (_req, body, done) => {
        done(null, body);
      },
    );

    scope.route({
      method: 'GET',
      url: '/users',
      preHandler: [hooks.requireAuth, hooks.authorize(USER_LIST_PERMISSION)],
      schema: {
        querystring: userListQuerySchema,
        response: { 200: userListResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const { page, pageSize, search, status } = req.query;

        const result = await deps.listUsers({
          page,
          pageSize,
          status: toStatusFilter(status),
          ...(search !== undefined ? { search } : {}),
        });

        if (!result.ok) {
          return sendResult(reply, result, {
            errors: {
              'invalid-page': 422,
              'invalid-page-size': 422,
              'user-query-unavailable': 503,
            },
          });
        }

        const meta = result.value.meta;
        return sendResult(
          reply,
          ok({
            items: result.value.items,
            meta: {
              currentPage: meta.currentPage,
              itemsPerPage: meta.pageSize,
              itemCount: result.value.items.length,
              totalItems: meta.totalItems,
              totalPages: meta.totalPages,
            },
          }),
          { ok: 200 },
        );
      },
    });

    scope.route({
      method: 'GET',
      url: '/users/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(USER_READ_PERMISSION)],
      schema: {
        params: userIdParamSchema,
        response: { 200: userDetailResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.getUser(req.params.id);
        return sendResult(reply, result, {
          ok: 200,
          errors: { 'user-id-invalid': 400, 'user-not-found': 404 },
        });
      },
    });

    scope.route({
      method: 'POST',
      url: '/users',
      preHandler: [hooks.requireAuth, hooks.authorize(USER_CREATE_PERMISSION)],
      config: { rateLimit: WRITE_RATE_LIMIT },
      schema: {
        body: createUserBodySchema,
        response: { 201: createUserResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const adminId = UserId.rehydrate(req.userId);
        if (!adminId.ok) {
          return sendResult(reply, err('user-id-invalid' as const), {
            errors: { 'user-id-invalid': 401 },
          });
        }
        const result = await deps.createUserByAdmin({
          adminId: adminId.value,
          name: req.body.name,
          cpf: req.body.cpf,
          email: req.body.email,
          telephone: req.body.telephone,
          ...(req.body.massApprovalPermission !== undefined
            ? { massApprovalPermission: req.body.massApprovalPermission }
            : {}),
        });
        if (!result.ok) {
          return sendResult(reply, result, {
            errors: {
              ...FIELD_VALIDATION_STATUS,
              'email-already-registered': 409,
              'cpf-already-registered': 409,
              forbidden: 403,
              'mass-approver-role-invalid': 422,
              'role-repo-unavailable': 503,
              'user-repo-unavailable': 503,
              'password-reset-token-repo-unavailable': 503,
            },
          });
        }
        const id = String(result.value.user.id);
        reply.header('location', `/api/v1/users/${id}`);
        return sendResult(reply, ok({ id }), { ok: 201 });
      },
    });

    scope.route({
      method: 'PUT',
      url: '/users/:id',
      preHandler: [hooks.requireAuth, hooks.authorize(USER_UPDATE_PERMISSION)],
      config: { rateLimit: WRITE_RATE_LIMIT },
      schema: {
        params: userIdParamSchema,
        body: updateUserBodySchema,
        response: { 200: userDetailResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const { name, email, cpf, telephone, collaboratorId, massApprovalPermission } = req.body;
        const actorId = UserId.rehydrate(req.userId);
        if (!actorId.ok) {
          return sendResult(reply, err('user-id-invalid' as const), {
            errors: { 'user-id-invalid': 401 },
          });
        }
        const updated = await deps.updateUserProfile({
          id: req.params.id,
          actorId: actorId.value,
          ...(name !== undefined ? { name } : {}),
          ...(email !== undefined ? { email } : {}),
          ...(cpf !== undefined ? { cpf } : {}),
          ...(telephone !== undefined ? { telephone } : {}),
          ...(collaboratorId !== undefined ? { collaboratorId } : {}),
          ...(massApprovalPermission !== undefined ? { massApprovalPermission } : {}),
        });
        if (!updated.ok) {
          return sendResult(reply, updated, {
            errors: {
              ...FIELD_VALIDATION_STATUS,
              'user-id-invalid': 400,
              'user-not-found': 404,
              'user-disabled': 422,
              'email-already-registered': 409,
              'cpf-already-registered': 409,
              forbidden: 403,
              'mass-approver-role-invalid': 422,
              'role-repo-unavailable': 503,
              'user-repo-unavailable': 503,
            },
          });
        }
        const detail = await deps.getUser(req.params.id);
        return sendResult(reply, detail, {
          ok: 200,
          errors: { 'user-id-invalid': 400, 'user-not-found': 404 },
        });
      },
    });

    scope.route({
      method: 'PATCH',
      url: '/users/:id/deactivate',
      preHandler: [hooks.requireAuth, hooks.authorize(USER_DEACTIVATE_PERMISSION)],
      config: { rateLimit: WRITE_RATE_LIMIT },
      schema: {
        params: userIdParamSchema,
        response: { 200: userDetailResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.deactivateUser({ actorId: req.userId, targetId: req.params.id });
        if (!result.ok) {
          return sendResult(reply, result, {
            errors: {
              ...AUTH_ERROR_STATUS,
              'user-id-invalid': 400,
              'user-not-found': 404,
              'cannot-deactivate-self': 422,
              'user-repo-unavailable': 503,
            },
          });
        }
        const detail = await deps.getUser(req.params.id);
        return sendResult(reply, detail, {
          ok: 200,
          errors: { 'user-id-invalid': 400, 'user-not-found': 404 },
        });
      },
    });

    scope.route({
      method: 'PATCH',
      url: '/users/:id/activate',
      preHandler: [hooks.requireAuth, hooks.authorize(USER_ACTIVATE_PERMISSION)],
      config: { rateLimit: WRITE_RATE_LIMIT },
      schema: {
        params: userIdParamSchema,
        response: { 200: userDetailResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.activateUser({ targetId: req.params.id });
        if (!result.ok) {
          return sendResult(reply, result, {
            errors: {
              ...AUTH_ERROR_STATUS,
              'user-id-invalid': 400,
              'user-not-found': 404,
              'user-repo-unavailable': 503,
            },
          });
        }
        const detail = await deps.getUser(req.params.id);
        return sendResult(reply, detail, {
          ok: 200,
          errors: { 'user-id-invalid': 400, 'user-not-found': 404 },
        });
      },
    });

    scope.route({
      method: 'GET',
      url: '/users/:id/photo',
      preHandler: [hooks.requireAuth, hooks.authorize(USER_READ_PERMISSION)],
      schema: {
        params: userIdParamSchema,
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.getProfilePhoto({ targetId: req.params.id });
        if (!result.ok) {
          return sendResult(reply, result, { errors: PHOTO_GET_ERROR_STATUS });
        }
        return reply
          .header('content-type', result.value.contentType)
          .send(Buffer.from(result.value.bytes));
      },
    });

    scope.route({
      method: 'PUT',
      url: '/users/:id/photo',
      preHandler: [hooks.requireAuth, hooks.authorize(USER_UPDATE_PERMISSION)],
      config: { rateLimit: WRITE_RATE_LIMIT },
      schema: {
        params: userIdParamSchema,
        querystring: uploadPhotoQuerySchema,
        response: { 200: userDetailResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const bytes = req.body as Buffer;
        const { mimeType } = req.query;
        if (bytes.length > 0 && !magicBytesMatch(mimeType, bytes)) {
          return sendResult(reply, err('photo-content-mismatch' as const), {
            errors: { 'photo-content-mismatch': 422 },
          });
        }
        const result = await deps.setProfilePhoto({
          targetId: req.params.id,
          bytes: new Uint8Array(bytes),
          mimeType,
        });
        if (!result.ok) {
          return sendResult(reply, result, { errors: PHOTO_SET_ERROR_STATUS });
        }
        const detail = await deps.getUser(req.params.id);
        return sendResult(reply, detail, {
          ok: 200,
          errors: { 'user-id-invalid': 400, 'user-not-found': 404 },
        });
      },
    });

    scope.route({
      method: 'DELETE',
      url: '/users/:id/photo',
      preHandler: [hooks.requireAuth, hooks.authorize(USER_UPDATE_PERMISSION)],
      config: { rateLimit: WRITE_RATE_LIMIT },
      schema: {
        params: userIdParamSchema,
        response: { 200: userDetailResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.removeProfilePhoto({ targetId: req.params.id });
        if (!result.ok) {
          return sendResult(reply, result, { errors: PHOTO_REMOVE_ERROR_STATUS });
        }
        const detail = await deps.getUser(req.params.id);
        return sendResult(reply, detail, {
          ok: 200,
          errors: { 'user-id-invalid': 400, 'user-not-found': 404 },
        });
      },
    });
  };

export const usersHttpPlugin =
  (deps: UsersHttpDeps, hooks: UsersHttpHooks): FastifyPluginAsync =>
  async (app) => {
    await app.withTypeProvider<FastifyZodOpenApiTypeProvider>().register(usersRoutes(deps, hooks));
  };
