import { err, ok, type Result } from '#src/shared/primitives/result.ts';
import { echoEnvValue } from '#src/shared/runtime/env-echo.ts';

/** Variável de ambiente que escolhe o modo de autorização. */
export const AUTHORIZATION_MODE_ENV = 'AUTH_RBAC_MODE';

/** Modos de autorização aceitos, na ordem em que a mensagem de erro os lista. */
export const AUTHORIZATION_MODES = ['enforced', 'bypass'] as const;

/** Modo de autorização do processo: RBAC aplicado ou desligado para todo usuário autenticado. */
export type AuthorizationMode = (typeof AUTHORIZATION_MODES)[number];

/** Motivo pelo qual o modo de autorização não resolve. */
export type AuthorizationModeError =
  | Readonly<{ tag: 'missing' }>
  | Readonly<{ tag: 'invalid'; raw: string }>;

const isAuthorizationMode = (raw: string): raw is AuthorizationMode =>
  AUTHORIZATION_MODES.some((mode) => mode === raw);

/**
 * Lê o modo de autorização, sem default: ausente ou fora da lista, o boot recusa.
 *
 * @param env - variáveis de ambiente do processo
 * @returns o modo; `missing` quando a variável falta ou está vazia, `invalid` quando o valor não é aceito
 * @see tests/shared/runtime/authorization-mode-config.test.ts
 */
export const readAuthorizationMode = (
  env: Readonly<Record<string, string | undefined>>,
): Result<AuthorizationMode, AuthorizationModeError> => {
  const raw = env[AUTHORIZATION_MODE_ENV];
  if (raw === undefined || raw === '') return err({ tag: 'missing' });
  return isAuthorizationMode(raw) ? ok(raw) : err({ tag: 'invalid', raw });
};

const ACCEPTED = AUTHORIZATION_MODES.join(', ');

/**
 * Mensagem de boot que nomeia a variável e os valores aceitos.
 *
 * @param error - o motivo da recusa
 * @returns a mensagem em PT-BR, com o valor recusado ecoado sem caractere de controle
 * @see tests/shared/runtime/authorization-mode-config.test.ts
 */
export const describeAuthorizationModeError = (error: AuthorizationModeError): string => {
  switch (error.tag) {
    case 'missing':
      return `${AUTHORIZATION_MODE_ENV} ausente ou vazia — aceitos: ${ACCEPTED}`;
    case 'invalid':
      return `${AUTHORIZATION_MODE_ENV} inválida "${echoEnvValue(error.raw)}" — aceitos: ${ACCEPTED}`;
    default: {
      const exhaustive: never = error;
      return exhaustive;
    }
  }
};

/**
 * Aviso de boot do modo que desliga a autorização por permissão.
 *
 * @param nodeEnv - valor de `NODE_ENV` do processo
 * @returns o banner que diz o que caiu, em que ambiente e como religar
 * @see tests/shared/runtime/authorization-mode-config.test.ts
 */
export const authorizationBypassBanner = (nodeEnv: string): string =>
  '\n' +
  '################################################################\n' +
  '#  ⚠️  AUTORIZAÇÃO RBAC DESLIGADA (AUTH_RBAC_MODE=bypass)       #\n' +
  '#  TODO USUÁRIO AUTENTICADO É SUPER-USUÁRIO.                    #\n' +
  `#  NODE_ENV=${nodeEnv.padEnd(50)}#\n` +
  '#  A autenticação segue ativa; só a permissão por rota caiu.   #\n' +
  '#  Para religar: AUTH_RBAC_MODE=enforced.                      #\n' +
  '################################################################\n\n';
