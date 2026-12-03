import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve } from 'node:path';

import {
  scanHandbook,
  loadRedirects,
  HISTORICAL_PREFIXES,
  repoPaths,
} from '../../scripts/handbook/link-scan.ts';

const PROJECT_ROOT = resolve(import.meta.dirname, '..', '..');

const scan = () => scanHandbook(PROJECT_ROOT, { redirects: loadRedirects(PROJECT_ROOT) });

describe('HANDBOOK-LINKS — nenhum link autoral aponta para o vazio', () => {
  it('zero links não endereçados', () => {
    const dead = (scan().get('unaddressed') ?? []).map((l) => `${l.from} → ${l.raw}`).sort();
    assert.deepEqual(
      dead,
      [],
      'link do handbook sem destino, sem redirect e sem lápide.\n\n' +
        'Quatro saídas, nesta ordem de preferência:\n' +
        '  1. corrigir o link, se o documento que o contém for editável;\n' +
        '  2. `handbook/redirects.json` com `to` apontando para o destino real;\n' +
        '  3. o mesmo arquivo com `to: null` + `reason`, se o documento morreu de vez;\n' +
        '  4. se for aparato expurgado, HISTORICAL_PREFIXES em scripts/handbook/link-scan.ts.\n\n' +
        'Editar ADR aceito NÃO é saída (CLAUDE.md §Anti-padrões #3).\n\n' +
        dead.join('\n'),
    );
  });

  it('a varredura enxerga o handbook (guarda contra verde por vacuidade)', () => {
    const live = (scan().get('live') ?? []).length;
    assert.ok(live > 500, `só ${live} links vivos: o glob quebrou e a asserção acima é vazia`);
  });
});

describe('HANDBOOK-LINKS — a allowlist histórica não cresce em silêncio', () => {
  it('a lista está pinada', () => {
    assert.deepEqual(HISTORICAL_PREFIXES, [
      '.claude/.pipeline/',
      '.claude/.planning/',
      '.claude/skills/pipeline-maestro/',
      '.claude/skills/speckit-',
      '.specify/',
      'scripts/pipeline/',
      'AGENTS.md',
      'ERP-CONTRACTS/',
    ]);
  });

  it('todo prefixo protegido está mesmo ausente do repositório', () => {
    const repo = repoPaths(PROJECT_ROOT, [...HISTORICAL_PREFIXES]);
    const alive = HISTORICAL_PREFIXES.filter((p) => repo.isTracked(p)).sort();
    assert.deepEqual(
      alive,
      [],
      'prefixo na allowlist histórica existe no repositório — remova a entrada e deixe os links resolverem:\n' +
        alive.join('\n'),
    );
  });

  it('nenhum prefixo é amplo demais a ponto de cobrir material vivo', () => {
    const tooBroad = HISTORICAL_PREFIXES.filter(
      (p) => p === '.claude/' || p === '.claude/skills/' || p === 'scripts/' || p === 'handbook/',
    );
    assert.deepEqual(
      tooBroad,
      [],
      'prefixo largo demais na allowlist — cobriria material vivo:\n' + tooBroad.join('\n'),
    );
  });
});
