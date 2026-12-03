import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';

import { PROJECT_ROOT, filesUsing } from '../support/source-scan.ts';

const SIGNAL_USE = /new AbortController\(|process\.(once|on)\(['"]SIG/;
const SELF_SCHEDULING = /\bsetInterval\(/;

const matching = (rel: string, re: RegExp): readonly string[] =>
  filesUsing(join(PROJECT_ROOT, rel), re, { ext: '.ts' });

describe('JOBS-ONESHOT — job não vira worker por acidente', () => {
  it('nenhum job instala listener de sinal ou AbortController', () => {
    const offenders = matching('src/jobs', SIGNAL_USE);
    assert.deepEqual(
      offenders,
      [],
      'Job com shutdown cooperativo troca a garantia de rollback+idempotência por fechar bonito ' +
        '(ADR-0041):\n' +
        offenders.join('\n'),
    );
  });

  it('nenhum job se auto-agenda com setInterval', () => {
    const offenders = matching('src/jobs', SELF_SCHEDULING);
    assert.deepEqual(
      offenders,
      [],
      'Job que faz o próprio loop é um worker sem supervisão, restart policy nem healthcheck ' +
        '— o agendamento é externo (cron):\n' +
        offenders.join('\n'),
    );
  });
});

describe('JOBS-ONESHOT — worker contínuo mantém o shutdown cooperativo', () => {
  it('os entrypoints de worker instalam AbortController/sinal', () => {
    const withShutdown = [
      ...matching('src/workers', SIGNAL_USE),
      ...matching('src/modules', SIGNAL_USE),
    ];
    assert.ok(
      withShutdown.length > 0,
      'nenhum worker instala shutdown cooperativo — o loop deixaria de encerrar em SIGTERM',
    );
  });
});
