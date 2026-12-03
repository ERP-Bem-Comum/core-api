import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { FIN_OUTBOX_AGGREGATE_TYPES } from '#src/modules/financial/adapters/persistence/schemas/mysql.ts';
import { PROJECT_ROOT } from '../support/source-scan.ts';

const MIGRATIONS_DIR = 'src/modules/financial/adapters/persistence/migrations/mysql';

/** Constraints cobertas: a da tabela e a da DLQ. Ambas devem aceitar tudo que o código emite. */
const CONSTRAINTS = ['fin_outbox_aggregate_type_chk', 'fin_outbox_dl_aggregate_type_chk'] as const;

/**
 * `.sql` de migration do financial, em ordem — a última definição de cada CHECK é a vigente.
 *
 * Pergunta ao GIT, não ao disco (`.claude/rules/testing.md`): migration é conteúdo versionado, e um
 * `.sql` não commitado não roda em ambiente nenhum. Ler do disco daria verde na máquina de quem
 * escreveu e vermelho no runner — ou pior, o contrário.
 */
const migrationFiles = (): readonly string[] =>
  execFileSync('git', ['ls-files', MIGRATIONS_DIR], { encoding: 'utf8', cwd: PROJECT_ROOT })
    .split('\n')
    .filter((f) => f.endsWith('.sql'))
    .sort();

/**
 * Valores aceitos pela definição VIGENTE do CHECK — a última que aparece nas migrations, já que uma
 * migration posterior faz DROP + ADD e substitui a anterior.
 */
const acceptedValues = (constraint: string): readonly string[] => {
  let latest: string[] = [];

  for (const file of migrationFiles()) {
    const sql = readFileSync(join(PROJECT_ROOT, file), 'utf8');
    const pattern = new RegExp(
      `ADD CONSTRAINT \`?${constraint}\`?[\\s\\S]*?IN\\s*\\(([^)]*)\\)`,
      'g',
    );
    for (const match of sql.matchAll(pattern)) {
      const list = match[1] ?? '';
      latest = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '');
    }
  }

  return latest;
};

describe('OUTBOX-AGGREGATE-TYPES-IN-CHECK — o que o código publica, o banco aceita', () => {
  it('há migrations a inspecionar', () => {
    assert.ok(
      migrationFiles().length > 0,
      `nenhum .sql encontrado em ${MIGRATIONS_DIR} — o glob quebrou`,
    );
  });

  it('a fonte única não está vazia', () => {
    assert.ok(FIN_OUTBOX_AGGREGATE_TYPES.length > 0);
  });

  for (const constraint of CONSTRAINTS) {
    describe(constraint, () => {
      it('a constraint foi encontrada nas migrations', () => {
        assert.ok(
          acceptedValues(constraint).length > 0,
          `nenhuma definição de ${constraint} casada — regex desatualizada com o DDL do drizzle-kit?`,
        );
      });

      it('aceita todo agregado que o código emite', () => {
        const accepted = acceptedValues(constraint);
        const missing = FIN_OUTBOX_AGGREGATE_TYPES.filter((t) => !accepted.includes(t));

        assert.deepEqual(
          missing,
          [],
          `Agregado(s) que o código publica e o banco RECUSA em ${constraint}: ${missing.join(', ')}.\n` +
            `  aceitos hoje: ${accepted.join(', ')}\n` +
            'Rode `pnpm run db:generate:financial` — a constraint vive no banco, e sem a migration ' +
            'o INSERT reverte a transação inteira em runtime.',
        );
      });
    });
  }
});
