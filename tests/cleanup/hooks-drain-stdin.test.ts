import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PROJECT_ROOT } from '../support/source-scan.ts';

/**
 * Acima do buffer do pipe, de propósito: 64 KB é o tamanho em Linux e macOS, e o defeito só é
 * determinístico quando a escrita não cabe nele de uma vez.
 */
const PAYLOAD_BYTES = 128 * 1024;

/**
 * Hooks versionados que leem o stdin — perguntando ao git, não ao disco (rule `testing.md`):
 * arquivo não versionado existe só na máquina de quem escreve, e gate cuja resposta depende de
 * onde roda não verifica nada.
 *
 * Os hooks são Perl: lê o stdin quem chama `read_payload()` (de `lib/hook.pl`) ou lê `<STDIN>`
 * direto. `lib/` fica de fora — é biblioteca carregada por `require`, não hook executável.
 */
const hooksThatReadStdin = (): readonly string[] =>
  execFileSync('git', ['ls-files', '.claude/hooks', '.githooks'], {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((p) => p !== '' && !p.startsWith('.claude/hooks/lib/'))
    .filter((p) => {
      const src = readFileSync(join(PROJECT_ROOT, p), 'utf8');
      return src
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('#'))
        .some((line) => /\bread_payload\(\)|<STDIN>/.test(line));
    })
    .sort();

describe('HOOKS-STDIN — nenhum hook deixa quem escreve o payload pendurado', () => {
  const hooks = hooksThatReadStdin();

  it('a varredura encontra hooks (guarda contra verde por vacuidade)', () => {
    assert.ok(
      hooks.length > 0,
      '`git ls-files` não devolveu hook algum que leia stdin — sem isso os casos abaixo não ' +
        'exercitam nada e passam em silêncio.',
    );
  });

  const SCENARIOS: readonly Readonly<{ name: string; dir: () => string }>[] = [
    {
      name: 'projeto vazio (o hook sai por falta do arquivo que lê)',
      dir: () => mkdtempSync(join(tmpdir(), 'hook-stdin-')),
    },
    {
      name: 'projeto inexistente (o hook sai porque o `cd` falha)',
      dir: () => join(tmpdir(), `hook-stdin-ausente-${String(process.hrtime.bigint())}`),
    },
  ];

  for (const hook of hooks) {
    for (const scenario of SCENARIOS) {
      it(`${hook} drena o stdin — ${scenario.name}`, () => {
        const payload = JSON.stringify({
          session_id: 'S1',
          hook_event_name: 'PostCompact',
          pad: 'x'.repeat(PAYLOAD_BYTES),
        });

        assert.doesNotThrow(
          () =>
            execFileSync('perl', [join(PROJECT_ROOT, hook)], {
              input: payload,
              encoding: 'utf8',
              env: { ...process.env, CLAUDE_PROJECT_DIR: scenario.dir() },
              stdio: ['pipe', 'pipe', 'ignore'],
            }),
          `EPIPE ao escrever ${String(Math.round(payload.length / 1024))} KB no stdin de ${hook}: ` +
            'ele sai antes de consumir o payload. Mover a leitura (`read_payload()`) para ' +
            'ANTES do primeiro `exit` — inclusive antes do `chdir`, que também pode falhar e sair.',
        );
      });
    }
  }
});
