import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { PROJECT_ROOT, filesUsing, readSource, walkFiles } from '../support/source-scan.ts';

/** Prefixo canônico de cada módulo que tem schema próprio. */
const MODULE_PREFIX: Readonly<Record<string, string>> = {
  auth: 'auth_',
  'budget-plans': 'bgp_',
  contracts: 'ctr_',
  financial: 'fin_',
  partners: 'par_',
  programs: 'prg_',
};

/**
 * 🔒 Allowlist PINADA — tabelas sem o prefixo do módulo que as declara. Cada uma exige exceção
 * registrada em ADR; o pin por deepEqual impede a lista de crescer em silêncio.
 */
const CROSS_MODULE_TABLES: readonly string[] = ['eventos_processados'];

const TABLE_DECL = /mysqlTable\(\s*'([a-z_0-9]+)'/g;

/**
 * Tabelas declaradas em `src/shared/persistence/schemas/` — fora de qualquer módulo.
 *
 * Varre o disco, e não o git, de propósito: aqui não se decide "este caminho existe" (o caso que
 * a rule de gate estrutural endereça, de alvo deliberadamente gitignored), e sim se enumera fonte
 * para ler o conteúdo. Um gate que consultasse `git ls-files` reprovaria schema recém-escrito e
 * ainda não commitado — exatamente o momento em que ele precisa avisar.
 */
const sharedDeclaredTables = (): readonly string[] => {
  const dir = join(PROJECT_ROOT, 'src/shared/persistence/schemas');
  if (!existsSync(dir)) return [];
  return walkFiles(dir, { ext: '.ts' }).flatMap((rel) =>
    [...readSource(rel).matchAll(TABLE_DECL)].map((m) => m[1] ?? '').filter((t) => t !== ''),
  );
};

const declaredTables = (moduleName: string): readonly string[] => {
  const schema = join(
    PROJECT_ROOT,
    'src/modules',
    moduleName,
    'adapters/persistence/schemas/mysql.ts',
  );
  if (!existsSync(schema)) return [];
  const rel = schema.slice(PROJECT_ROOT.length + 1);
  return [...readSource(rel).matchAll(TABLE_DECL)].map((m) => m[1] ?? '').filter((t) => t !== '');
};

describe('TABLE-PREFIX — o prefixo é a única fronteira física entre módulos', () => {
  for (const [moduleName, prefix] of Object.entries(MODULE_PREFIX)) {
    it(`${moduleName} só declara tabelas ${prefix}*`, () => {
      const offenders = declaredTables(moduleName)
        .filter((t) => !t.startsWith(prefix))
        .filter((t) => !CROSS_MODULE_TABLES.includes(t))
        .sort();
      assert.deepEqual(
        offenders,
        [],
        `Tabela sem o prefixo "${prefix}" declarada em ${moduleName} — dois módulos passam a ` +
          `reivindicar a mesma tabela e o "único escritor por database" deixa de valer (ADR-0014): ` +
          offenders.join(', '),
      );
    });
  }

  it('nenhum módulo declara tabela com o prefixo de OUTRO módulo', () => {
    const offenders: string[] = [];
    for (const [moduleName, prefix] of Object.entries(MODULE_PREFIX)) {
      const alheios = Object.entries(MODULE_PREFIX).filter(([m]) => m !== moduleName);
      for (const table of declaredTables(moduleName)) {
        const dono = alheios.find(([, p]) => table.startsWith(p));
        if (dono !== undefined) offenders.push(`${moduleName} declara ${table} (de ${dono[0]})`);
      }
      void prefix;
    }
    assert.deepEqual(offenders.sort(), [], offenders.join('\n'));
  });

  it('a varredura enxerga tabelas (guarda contra verde por vacuidade)', () => {
    const total = Object.keys(MODULE_PREFIX).reduce((n, m) => n + declaredTables(m).length, 0);
    assert.ok(total > 30, `esperado 30+ tabelas declaradas, encontrado ${total}`);
  });

  it('a allowlist de tabelas cross-módulo está pinada', () => {
    assert.deepEqual([...CROSS_MODULE_TABLES].sort(), ['eventos_processados']);
  });

  it('shared/persistence/schemas só declara tabela da allowlist cross-módulo', () => {
    const offenders = sharedDeclaredTables()
      .filter((t) => !CROSS_MODULE_TABLES.includes(t))
      .sort();
    assert.deepEqual(
      offenders,
      [],
      `Tabela declarada em src/shared/persistence/schemas/ fora da allowlist cross-módulo — ` +
        `"shared" não é escapatória do isolamento por prefixo (ADR-0014): ${offenders.join(', ')}`,
    );
  });

  it('toda tabela da allowlist está declarada em algum schema (sem entrada morta)', () => {
    const declared = new Set([
      ...Object.keys(MODULE_PREFIX).flatMap((m) => declaredTables(m)),
      ...sharedDeclaredTables(),
    ]);
    const dead = CROSS_MODULE_TABLES.filter((t) => !declared.has(t)).sort();
    assert.deepEqual(
      dead,
      [],
      `Allowlist cita tabela que nenhum schema declara: ${dead.join(', ')}`,
    );
  });

  it('todo módulo que escreve na outbox declara a própria, com o seu prefixo', () => {
    const publishers = Object.keys(MODULE_PREFIX).filter((m) =>
      existsSync(join(PROJECT_ROOT, 'src/modules', m))
        ? filesUsing(join(PROJECT_ROOT, 'src/modules', m), 'appendOutboxInTx(').length > 0
        : false,
    );
    const semOutboxPropria = publishers
      .filter((m) => !declaredTables(m).some((t) => t === `${MODULE_PREFIX[m] ?? ''}outbox`))
      .sort();
    assert.deepEqual(
      semOutboxPropria,
      [],
      'Módulo que escreve na outbox sem declarar a sua — estaria publicando na outbox de outro, e ' +
        'o dono do evento deixaria de ser o dono da tabela:\n' +
        semOutboxPropria.join('\n'),
    );
    assert.ok(publishers.length > 0, 'nenhum publisher encontrado — a varredura não vê o append');
  });
});
