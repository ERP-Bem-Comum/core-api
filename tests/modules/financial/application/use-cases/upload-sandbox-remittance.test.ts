import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isOk } from '#src/shared/index.ts';
import { uploadSandboxRemittance } from '#src/modules/financial/application/use-cases/upload-sandbox-remittance.ts';
import { createBradescoMultipagTranslator } from '#src/modules/financial/adapters/cnab/bradesco-multipag-translator.ts';
import { createInMemoryVanStorage } from '#src/modules/financial/adapters/van/van-storage.in-memory.ts';

const AT = new Date('2026-08-26T13:45:07Z');

const build = () => {
  const storage = createInMemoryVanStorage();
  const run = uploadSandboxRemittance({
    translator: createBradescoMultipagTranslator(),
    putSandbox: storage.putSandbox,
    now: () => AT,
  });
  return { storage, run };
};

describe('exercício da VAN — sobe .REM fictício em sandbox/', () => {
  it('gera arquivo aceito pelo emissor real e grava sob o prefixo de exercício', async () => {
    const { run } = build();

    const result = await run();

    assert.ok(isOk(result), `emissor recusou o arquivo de exercicio: ${JSON.stringify(result)}`);
    assert.ok(
      result.value.key.startsWith('sandbox/'),
      `gravou fora de sandbox/: ${result.value.key}`,
    );
    assert.ok(result.value.lineCount > 0);
    assert.equal(result.value.batchCount, 1);
    assert.equal(result.value.totalCents, 12_345);
  });

  it('nomeia o arquivo com o convênio mascarado e o NSA fixo', async () => {
    const { run } = build();

    const result = await run();

    assert.ok(isOk(result));
    assert.ok(
      result.value.fileName.startsWith('PAG_000000.'),
      `convenio inesperado: ${result.value.fileName}`,
    );
    assert.ok(result.value.fileName.endsWith('_999999.REM'), result.value.fileName);
  });

  it('o conteúdo GRAVADO é ASCII imprimível — o emissor recusa o resto, sem apontar o campo', async () => {
    const { storage, run } = build();

    const result = await run();
    assert.ok(isOk(result));

    const stored = await storage.getText(result.value.key);
    assert.ok(
      isOk(stored),
      'o arquivo nao foi encontrado no prefixo em que a gravacao disse gravar',
    );

    const offending = stored.value.match(/[^\x20-\x7E\r\n]/gu) ?? [];
    assert.deepEqual(offending, [], `caracteres fora de ASCII: ${offending.join(',')}`);

    assert.ok(stored.value.endsWith('\r\n'), 'o ultimo registro nao termina em CRLF');
  });
});
