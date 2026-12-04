import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const HERE = import.meta.dirname;
const PROJECT_ROOT = resolve(HERE, '..', '..');
const SCHEMA = join(PROJECT_ROOT, 'src/modules/partners/adapters/persistence/schemas/mysql.ts');

type Table = Readonly<{ name: string; block: string }>;

/** Fatia o arquivo de schema em blocos, um por `mysqlTable('nome', …)`. */
const tables = (): readonly Table[] => {
  const src = readFileSync(SCHEMA, 'utf-8');
  const starts: { name: string; at: number }[] = [];
  for (const m of src.matchAll(/mysqlTable\(\s*'([a-z_]+)'/g)) {
    const name = m[1];
    if (name !== undefined && m.index !== undefined) starts.push({ name, at: m.index });
  }
  return starts.map((s, i) => ({
    name: s.name,
    block: src.slice(s.at, i + 1 < starts.length ? starts[i + 1]?.at : undefined),
  }));
};

const hasActiveColumn = (block: string): boolean => /\bboolean\('active'\)/.test(block);
const hasDeactivatedAt = (block: string): boolean => block.includes("'deactivated_at'");
const hasCoherenceCheck = (block: string): boolean =>
  block.includes('check(') && /=\s*FALSE\)\s*=\s*\(.*IS NOT NULL/s.test(block);

describe('PARTNERS-SOFT-DELETE — active e deactivated_at não podem divergir', () => {
  it('toda tabela com `active` declara `deactivated_at`', () => {
    const offenders = tables()
      .filter((t) => hasActiveColumn(t.block) && !hasDeactivatedAt(t.block))
      .map((t) => t.name);
    assert.deepEqual(
      offenders,
      [],
      'Tabela com soft-delete sem a coluna de data — o fato do desligamento se perde (ADR-0035): ' +
        offenders.join(', '),
    );
  });

  it('toda tabela com `active` declara o CHECK de coerência', () => {
    const offenders = tables()
      .filter((t) => hasActiveColumn(t.block) && !hasCoherenceCheck(t.block))
      .map((t) => t.name);
    assert.deepEqual(
      offenders,
      [],
      'Tabela com soft-delete sem CHECK `(active = FALSE) = (deactivated_at IS NOT NULL)` — ' +
        'a linha pode ficar inativa sem data (ADR-0035): ' +
        offenders.join(', '),
    );
  });

  it('a varredura enxerga as tabelas e as que têm soft-delete', () => {
    const all = tables();
    const withSoftDelete = all.filter((t) => hasActiveColumn(t.block));
    assert.ok(all.length > 5, `esperado 5+ tabelas, encontrado ${all.length}`);
    assert.ok(
      withSoftDelete.length > 0,
      'nenhuma tabela com `active` encontrada — o parser provavelmente parou de casar',
    );
  });
});
