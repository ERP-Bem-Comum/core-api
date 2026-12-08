import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import { createInMemoryVanStorage } from '#src/modules/financial/adapters/van/van-storage.in-memory.ts';

describe('VanStorage (fake) — escrita', () => {
  it('a remessa vai para o prefixo de saída, e a chave devolvida diz onde caiu', async () => {
    const storage = createInMemoryVanStorage();
    const r = await storage.putRemittance('PAG_X.REM', 'conteudo');

    assert.ok(isOk(r));
    assert.equal(r.value, 'saida/PAG_X.REM');
  });

  it('o sandbox é outro prefixo, não outro nome no mesmo lugar', async () => {
    const storage = createInMemoryVanStorage();
    const r = await storage.putSandbox('PAG_X.REM', 'conteudo');

    assert.ok(isOk(r));
    assert.equal(r.value, 'sandbox/PAG_X.REM');
  });

  it('recusa nome com barra ou vazio, em vez de criar chave em prefixo alheio', async () => {
    const storage = createInMemoryVanStorage();

    for (const bad of ['', 'sub/PAG_X.REM']) {
      const r = await storage.putRemittance(bad, 'x');
      assert.ok(isErr(r));
      assert.equal(r.error, 'van-storage-invalid-file-name');
    }
  });
});

describe('VanStorage (fake) — leitura', () => {
  it('lista o que o agente depositou em retorno e status, separadamente', async () => {
    const storage = createInMemoryVanStorage();
    storage.seed('retorno/PAG_1.RET', 'ret');
    storage.seed('status/PAG_1.REM.json', '{}');
    storage.seed('saida/PAG_2.REM', 'rem');

    const returns = await storage.listReturns();
    const status = await storage.listStatus();

    assert.ok(isOk(returns) && isOk(status));
    assert.deepEqual(returns.value, ['retorno/PAG_1.RET']);
    assert.deepEqual(status.value, ['status/PAG_1.REM.json']);
  });

  it('devolve o conteúdo por chave', async () => {
    const storage = createInMemoryVanStorage();
    storage.seed('status/X.json', '{"situacao":"transmitido"}');

    const r = await storage.getText('status/X.json');
    assert.ok(isOk(r));
    assert.equal(r.value, '{"situacao":"transmitido"}');
  });

  it('chave ausente é not-found, não indisponibilidade', async () => {
    const storage = createInMemoryVanStorage();
    const r = await storage.getText('status/nao-existe.json');

    assert.ok(isErr(r));
    assert.equal(r.error, 'van-storage-object-not-found');
  });
});

describe('VanStorage (fake) — o que ele deliberadamente NÃO faz', () => {
  it('não move a remessa de saída para processados sozinho', async () => {
    const storage = createInMemoryVanStorage();
    await storage.putRemittance('PAG_X.REM', 'conteudo');

    const aindaNaSaida = await storage.getText('saida/PAG_X.REM');
    assert.ok(isOk(aindaNaSaida));

    const emProcessados = await storage.getText('processados/PAG_X.REM');
    assert.ok(isErr(emProcessados));
  });
});
