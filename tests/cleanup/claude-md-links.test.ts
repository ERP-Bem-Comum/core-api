import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, globSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, relative, resolve, sep } from 'node:path';

const HERE = import.meta.dirname;
const PROJECT_ROOT = resolve(HERE, '..', '..');

const posix = (p: string): string => p.split(sep).join('/');

/** Documentos que instruem o agente e, por isso, não podem apontar para o vazio. */
const SOURCES = (): readonly string[] =>
  ['CLAUDE.md', ...globSync('.claude/rules/*.md', { cwd: PROJECT_ROOT }).map(posix)].sort();

const RELATIVE_LINK = /\]\((\.{1,2}\/[^)\s#]+)/g;

/** Função pura: os alvos relativos citados num conteúdo markdown. */
const extractLinks = (content: string): readonly string[] => {
  const out = new Set<string>();
  for (const m of content.matchAll(RELATIVE_LINK)) {
    const raw = m[1];
    if (raw !== undefined) out.add(decodeURIComponent(raw));
  }
  return [...out].sort();
};

/** Alvo do link resolvido a partir do diretório de QUEM CITA, devolvido relativo ao root. */
const resolveFromSource = (sourceRel: string, linkRel: string): string =>
  posix(relative(PROJECT_ROOT, resolve(PROJECT_ROOT, dirname(sourceRel), linkRel)));

const git = (args: readonly string[]): string =>
  execFileSync('git', [...args], { cwd: PROJECT_ROOT, encoding: 'utf-8' });

/** Caminhos rastreados pelo git — a resposta a "está no repositório", independente deste disco. */
const trackedPaths = (): ReadonlySet<string> =>
  new Set(git(['ls-files']).split('\n').filter(Boolean));

/**
 * `true` se o caminho foi DELIBERADAMENTE excluído do repositório (entrada de `.gitignore`).
 *
 * ⚠️ Um padrão só-diretório do `.gitignore` (`handbook/guidelines/`, com barra final) só casa no
 * `check-ignore` quando o alvo TAMBÉM traz a barra — ou quando o diretório existe neste disco. Mas
 * `resolveFromSource` passa por `path.resolve`, que remove a barra final: o alvo chega aqui como
 * `handbook/guidelines`, e num clone limpo (CI, ou máquina sem o material local-only) o diretório
 * não existe, então a forma sem barra NÃO casa e o local-only virava falso "link morto". Por isso
 * tentamos as duas formas — a barra restaura a semântica de diretório do padrão.
 */
const isDeliberatelyIgnored = (rel: string): boolean => {
  const clean = rel.replace(/^\.\//, '').replace(/\/$/, '');
  const isIgnored = (candidate: string): boolean => {
    try {
      git(['check-ignore', '--quiet', '--', candidate]);
      return true;
    } catch {
      return false;
    }
  };
  return [clean, `${clean}/`].some(isIgnored);
};

describe('CLAUDE-MD-LINKS — a doc canônica não aponta para o vazio', () => {
  it('todo caminho relativo citado está no repositório (ou é local-only declarado)', () => {
    const tracked = trackedPaths();
    const inRepo = (rel: string): boolean => {
      const clean = rel.replace(/^\.\//, '').replace(/\/$/, '');
      if (tracked.has(clean)) return true;
      for (const p of tracked) if (p.startsWith(`${clean}/`)) return true;
      return false;
    };

    const dead: string[] = [];
    for (const source of SOURCES()) {
      const content = readFileSync(join(PROJECT_ROOT, source), 'utf-8');
      for (const link of extractLinks(content)) {
        const target = resolveFromSource(source, link);
        if (!inRepo(target) && !isDeliberatelyIgnored(target)) dead.push(`${source} → ${link}`);
      }
    }

    assert.deepEqual(
      dead,
      [],
      'doc canônica cita caminhos que não existem (arquivo → link):\n' + dead.join('\n'),
    );
  });

  it('as rules estão no escopo (guarda contra glob que esvaziou)', () => {
    const rules = SOURCES().filter((s) => s.startsWith('.claude/rules/'));
    assert.ok(rules.length > 0, 'nenhuma rule no escopo: o glob `.claude/rules/*.md` casa nada');
    assert.ok(
      SOURCES().includes('CLAUDE.md'),
      'o CLAUDE.md saiu do escopo — o ADR-0057 §3 o exige verificado',
    );
  });

  it('há links a verificar (guarda contra regex que casa nada)', () => {
    const total = SOURCES().reduce(
      (n, s) => n + extractLinks(readFileSync(join(PROJECT_ROOT, s), 'utf-8')).length,
      0,
    );
    assert.ok(
      total > 0,
      'nenhum link relativo encontrado: a regex ou a convenção do arquivo mudou',
    );
  });

  it('extrai `./` e `../`, e a âncora não vira parte do caminho', () => {
    assert.deepEqual(extractLinks('[a](./x.md) [b](../../y.md)'), ['../../y.md', './x.md']);
    assert.deepEqual(extractLinks('[c](./z.md#uma-secao)'), ['./z.md']);
    assert.deepEqual(extractLinks('[d](#secao) [e](https://exemplo.dev/x)'), []);
  });

  it('resolve o caminho a partir de quem cita, não da raiz', () => {
    assert.equal(
      resolveFromSource('.claude/rules/auth-module.md', '../../handbook/architecture/adr/0024.md'),
      'handbook/architecture/adr/0024.md',
    );
    assert.equal(
      resolveFromSource('CLAUDE.md', './handbook/CHANGELOG.md'),
      'handbook/CHANGELOG.md',
    );
  });

  it('o escape de local-only não cega o gate', () => {
    assert.equal(
      isDeliberatelyIgnored('./caminho/que/nunca/existiu'),
      false,
      'check-ignore aceitou um caminho arbitrário — o escape virou anistia geral',
    );
    assert.equal(
      isDeliberatelyIgnored('./handbook/guidelines/'),
      true,
      'handbook/guidelines/ deixou de ser local-only: ou saiu do .gitignore, ou o CLAUDE.md precisa parar de tratá-lo como não-versionado',
    );
  });
});
