import type { AuthSeed, AuthSeedUser } from './composition.ts';

const isStringArray = (v: unknown): v is readonly string[] =>
  Array.isArray(v) && v.every((item) => typeof item === 'string');

const isAuthSeedUser = (v: unknown): v is AuthSeedUser => {
  if (typeof v !== 'object' || v === null) return false;
  const u = v as Record<string, unknown>;
  return (
    typeof u['email'] === 'string' &&
    typeof u['password'] === 'string' &&
    isStringArray(u['permissions'])
  );
};

const isAuthSeed = (v: unknown): v is AuthSeed => {
  if (typeof v !== 'object' || v === null) return false;
  const s = v as Record<string, unknown>;
  return Array.isArray(s['users']) && s['users'].every(isAuthSeedUser);
};

export const parseE2eAuthSeed = (
  env: Readonly<Record<string, string | undefined>>,
): AuthSeed | undefined => {
  if (env['CORE_API_E2E'] !== '1') return undefined;
  const raw = env['AUTH_SEED_JSON'];
  if (raw === undefined || raw === '') return undefined;

  const parsed: unknown = JSON.parse(raw);
  if (!isAuthSeed(parsed)) {
    throw new Error(
      'parseE2eAuthSeed: AUTH_SEED_JSON com shape inválido (esperado { users: [{ email, password, permissions[] }] })',
    );
  }
  return parsed;
};
