import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';

import { PROJECT_ROOT, isCommentLine, readSource, walkFiles } from '../support/source-scan.ts';

const SINGLE_WRITER = 'src/shared/observability/event-log.ts';
const REGISTRY = 'tests/cleanup/event-log-direct-writers.txt';
const DIRECT_STDERR_WRITE = /\bstderr\b|\bconsole\.(?:error|warn|log|info|debug)\(/;

const writesToStderr = (source: string): boolean =>
  source.split('\n').some((line) => !isCommentLine(line) && DIRECT_STDERR_WRITE.test(line));

const directWriters = walkFiles(join(PROJECT_ROOT, 'src'), { ext: '.ts' })
  .filter((file) => file !== SINGLE_WRITER && writesToStderr(readSource(file)))
  .toSorted();

const registered = readSource(REGISTRY)
  .split('\n')
  .filter((line) => line.trim() !== '');

describe('EVENT-LOG-SINGLE-WRITER — o log sai por um escritor só', () => {
  it('só os arquivos do registro ainda escrevem direto no stderr', () => {
    assert.deepEqual(
      directWriters,
      registered,
      'Arquivo novo escrevendo direto no stderr: use recordEvent ou recordFailure, de ' +
        `${SINGLE_WRITER}. Arquivo migrado: apague a linha dele em ${REGISTRY}. O registro só encolhe.`,
    );
  });

  it('o registro está ordenado e sem repetição', () => {
    assert.deepEqual(registered, [...new Set(registered)].toSorted());
  });

  it('o escritor único é quem escreve no stderr (guarda contra vacuidade)', () => {
    assert.equal(writesToStderr(readSource(SINGLE_WRITER)), true);
  });

  it('contraprova: o detector acusa a escrita e ignora a menção em comentário', () => {
    assert.equal(writesToStderr('process.stderr.write(line);'), true);
    assert.equal(writesToStderr('  process.stderr.write(`${tag}falhou\\n`);'), true);
    assert.equal(writesToStderr(' * antes escrevia com process.stderr.write(linha)'), false);
    assert.equal(writesToStderr('recordEvent({ level: "info" });'), false);
    assert.equal(writesToStderr("import { stderr } from 'node:process';"), true);
    assert.equal(writesToStderr('const { stderr } = process;'), true);
    assert.equal(writesToStderr('console.error("falhou");'), true);
    assert.equal(writesToStderr('process.stdout.write(csv);'), false);
  });
});
