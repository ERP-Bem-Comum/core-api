import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PROJECT_DIR = path.resolve(import.meta.dirname, '../..');
const CLI = path.join(PROJECT_DIR, '.claude/skills/cnab240-bradesco/scripts/query-domain.pl');
const CACHE_DIR = mkdtempSync(path.join(tmpdir(), 'cnab-domain-table-'));
const CACHE_FILE = path.join(CACHE_DIR, 'domain-table.tsv');

type CliResult = Readonly<{ status: number | null; output: Record<string, unknown> }>;

const query = (...args: readonly string[]): CliResult => {
  const result = spawnSync('perl', [CLI, ...args], {
    encoding: 'utf8',
    env: { ...process.env, CNAB_DOMAIN_TABLE_CACHE: CACHE_FILE },
  });
  return { status: result.status, output: JSON.parse(result.stdout) as Record<string, unknown> };
};

const validityOn = (type: string, domain: string, asOf: string): unknown =>
  query(type, domain, '--as-of', asOf).output['validity'];

before(() => {
  assert.equal(query('--rebuild', '--meta').status, 0);
});

after(() => {
  rmSync(CACHE_DIR, { recursive: true, force: true });
});

describe('query-domain.pl — consulta de um domínio', () => {
  it('devolve descrição, vigência e início em produção de um domínio vigente', () => {
    assert.deepEqual(query('CanPgto', '4', '--as-of', '2026-08-25'), {
      status: 0,
      output: { description: 'Pix', validity: 'active', production_start: '2023-07-01' },
    });
  });

  it('ignora a caixa do tipo', () => {
    assert.deepEqual(
      query('canpgto', '4', '--as-of', '2026-08-25'),
      query('CANPGTO', '4', '--as-of', '2026-08-25'),
    );
  });

  it('--full devolve a linha inteira da planilha com a vigência', () => {
    const { output } = query('FinlddIF', '2', '--full', '--as-of', '2026-08-25');
    assert.equal(output['production_end'], '2011-03-01');
    assert.equal(output['homologation_start'], '2003-07-07');
    assert.equal(output['validity'], 'expired');
  });

  it('domínio inexistente sai com erro nomeado e os domínios existentes do tipo', () => {
    const { status, output } = query('CanPgto', '999');
    assert.equal(status, 1);
    assert.equal(output['error'], 'domain-not-found');
    assert.ok(Array.isArray(output['existing']) && output['existing'].includes('4'));
  });

  it('tipo inexistente é distinguido de domínio inexistente', () => {
    assert.deepEqual(query('NaoExiste', '1'), {
      status: 1,
      output: { error: 'type-not-found', type: 'NaoExiste' },
    });
  });

  it('data de referência fora do formato aaaa-mm-dd é recusada', () => {
    assert.equal(query('CanPgto', '4', '--as-of', '25/08/2026').output['error'], 'invalid-date');
  });
});

describe('query-domain.pl — vigência pelas datas de produção, com bordas fechadas', () => {
  it('o último dia em produção ainda é vigente', () => {
    assert.equal(validityOn('FinlddIF', '2', '2011-03-01'), 'active');
  });

  it('o dia seguinte ao fim em produção é extinto', () => {
    assert.equal(validityOn('FinlddIF', '2', '2011-03-02'), 'expired');
  });

  it('o primeiro dia em produção já é vigente', () => {
    assert.equal(validityOn('FinlddTES', '254', '2026-10-24'), 'active');
  });

  it('a véspera do início em produção é futuro', () => {
    assert.equal(validityOn('FinlddTES', '254', '2026-10-23'), 'future');
  });

  it('sem fim em produção, o domínio nunca expira', () => {
    assert.equal(validityOn('FinlddIF', '6', '2999-12-31'), 'active');
  });

  it('o fim da homologação não muda o veredito', () => {
    assert.equal(validityOn('FinlddIF', '2', '2011-02-25'), 'active');
  });
});

describe('query-domain.pl — listagem, busca e proveniência', () => {
  it('a listagem do tipo esconde os não vigentes, e --all mostra todos', () => {
    const active = query('FinlddIF', '--as-of', '2026-08-25').output;
    const all = query('FinlddIF', '--all', '--as-of', '2026-08-25').output;
    assert.ok((active['shown'] as number) < (active['total'] as number));
    assert.equal(all['shown'], active['total']);
  });

  it('a busca ignora acento e caixa', () => {
    const { output } = query('--search', 'NEGOCIACAO', '--limit', '50');
    const hits = output['hits'] as readonly { readonly description: string }[];
    assert.ok(hits.length > 0);
    assert.ok(hits.every((hit) => hit.description.toLowerCase().includes('negociação')));
  });

  it('--limit corta a busca', () => {
    assert.equal(query('--search', 'pagamento', '--limit', '3').output['count'], 3);
  });

  it('--types filtra os tipos pelo nome', () => {
    const types = query('--types', 'pgto').output['types'] as readonly string[];
    assert.ok(types.includes('CanPgto:9'));
    assert.ok(types.every((type) => type.toLowerCase().includes('pgto')));
  });

  it('--meta cita o arquivo de origem e o total de linhas', () => {
    const { output } = query('--meta');
    assert.equal(output['source_file'], 'tabela_de_dominio_20260724.xls');
    assert.equal(output['rows'], '9474');
  });
});
