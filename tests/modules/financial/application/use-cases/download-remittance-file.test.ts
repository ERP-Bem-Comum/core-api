import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isOk, isErr, err } from '#src/shared/index.ts';
import { downloadRemittanceFile } from '#src/modules/financial/application/use-cases/download-remittance-file.ts';
import { createInMemoryRemittanceRepository } from '#src/modules/financial/adapters/persistence/repos/remittance-repository.in-memory.ts';
import { createInMemoryVanStorage } from '#src/modules/financial/adapters/van/van-storage.in-memory.ts';
import * as CedenteAccountId from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import * as RemittanceId from '#src/modules/financial/domain/remittance/remittance-id.ts';
import { create as createRemittance } from '#src/modules/financial/domain/remittance/remittance.ts';

const FILE = 'PAG_000000.11082026142605_000001.REM';
const CONTENT = '0'.repeat(240) + '\r\n' + '1'.repeat(240);

const fakeHash = (content: string): string => `h:${String(content.length)}:${content.slice(0, 8)}`;

const setup = async (over: Partial<{ content: string; hash: string }> = {}) => {
  const remittances = createInMemoryRemittanceRepository({
    payableStatuses: { 'pay-a': 'Approved' },
  });
  const storage = createInMemoryVanStorage();

  const id = RemittanceId.generate();
  const remittance = createRemittance({
    id,
    cedenteAccountId: CedenteAccountId.generate(),
    nsa: 1,
    fileName: FILE,
    contentHash: over.hash ?? fakeHash(over.content ?? CONTENT),
    payables: [{ payableId: 'pay-a', documentId: 'doc-a', yourNumber: '000001000001' }],
    generatedAt: '2026-08-11T14:26:05Z',
  });
  assert.ok(isOk(remittance));
  await remittances.createAll([remittance.value]);

  return {
    id: String(id),
    storage,
    remittances,
    run: downloadRemittanceFile({
      remittances,
      storage,
      contentHasher: { sha256HexOfText: fakeHash },
    }),
  };
};

describe('downloadRemittanceFile — acha o objeto onde o AGENTE o deixou', () => {
  it('encontra em `saida/`, antes de o agente mover', async () => {
    const s = await setup();
    s.storage.seed(`saida/${FILE}`, CONTENT);

    const r = await s.run(s.id);

    assert.ok(isOk(r));
    assert.equal(r.value.fileName, FILE);
    assert.equal(r.value.key, `saida/${FILE}`);
    assert.equal(new TextDecoder().decode(r.value.bytes), CONTENT);
  });

  it('encontra em `processados/` depois de o agente mover', async () => {
    const s = await setup();
    s.storage.seed(`processados/${FILE}`, CONTENT);

    const r = await s.run(s.id);

    assert.ok(isOk(r));
    assert.equal(r.value.key, `processados/${FILE}`);
  });

  it('encontra em `falhas/`, e a chave diz que o envio não completou', async () => {
    const s = await setup();
    s.storage.seed(`falhas/${FILE}`, CONTENT);

    const r = await s.run(s.id);

    assert.ok(isOk(r));
    assert.equal(r.value.key, `falhas/${FILE}`);
  });

  it('NÃO procura em `sandbox/` — exercício não é evidência', async () => {
    const s = await setup();
    s.storage.seed(`sandbox/${FILE}`, CONTENT);

    const r = await s.run(s.id);

    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-file-not-found');
  });
});

describe('downloadRemittanceFile — a conferência que torna o arquivo evidência', () => {
  it('recusa quando o hash não confere — nada é entregue', async () => {
    const s = await setup();
    s.storage.seed(`saida/${FILE}`, 'OUTRO CONTEÚDO QUALQUER');

    const r = await s.run(s.id);

    assert.ok(isErr(r));
    assert.equal(
      r.error,
      'remittance-file-corrupted',
      'servir assim mesmo entregaria evidência falsa numa conferência de pagamento',
    );
  });

  it('um byte a mais já reprova', async () => {
    const s = await setup();
    s.storage.seed(`saida/${FILE}`, CONTENT + ' ');

    const r = await s.run(s.id);

    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-file-corrupted');
  });
});

describe('downloadRemittanceFile — o que ele recusa antes de tocar o bucket', () => {
  it('id malformado é 400, não consulta ao banco com lixo', async () => {
    const s = await setup();

    const r = await s.run('não-é-uuid');

    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-id-invalid');
  });

  it('remessa inexistente é `remittance-not-found`', async () => {
    const s = await setup();

    const r = await s.run(String(RemittanceId.generate()));

    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-not-found');
  });

  it('objeto ausente em todos os prefixos é `remittance-file-not-found`', async () => {
    const s = await setup();

    const r = await s.run(s.id);

    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-file-not-found');
  });
});

describe('downloadRemittanceFile — distingue expurgo normal de fronteira quebrada', () => {
  it('prefixo desconhecido no bucket vira erro PRÓPRIO, não "não encontrado"', async () => {
    const s = await setup();
    s.storage.seed(`enviados/${FILE}`, CONTENT);

    const r = await s.run(s.id);

    assert.ok(isErr(r));
    assert.equal(
      r.error,
      'remittance-file-prefix-drift',
      'sem isto, o dia em que o ciclo mudar parece expurgo normal',
    );
  });

  it('bucket sem prefixo estranho continua respondendo `remittance-file-not-found`', async () => {
    const s = await setup();
    s.storage.seed(`processados/OUTRA.REM`, CONTENT);
    s.storage.seed(`status/OUTRA.REM.json`, '{}');

    const r = await s.run(s.id);

    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-file-not-found');
  });

  it('objeto em `sandbox/` não é achado nem acusado como prefixo estranho', async () => {
    const s = await setup();
    s.storage.seed(`sandbox/${FILE}`, CONTENT);

    const r = await s.run(s.id);

    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-file-not-found');
  });

  it('o caminho feliz não é afetado pela detecção', async () => {
    const s = await setup();
    s.storage.seed(`saida/${FILE}`, CONTENT);
    s.storage.seed(`enviados/${FILE}`, 'ISCA — não deve ser lida');

    const r = await s.run(s.id);

    assert.ok(r.ok, 'achou no prefixo do contrato: a detecção nem roda');
    assert.equal(r.value.key, `saida/${FILE}`);
  });

  it('bucket indisponível NUNCA vira "prefixo mudou"', async () => {
    const s = await setup();
    const storage = {
      ...s.storage,
      findRemittance: async () => Promise.resolve(err('van-storage-unavailable' as const)),
    };

    const r = await downloadRemittanceFile({
      remittances: s.remittances,
      storage,
      contentHasher: { sha256HexOfText: fakeHash },
    })(s.id);

    assert.ok(isErr(r));
    assert.equal(r.error, 'van-storage-unavailable');
  });
});
