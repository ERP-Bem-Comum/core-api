import type { RbacMode } from '../../domain/authorization/rbac-mode.ts';

export type { RbacMode };

export const resolveRbacMode = (env: Readonly<Record<string, string | undefined>>): RbacMode =>
  env['AUTH_RBAC_MODE'] === 'bypass' ? 'bypass' : 'enforced';

export const rbacBypassBanner = (nodeEnv: string): string =>
  '\n' +
  '################################################################\n' +
  '#  ⚠️  AUTORIZAÇÃO RBAC DESLIGADA (AUTH_RBAC_MODE=bypass)       #\n' +
  '#  TODO USUÁRIO AUTENTICADO É SUPER-USUÁRIO.                    #\n' +
  `#  NODE_ENV=${nodeEnv.padEnd(50)}#\n` +
  '#  A autenticação segue ativa; só a permissão por rota caiu.   #\n' +
  '#  Reversível: remova a env ou use AUTH_RBAC_MODE=enforced.     #\n' +
  '################################################################\n\n';
