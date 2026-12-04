import * as z from 'zod/v4';

export const registerBodySchema = z.object({
  email: z.string().meta({ description: 'E-mail do usuário', examples: ['user@example.com'] }),
  password: z.string().meta({ description: 'Senha em claro (validada pela policy do domínio)' }),
});

export const registerResponseSchema = z.object({
  userId: z.string(),
  email: z.string(),
});

export const loginBodySchema = z.object({
  email: z.string(),
  password: z.string(),
});

export const loginResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  userId: z.string(),
});

export const refreshBodySchema = z.object({
  refreshToken: z.string().meta({ description: 'Refresh token opaco emitido no login' }),
});

/** Response do refresh tem o mesmo shape do login (access + refresh rotacionado + userId). */
export const refreshResponseSchema = loginResponseSchema;

export const logoutBodySchema = z.object({
  refreshToken: z.string(),
});

export const meResponseSchema = z.object({
  userId: z.string(),
  permissions: z.array(z.string()),
});

export const changePasswordBodySchema = z.object({
  currentPassword: z.string().meta({ description: 'Senha atual (re-autenticacao)' }),
  newPassword: z.string().meta({ description: 'Nova senha (validada pela policy do dominio)' }),
});

export const forgotPasswordBodySchema = z.object({
  email: z.string().meta({ description: 'E-mail da conta para recuperação de senha' }),
});

export const resetPasswordBodySchema = z.object({
  token: z.string().meta({ description: 'Token de reset recebido por e-mail (one-time)' }),
  newPassword: z.string().meta({ description: 'Nova senha (validada pela policy do domínio)' }),
});

export const passwordPolicyResponseSchema = z.object({
  minLength: z
    .number()
    .int()
    .meta({ description: 'Comprimento mínimo da senha', examples: [12] }),
  maxLength: z
    .number()
    .int()
    .meta({ description: 'Comprimento máximo da senha', examples: [128] }),
});
