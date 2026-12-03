
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const PROJECT_ROOT = resolve(import.meta.dirname, '..', '..');
const WIKI_DIR = resolve(PROJECT_ROOT, '.wiki');
const WIKI_REMOTE = 'https://github.com/ERP-Bem-Comum/core-api.wiki.git';

const run = (cwd: string, ...args: readonly string[]): string =>
  execFileSync('git', [...args], { cwd, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] });

const stderrOf = (e: unknown): string => {
  const err = e as { stderr?: unknown; message?: unknown };
  return String(err.stderr ?? err.message ?? e);
};

/**
 * ⚠️ Um `catch` nu classificaria TODO erro como "wiki não inicializada" — falha de rede, 403 de
 * permissão e proxy corporativo viriam com a mesma mensagem, mandando o usuário criar uma página que
 * já existe. Diagnóstico errado com autoridade é pior que erro cru: manda consertar o que não quebrou.
 */
const main = (): void => {
  if (existsSync(WIKI_DIR)) {
    process.stdout.write(`atualizando ${WIKI_DIR}\n`);
    try {
      run(WIKI_DIR, 'pull', '--ff-only');
      process.stdout.write('wiki atualizada\n');
    } catch (e) {
      process.stderr.write(
        `não consegui atualizar ${WIKI_DIR}:\n${stderrOf(e)}\n\n` +
          'Se o diretório não for um clone válido, apague-o e rode de novo para clonar do zero.\n',
      );
      process.exitCode = 1;
    }
    return;
  }

  process.stdout.write(`clonando a wiki em ${WIKI_DIR}\n`);
  try {
    run(PROJECT_ROOT, 'clone', WIKI_REMOTE, '.wiki');
    process.stdout.write('wiki clonada — o Claude já a lê por Read/Grep/Glob\n');
  } catch (e) {
    const stderr = stderrOf(e);
    if (/not found|não encontrado/iu.test(stderr)) {
      process.stderr.write(
        'wiki não encontrada.\n\n' +
          'A wiki está habilitada no repositório, mas o repo `.wiki.git` só nasce depois que a\n' +
          'primeira página é criada pela interface web — não há API nem comando `gh` que a crie.\n\n' +
          'Crie uma página em https://github.com/ERP-Bem-Comum/core-api/wiki e rode de novo.\n',
      );
    } else {
      process.stderr.write(`falha ao clonar a wiki:\n${stderr}\n`);
    }
    process.exitCode = 1;
  }
};

main();
