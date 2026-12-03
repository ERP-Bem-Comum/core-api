import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';

import { PROJECT_ROOT, walkFiles, readSource, isCommentLine } from '../support/source-scan.ts';

/** Gate de integração: o arquivo só roda sob a variável de ambiente. */
const INTEGRATION_GATE = /process\.env\[['"]MYSQL_INTEGRATION['"]\]/;

/**
 * Contador de PROCESSO usado para compor chave. Exige a forma de uso (`let <nome> = 0`), não o nome
 * solto — e os sufixos são os que o repositório de fato usa.
 */
const PROCESS_COUNTER = /^\s*let\s+\w*(Seq|Sequence|Counter|Idx|Nth)\s*=\s*0\b/;

/** Limpeza: alguma chamada de `delete(` E algum hook de entrada onde ela caiba. */
const DELETE_CALL = /\.delete\(|\bdelete\(/;
const ENTRY_HOOK = /\bbefore(Each)?\(/;

/**
 * 🔒 Allowlist PINADA — dívida conhecida, com issue aberta e evidência medida.
 *
 * Cada entrada sai daqui quando a issue fechar. O pin por `deepEqual` impede a lista de crescer em
 * silêncio: arquivo novo com o mesmo defeito reprova, e quem o adicionar aqui precisa justificar.
 */
const KNOWN_DEBT: readonly string[] = [];

/** Linhas de código do arquivo — comentário fora. */
const codeLines = (rel: string): readonly string[] =>
  readSource(rel)
    .split('\n')
    .filter((l) => !isCommentLine(l));

const usesInCode = (rel: string, pattern: RegExp): boolean =>
  codeLines(rel).some((l) => pattern.test(l));

/** Testes de integração: gated por MYSQL_INTEGRATION. `cleanup/` são gates, não integração. */
const integrationTests = (): readonly string[] =>
  walkFiles(join(PROJECT_ROOT, 'tests'), { ext: '.test.ts', excludeTopLevel: ['cleanup'] }).filter(
    (f) => usesInCode(f, INTEGRATION_GATE),
  );

const withProcessCounter = (): readonly string[] =>
  integrationTests().filter((f) => usesInCode(f, PROCESS_COUNTER));

const cleansOnEntry = (rel: string): boolean =>
  usesInCode(rel, DELETE_CALL) && usesInCode(rel, ENTRY_HOOK);

describe('INTEGRATION-RERUN-SAFETY — a 2ª execução tem de valer o mesmo que a 1ª', () => {
  it('a varredura enxerga testes de integração (guarda contra verde por vacuidade)', () => {
    assert.ok(
      integrationTests().length > 0,
      'nenhum teste gated por MYSQL_INTEGRATION encontrado — a varredura quebrou',
    );
  });

  it('o padrão de contador ainda casa alguma coisa (guarda contra regex morta)', () => {
    assert.ok(
      withProcessCounter().length > 0,
      'nenhum arquivo casa o padrão de contador de processo — a regex deixou de descrever o repositório',
    );
  });

  it('teste de integração com contador de processo limpa na entrada', () => {
    const offenders = withProcessCounter()
      .filter((f) => !cleansOnEntry(f))
      .filter((f) => !KNOWN_DEBT.includes(f));

    assert.deepEqual(
      offenders,
      [],
      'Contador de processo compondo chave, sem limpeza na entrada. O contador reinicia a cada ' +
        'execução; a suíte roda no MESMO banco, sem recriação entre arquivos. A 2ª execução colide ' +
        'na UNIQUE — e num `save` que é upsert a colisão é SILENCIOSA (vira UPDATE da linha antiga, ' +
        'e o sintoma some para várias asserções adiante).\n' +
        'Saídas: limpar na ENTRADA pelo espaço de chave que o arquivo escreve (molde: ' +
        '`cedente-account-store.contract.ts`), ou derivar a chave de algo único por execução.\n' +
        'Arquivos:\n  ' +
        offenders.join('\n  '),
    );
  });

  it('cada entrada da allowlist ainda existe e ainda viola (allowlist não vira entrada morta)', () => {
    const scanned = new Set(withProcessCounter());
    const stale = KNOWN_DEBT.filter((f) => !scanned.has(f) || cleansOnEntry(f));

    assert.deepEqual(
      stale,
      [],
      'Entrada da allowlist que não descreve mais o repositório — o arquivo foi corrigido, ' +
        'renomeado ou removido. Tire a linha daqui (e feche a issue, se for o caso): allowlist que ' +
        'sobrevive ao defeito passa a esconder o próximo.\n  ' +
        stale.join('\n  '),
    );
  });
});
