import process from 'node:process';

export type GitFixtureEnv = Record<string, string | undefined>;

export const gitFixtureEnv = (): GitFixtureEnv =>
  Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));

/** Roda `fn` com as variáveis `GIT_*` FORA do ambiente do processo, restaurando-as depois. */
export const withoutGitEnv = <T>(fn: () => T): T => {
  const saved: GitFixtureEnv = {};
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('GIT_')) {
      saved[key] = process.env[key];
      Reflect.deleteProperty(process.env, key);
    }
  }
  try {
    return fn();
  } finally {
    Object.assign(process.env, saved);
  }
};
