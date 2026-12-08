import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import {
  parseVanS3Env,
  describeVanS3ConfigError,
} from '#src/modules/financial/adapters/van/van-s3-config.ts';

const base = { VAN_S3_REGION: 'sa-east-1', VAN_S3_BUCKET: 'bucket-qualquer' };

const parsed = (over: Readonly<Record<string, string>> = {}) => {
  const r = parseVanS3Env({ ...base, ...over });
  assert.ok(isOk(r), `esperava ok, veio ${isErr(r) ? JSON.stringify(r.error) : '?'}`);
  return r.value;
};

describe('VAN_S3_* — configuração própria, separada do S3_* dos documentos', () => {
  it('exige região e bucket', () => {
    const semRegiao = parseVanS3Env({ VAN_S3_BUCKET: base.VAN_S3_BUCKET });
    assert.ok(isErr(semRegiao));
    assert.deepEqual(semRegiao.error, { tag: 'missing-env', field: 'VAN_S3_REGION' });

    const semBucket = parseVanS3Env({ VAN_S3_REGION: base.VAN_S3_REGION });
    assert.ok(isErr(semBucket));
    assert.deepEqual(semBucket.error, { tag: 'missing-env', field: 'VAN_S3_BUCKET' });
  });

  it('sem credencial explícita, delega ao provider chain', () => {
    assert.equal(parsed().credentials, undefined);
  });

  it('aceita credencial estática quando as DUAS vêm juntas', () => {
    const cfg = parsed({ VAN_S3_ACCESS_KEY_ID: 'AK', VAN_S3_SECRET_ACCESS_KEY: 'SK' });
    assert.deepEqual(cfg.credentials, { accessKeyId: 'AK', secretAccessKey: 'SK' });
  });

  it('recusa XOR de credencial', () => {
    assert.ok(isErr(parseVanS3Env({ ...base, VAN_S3_ACCESS_KEY_ID: 'AK' })));
    assert.ok(isErr(parseVanS3Env({ ...base, VAN_S3_SECRET_ACCESS_KEY: 'SK' })));
  });
});

describe('VAN_S3_* — prefixos', () => {
  it('traz os cinco do contrato mais o sandbox, por default', () => {
    assert.deepEqual(parsed().prefixes, {
      outbound: 'saida/',
      processed: 'processados/',
      failed: 'falhas/',
      returns: 'retorno/',
      status: 'status/',
      sandbox: 'sandbox/',
    });
  });

  it('acrescenta a barra final quando ela falta', () => {
    assert.equal(parsed({ VAN_S3_PREFIX_OUTBOUND: 'fila-saida' }).prefixes.outbound, 'fila-saida/');
  });

  it('preserva o prefixo que já vem com barra', () => {
    assert.equal(parsed({ VAN_S3_PREFIX_STATUS: 'st/' }).prefixes.status, 'st/');
  });

  it('recusa prefixo com barra inicial, que geraria chave inválida', () => {
    const r = parseVanS3Env({ ...base, VAN_S3_PREFIX_RETURNS: '/retorno' });
    assert.ok(isErr(r));
    assert.equal(r.error.tag, 'invalid-prefix');
  });
});

describe('VAN_S3_* — endpoint', () => {
  it('sem endpoint, assume AWS e path-style desligado', () => {
    const cfg = parsed();
    assert.equal(cfg.endpoint, undefined);
    assert.equal(cfg.forcePathStyle, false);
  });

  it('endpoint local liga path-style, que é o que MinIO exige', () => {
    assert.equal(parsed({ VAN_S3_ENDPOINT: 'http://localhost:9000' }).forcePathStyle, true);
  });

  it('endpoint remoto não liga path-style', () => {
    assert.equal(parsed({ VAN_S3_ENDPOINT: 'https://s3.exemplo.com' }).forcePathStyle, false);
  });
});

