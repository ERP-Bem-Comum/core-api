import process from 'node:process';

export type GitFixtureEnv = Record<string, string | undefined>;

export const gitFixtureEnv = (): GitFixtureEnv =>
  Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));

/**
 * Roda `fn` com as variáveis `GIT_*` FORA do ambiente do processo, restaurando-as depois.
 *
 * `gitFixtureEnv()` resolve quem constrói o `env` do subprocesso. Não resolve o outro caso: código
 * de PRODUÇÃO que invoca `git` herdando o ambiente do processo — `scripts/handbook/tombstone.ts` é
 * um, e está certo em fazê-lo, porque no uso real ele roda dentro do pre-commit e o `GIT_DIR` do
 * hook é exatamente o repositório que ele deve inspecionar.
 *
 * Quem precisa mudar é o teste, que aponta essa função para um fixture: sem limpar o ambiente do
 * processo, `git diff --cached` lê o index do repositório real e devolve o que houver ali — nada,
 * no caso, o que faz o teste falhar dizendo que o gate não vê o arquivo removido.
 */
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
