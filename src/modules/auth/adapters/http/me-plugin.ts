import type { FastifyPluginAsync, preHandlerAsyncHookHandler } from 'fastify';
import type {
  FastifyPluginAsyncZodOpenApi,
  FastifyZodOpenApiSchema,
  FastifyZodOpenApiTypeProvider,
} from 'fastify-zod-openapi';

import { ok, err } from '#src/shared/primitives/result.ts';
import { sendResult } from '#src/shared/http/reply.ts';

import type { getUser } from '../../application/use-cases/get-user.ts';
import type { updateUserProfile } from '../../application/use-cases/update-user-profile.ts';
import type { requestPasswordReset } from '../../application/use-cases/request-password-reset.ts';
import type {
  setProfilePhoto,
  removeProfilePhoto,
} from '../../application/use-cases/set-profile-photo.ts';
import type { getProfilePhoto } from '../../application/use-cases/get-profile-photo.ts';
import {
  userDetailResponseSchema,
  meUpdateBodySchema,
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

export type MeHttpDeps = Readonly<{
  getUser: ReturnType<typeof getUser>;
  updateUserProfile: ReturnType<typeof updateUserProfile>;
  requestPasswordReset: ReturnType<typeof requestPasswordReset>;
  setProfilePhoto: ReturnType<typeof setProfilePhoto>;
  removeProfilePhoto: ReturnType<typeof removeProfilePhoto>;
  getProfilePhoto: ReturnType<typeof getProfilePhoto>;
}>;

export type MeHttpHooks = Readonly<{ requireAuth: preHandlerAsyncHookHandler }>;

const PROFILE_VALIDATION_STATUS = {
  ...AUTH_ERROR_STATUS,
  'name-required': 422,
  'email-empty': 422,
  'email-invalid-format': 422,
  'email-too-long': 422,
  ...TELEPHONE_ERROR_STATUS,
} as const;

const meRoutes =
  (deps: MeHttpDeps, hooks: MeHttpHooks): FastifyPluginAsyncZodOpenApi =>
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
      url: '/me',
      preHandler: [hooks.requireAuth],
      schema: {
        response: { 200: userDetailResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.getUser(req.userId);
        return sendResult(reply, result, {
          ok: 200,
          errors: { 'user-id-invalid': 400, 'user-not-found': 404 },
        });
      },
    });

    scope.route({
      method: 'PUT',
      url: '/me',
      preHandler: [hooks.requireAuth],
      schema: {
        body: meUpdateBodySchema,
        response: { 200: userDetailResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const { name, email, telephone } = req.body;
        const updated = await deps.updateUserProfile({
          id: req.userId,
          ...(name !== undefined ? { name } : {}),
          ...(email !== undefined ? { email } : {}),
          ...(telephone !== undefined ? { telephone } : {}),
        });
        if (!updated.ok) {
          return sendResult(reply, updated, {
            errors: {
              ...PROFILE_VALIDATION_STATUS,
              'user-id-invalid': 400,
              'user-not-found': 404,
              'email-already-registered': 409,
              'user-repo-unavailable': 503,
            },
          });
        }
        const detail = await deps.getUser(req.userId);
        return sendResult(reply, detail, {
          ok: 200,
          errors: { 'user-id-invalid': 400, 'user-not-found': 404 },
        });
      },
    });

    scope.route({
      method: 'PUT',
      url: '/me/photo',
      preHandler: [hooks.requireAuth],
      schema: {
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
          targetId: req.userId,
          bytes: new Uint8Array(bytes),
          mimeType,
        });
        if (!result.ok) {
          return sendResult(reply, result, { errors: PHOTO_SET_ERROR_STATUS });
        }
        const detail = await deps.getUser(req.userId);
        return sendResult(reply, detail, {
          ok: 200,
          errors: { 'user-id-invalid': 400, 'user-not-found': 404 },
        });
      },
    });

    scope.route({
      method: 'GET',
      url: '/me/photo',
      preHandler: [hooks.requireAuth],
      schema: {} satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.getProfilePhoto({ targetId: req.userId });
        if (!result.ok) {
          return sendResult(reply, result, { errors: PHOTO_GET_ERROR_STATUS });
        }
        return reply
          .header('content-type', result.value.contentType)
          .send(Buffer.from(result.value.bytes));
      },
    });

    scope.route({
      method: 'DELETE',
      url: '/me/photo',
      preHandler: [hooks.requireAuth],
      schema: {
        response: { 200: userDetailResponseSchema },
      } satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const result = await deps.removeProfilePhoto({ targetId: req.userId });
        if (!result.ok) {
          return sendResult(reply, result, { errors: PHOTO_REMOVE_ERROR_STATUS });
        }
        const detail = await deps.getUser(req.userId);
        return sendResult(reply, detail, {
          ok: 200,
          errors: { 'user-id-invalid': 400, 'user-not-found': 404 },
        });
      },
    });

    scope.route({
      method: 'POST',
      url: '/me/password-reset',
      preHandler: [hooks.requireAuth],
      schema: {} satisfies FastifyZodOpenApiSchema,
      handler: async (req, reply) => {
        const me = await deps.getUser(req.userId);
        if (me.ok) {
          await deps.requestPasswordReset({ email: me.value.email });
        }
        return sendResult(reply, ok({ accepted: true }), { ok: 202 });
      },
    });
  };

export const meHttpPlugin =
  (deps: MeHttpDeps, hooks: MeHttpHooks): FastifyPluginAsync =>
  async (app) => {
    await app.withTypeProvider<FastifyZodOpenApiTypeProvider>().register(meRoutes(deps, hooks));
  };