describe('VAN_S3_FORCE_PATH_STYLE — a env sobrescreve a heurística', () => {
  it('liga path-style num endpoint que a heurística não reconhece', () => {
    const cfg = parsed({
      VAN_S3_ENDPOINT: 'http://minio:9000',
      VAN_S3_FORCE_PATH_STYLE: 'true',
    });
    assert.equal(cfg.forcePathStyle, true);
  });

  it('ausente, preserva exatamente o comportamento de hoje', () => {
    assert.equal(parsed({ VAN_S3_ENDPOINT: 'http://minio:9000' }).forcePathStyle, false);
  });

  it('desliga path-style mesmo em endpoint local', () => {
    const cfg = parsed({
      VAN_S3_ENDPOINT: 'http://localhost:9000',
      VAN_S3_FORCE_PATH_STYLE: 'false',
    });
    assert.equal(cfg.forcePathStyle, false);
  });

  it('sem endpoint e sem a env, produção AWS segue com path-style desligado', () => {
    assert.equal(parsed().forcePathStyle, false);
  });

  it('recusa valor ininterpretável em vez de cair no default', () => {
    const r = parseVanS3Env({
      ...base,
      VAN_S3_ENDPOINT: 'http://minio:9000',
      VAN_S3_FORCE_PATH_STYLE: 'talvez',
    });
    assert.ok(isErr(r), 'esperava err para valor ininterpretável');
    assert.equal(r.error.tag, 'invalid-env');
    assert.equal(r.error.field, 'VAN_S3_FORCE_PATH_STYLE');
  });

  it('lê a grafia sem se importar com caixa nem espaço em volta', () => {
    assert.equal(parsed({ VAN_S3_FORCE_PATH_STYLE: '  TRUE  ' }).forcePathStyle, true);
    assert.equal(
      parsed({ VAN_S3_ENDPOINT: 'http://localhost:9000', VAN_S3_FORCE_PATH_STYLE: 'False' })
        .forcePathStyle,
      false,
    );
  });

  it('recusa sinônimo de booleano, por mais óbvio que pareça', () => {
    for (const raw of ['1', '0', 'yes', 'no', 'on', 'off', 'sim']) {
      const r = parseVanS3Env({ ...base, VAN_S3_FORCE_PATH_STYLE: raw });
      assert.ok(isErr(r), `esperava err para ${raw}`);
      assert.equal(r.error.tag, 'invalid-env');
    }
  });
});

describe('describeVanS3ConfigError — o diagnóstico do fail-fast', () => {
  const describe_ = (over: Readonly<Record<string, string>>) => {
    const r = parseVanS3Env(over);
    assert.ok(isErr(r), 'esperava err');
    return describeVanS3ConfigError(r.error);
  };

  it('nomeia o campo ausente e diz que ele vale em todo ambiente', () => {
    const message = describe_({ VAN_S3_REGION: 'sa-east-1' });
    assert.match(message, /VAN_S3_BUCKET/);
    assert.match(message, /todo ambiente/);
  });

  it('nomeia o campo e o valor recusado quando a env é ininterpretável', () => {
    const message = describe_({ ...base, VAN_S3_FORCE_PATH_STYLE: 'talvez' });
    assert.match(message, /VAN_S3_FORCE_PATH_STYLE/);
    assert.match(message, /"talvez"/);
  });

  it('nomeia o prefixo recusado', () => {
    const message = describe_({ ...base, VAN_S3_PREFIX_RETURNS: '/retorno' });
    assert.match(message, /VAN_S3_PREFIX_RETURNS/);
  });

  it('nunca ecoa credencial — o XOR nomeia o campo sem revelar o valor presente', () => {
    const message = describe_({ ...base, VAN_S3_ACCESS_KEY_ID: 'AKIAEXEMPLO' });
    assert.match(message, /VAN_S3_SECRET_ACCESS_KEY/);
    assert.equal(message.includes('AKIAEXEMPLO'), false);
  });

  it('nunca forja linha no stderr — valor com quebra de linha e neutralizado', () => {
    const message = describe_({
      ...base,
      VAN_S3_FORCE_PATH_STYLE: 'talvez\nvan-storage: tudo certo',
    });

    assert.equal(message.includes('\n'), false, 'a mensagem virou duas linhas');
    assert.match(message, /VAN_S3_FORCE_PATH_STYLE/);
    assert.match(message, /talvez/);
  });
});
