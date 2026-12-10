import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  parseEntry,
  sectionFor,
  renderChangelog,
  mergeChangelog,
  readChangelogIfPresent,
  repoUrlFrom,
  type ReleaseEntry,
} from '#scripts/ci/release-notes.ts';

describe('readChangelogIfPresent — lê sem conferir antes se o arquivo existe', () => {
  it('devolve o conteúdo quando o arquivo existe', () => {
    const dir = mkdtempSync(join(tmpdir(), 'release-notes-'));
    try {
      const path = join(dir, 'CHANGELOG.md');
      writeFileSync(path, '## [1.0.0] — 2026-01-01\n', 'utf8');
      assert.equal(readChangelogIfPresent(path), '## [1.0.0] — 2026-01-01\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('devolve string vazia quando o arquivo não existe', () => {
    const dir = mkdtempSync(join(tmpdir(), 'release-notes-'));
    try {
      assert.equal(readChangelogIfPresent(join(dir, 'CHANGELOG.md')), '');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('propaga o erro que não é de arquivo ausente', () => {
    const dir = mkdtempSync(join(tmpdir(), 'release-notes-'));
    try {
      assert.throws(() => readChangelogIfPresent(dir), { code: 'EISDIR' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

function entry(over: Partial<ReleaseEntry> = {}): ReleaseEntry {
  return {
    sha: 'abc1234def',
    pr: 1,
    type: 'chore',
    scope: null,
    description: 'algo',
    breaking: false,
    ...over,
  };
}

describe('parseEntry — as duas estratégias de merge do histórico', () => {
  it('merge commit: o nº do PR vem do assunto e a mensagem vem do corpo', () => {
    const parsed = parseEntry(
      'aaa111',
      'Merge pull request #872 from ERP-Bem-Comum/fix/cnab-p013',
      'fix(cnab): P013 sai da forma do lote',
    );
    assert.deepEqual(parsed, [
      {
        sha: 'aaa111',
        pr: 872,
        type: 'fix',
        scope: 'cnab',
        description: 'P013 sai da forma do lote',
        breaking: false,
      },
    ]);
  });

  it('squash: a mensagem É o assunto, e o "(#N)" do fim não se repete na descrição', () => {
    const [parsed] = parseEntry(
      'bbb222',
      'fix(reports): gráficos sob collaborator:read (#499)',
      '',
    );
    assert.equal(parsed?.pr, 499);
    assert.equal(parsed?.description, 'gráficos sob collaborator:read');
    assert.ok(
      !(parsed?.description ?? '').includes('#499'),
      'o nº vira link no render; mantê-lo no texto o imprimiria duas vezes',
    );
  });

  it('entrega consolidada: acha o cabeçalho convencional mesmo depois de prosa', () => {
    const [parsed] = parseEntry(
      'ccc333',
      'Merge pull request #835 from ERP-Bem-Comum/chore/integra',
      'Entrega consolidada das frentes abertas.\n\nfeat(financial): reserva sob lock',
    );
    assert.equal(parsed?.type, 'feat');
    assert.equal(parsed?.scope, 'financial');
  });

  it('sem nenhuma linha convencional, devolve lista VAZIA em vez de chutar um tipo', () => {
    assert.deepEqual(parseEntry('ddd444', 'Merge branch dev into x', 'Prosa pura, sem tipo.'), []);
  });

  it('reconhece a quebra de contrato tanto por "!" quanto por BREAKING CHANGE no corpo', () => {
    assert.equal(parseEntry('e1', 'feat(financial)!: muda o PATCH (#825)', '')[0]?.breaking, true);
    assert.equal(
      parseEntry(
        'e2',
        'feat(financial): muda o PATCH (#825)',
        'BREAKING CHANGE: dueDate obrigatório',
      )[0]?.breaking,
      true,
    );
  });

  it('entrega consolidada em BULLETS: uma entrada por bullet, não só a primeira', () => {
    const parsed = parseEntry(
      'fff666',
      'Merge pull request #1037 from ERP-Bem-Comum/fix/qa-cycle-findings',
      [
        'Ciclo de QA da borda HTTP: fecha os achados e troca a ferramenta.',
        '',
        '- fix(auth): unicidade de CPF em auth_user',
        '- fix(http): uuidV4 estrito na borda',
        '- feat(api-collections)!: Hurl substitui o Bruno',
      ].join('\n'),
    );
    assert.equal(parsed.length, 3, 'as três bullets viram três entradas');
    assert.deepEqual(
      parsed.map((e) => e.type),
      ['fix', 'fix', 'feat'],
    );
    assert.deepEqual(
      parsed.map((e) => e.breaking),
      [false, false, true],
      'o `!` da terceira bullet não contamina as outras duas, e não se perde',
    );
    assert.ok(
      parsed.every((e) => e.pr === 1037),
      'todas apontam para o PR que as entregou',
    );
  });

  it('merge comum NÃO duplica: o padrão de bullet exige o marcador de lista', () => {
    const parsed = parseEntry(
      'ggg777',
      'Merge pull request #900 from ERP-Bem-Comum/fix/x',
      'fix(auth): corrige o login',
    );
    assert.equal(parsed.length, 1, 'sem bullet, uma linha convencional é UMA entrada');
  });
});

describe('sectionFor — na dúvida, mostra', () => {
  it('quebra de contrato vence o tipo do commit, seja ele qual for', () => {
    for (const type of ['feat', 'fix', 'chore', 'docs', 'test']) {
      assert.equal(
        sectionFor(entry({ type, scope: 'harness', breaking: true })),
        'Alterado',
        `${type} marcado breaking precisa sair em seção visível`,
      );
    }
  });

  it('feat e fix vão para as seções canônicas', () => {
    assert.equal(sectionFor(entry({ type: 'feat' })), 'Adicionado');
    assert.equal(sectionFor(entry({ type: 'fix' })), 'Corrigido');
  });

  it('revert é Alterado: desfaz comportamento publicado, não corrige defeito nem adiciona', () => {
    assert.equal(sectionFor(entry({ type: 'revert', scope: 'financial' })), 'Alterado');
  });

  it('chore em escopo de NEGÓCIO é visível — o tipo diz "interno" e o escopo desmente', () => {
    assert.equal(sectionFor(entry({ type: 'chore', scope: 'financial' })), 'Alterado');
    assert.equal(sectionFor(entry({ type: 'chore', scope: 'auth' })), 'Alterado');
  });

  it('chore em escopo de PROCESSO é interno', () => {
    for (const scope of ['harness', 'handbook', 'ci', 'ts', 'lint', 'deploy', 'pipeline']) {
      assert.equal(sectionFor(entry({ type: 'chore', scope })), 'Interno', scope);
    }
  });

  it('docs e test são internos mesmo em escopo de negócio — não mudam comportamento', () => {
    assert.equal(sectionFor(entry({ type: 'docs', scope: 'financial' })), 'Interno');
    assert.equal(sectionFor(entry({ type: 'test', scope: 'financial' })), 'Interno');
    assert.equal(sectionFor(entry({ type: 'refactor', scope: 'financial' })), 'Interno');
  });

  it('escopo desconhecido e escopo ausente caem do lado visível, nunca em Interno', () => {
    assert.equal(
      sectionFor(entry({ type: 'chore', scope: 'modulo-que-ainda-nao-existe' })),
      'Alterado',
    );
    assert.equal(sectionFor(entry({ type: 'chore', scope: null })), 'Alterado');
    assert.equal(sectionFor(entry({ type: 'tipo-novo-qualquer', scope: null })), 'Alterado');
  });
});

describe('renderChangelog — o documento não esconde o que não soube classificar', () => {
  it('entrada breaking sai UMA vez, na seção de destaque', () => {
    const md = renderChangelog('1.0.0-rc.1', '2026-08-25', [
      entry({
        type: 'feat',
        scope: 'financial',
        description: 'muda o PATCH',
        breaking: true,
        pr: 825,
      }),
    ]);
    const occurrences = md.split('muda o PATCH').length - 1;
    assert.equal(
      occurrences,
      1,
      'repetir na seção temática é ruído onde o leitor precisa de sinal',
    );
    assert.match(md, /### ⚠️ Mudanças incompatíveis/u);
  });

  it('os merges não classificados aparecem NOMEADOS no documento, não só no stderr', () => {
    const md = renderChangelog('1.0.0-rc.1', '2026-08-25', [entry({ type: 'feat' })], {
      skipped: [
        {
          sha: 'b0c63e6f1122',
          subject: 'Merge pull request #835 from ERP-Bem-Comum/chore/integra',
        },
      ],
    });
    assert.match(md, /### Não classificado/u);
    assert.match(md, /b0c63e6f/u);
    assert.match(md, /#835/u);
  });

  it('sem descartes, a seção de não classificados não existe', () => {
    const md = renderChangelog('1.0.0-rc.1', '2026-08-25', [entry({ type: 'feat' })], {
      skipped: [],
    });
    assert.ok(!md.includes('Não classificado'));
  });

  it('o link do PR usa a URL passada, não uma constante do gerador', () => {
    const md = renderChangelog('1.0.0-rc.1', '2026-08-25', [entry({ type: 'feat', pr: 42 })], {
      repoUrl: 'https://github.com/exemplo/outro-repo',
    });
    assert.match(md, /\(\[#42\]\(https:\/\/github\.com\/exemplo\/outro-repo\/pull\/42\)\)/u);
  });

  it('carimba a versão e a data recebidas — a data é a do commit, não a do relógio', () => {
    const md = renderChangelog('1.0.0-rc.1', '2026-08-25', [entry({ type: 'feat' })]);
    assert.match(md, /## \[1\.0\.0-rc\.1\] — 2026-08-25/u);
  });
});

describe('repoUrlFrom — a URL de link sai do manifesto', () => {
  it('descasca a convenção de clone: `git+` na frente e `.git` no fim', () => {
    assert.equal(
      repoUrlFrom('git+https://github.com/ERP-Bem-Comum/core-api.git'),
      'https://github.com/ERP-Bem-Comum/core-api',
    );
  });

  it('deixa intacta a URL que já é navegável', () => {
    assert.equal(
      repoUrlFrom('https://github.com/ERP-Bem-Comum/core-api'),
      'https://github.com/ERP-Bem-Comum/core-api',
    );
  });

  it('cai no fallback quando o manifesto não declara repository', () => {
    for (const ausente of [undefined, null, '', '   ', 42, {}]) {
      assert.equal(repoUrlFrom(ausente), 'https://github.com/ERP-Bem-Comum/core-api');
    }
  });
});

describe('mergeChangelog — a versão nova entra no topo, o histórico fica', () => {
  const header = '# Changelog\n\nTexto do cabeçalho.\n\n';
  const existing = `${header}## [1.0.0-rc.5] — 2026-10-20\n\n### Adicionado\n\n- rc5\n\n## [1.0.0-rc.4] — 2026-10-06\n\n### Corrigido\n\n- rc4\n`;

  it('preserva as seções anteriores, na ordem, abaixo da versão nova', () => {
    const rendered = `${header}## [1.0.0-rc.6] — 2026-10-23\n\n### Adicionado\n\n- rc6\n`;
    const out = mergeChangelog(existing, rendered);
    const versions = [...out.matchAll(/^## \[([^\]]+)\]/gm)].map((m) => m[1]);
    assert.deepEqual(versions, ['1.0.0-rc.6', '1.0.0-rc.5', '1.0.0-rc.4']);
    assert.ok(out.includes('- rc5') && out.includes('- rc4'), 'o conteúdo antigo segue intacto');
  });

  it('regenerar a MESMA versão substitui a seção, sem duplicar (idempotente)', () => {
    const rendered = `${header}## [1.0.0-rc.5] — 2026-10-21\n\n### Adicionado\n\n- rc5 regenerada\n`;
    const out = mergeChangelog(existing, rendered);
    const versions = [...out.matchAll(/^## \[([^\]]+)\]/gm)].map((m) => m[1]);
    assert.deepEqual(versions, ['1.0.0-rc.5', '1.0.0-rc.4']);
    assert.ok(out.includes('- rc5 regenerada'));
    assert.ok(!out.includes('- rc5\n'), 'a seção antiga da mesma versão saiu');
    assert.equal(mergeChangelog(out, rendered), out, 'rodar duas vezes dá o mesmo arquivo');
  });

  it('sem CHANGELOG anterior, devolve só a geração nova', () => {
    const rendered = `${header}## [1.0.0] — 2026-11-01\n\n### Adicionado\n\n- x\n`;
    assert.equal(mergeChangelog('', rendered), rendered);
  });

  it('o cabeçalho é sempre o da geração nova (o antigo não sobrevive)', () => {
    const rendered = `# Changelog\n\nCabeçalho novo.\n\n## [1.0.0-rc.6] — 2026-10-23\n\n- rc6\n`;
    const out = mergeChangelog(existing, rendered);
    assert.ok(out.startsWith('# Changelog\n\nCabeçalho novo.'));
    assert.equal(out.match(/^# Changelog/gm)?.length, 1);
  });
});
