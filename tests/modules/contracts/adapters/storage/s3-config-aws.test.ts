import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  awsS3Config,
  parseAwsS3Env,
  describeAwsS3EnvError,
} from '#src/modules/contracts/adapters/storage/s3-config-aws.ts';
import { createBucketName } from '#src/modules/contracts/application/ports/document-storage.types.ts';

const fromOk = <T>(r: { ok: true; value: T } | { ok: false; error: unknown }, label: string): T => {
  if (!r.ok) throw new Error(`fixture ${label} invalida: ${JSON.stringify(r.error)}`);
  return r.value;
};

const baseEnv = (): NodeJS.ProcessEnv => ({
  S3_REGION: 'us-east-1',
  S3_BUCKET: 'contracts-documents',
  S3_ACCESS_KEY_ID: 'AKIA-FAKE',
  S3_SECRET_ACCESS_KEY: 'sekret-fake',
});

describe('parseAwsS3Env', () => {
  it('CA-T15: env valido completo retorna ok com defaults inferidos', () => {
    const r = parseAwsS3Env(baseEnv());

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value.endpoint, 'https://s3.us-east-1.amazonaws.com');
      assert.equal(r.value.region, 'us-east-1');
      assert.equal(String(r.value.bucket), 'contracts-documents');
      assert.equal(r.value.accessKeyId, 'AKIA-FAKE');
      assert.equal(r.value.secretAccessKey, 'sekret-fake');
      assert.equal(r.value.forcePathStyle, false, 'AWS real default = false (virtual-hosted)');
    }
  });

  it('CA-T16: S3_ENDPOINT localhost infere forcePathStyle=true', () => {
    const env = baseEnv();
    env['S3_ENDPOINT'] = 'http://localhost:9000';

    const r = parseAwsS3Env(env);

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value.endpoint, 'http://localhost:9000');
      assert.equal(r.value.forcePathStyle, true, 'localhost endpoint -> forcePathStyle=true');
    }
  });

  it('CA-T17: S3_FORCE_PATH_STYLE=true override explicito', () => {
    const env = baseEnv();
    env['S3_FORCE_PATH_STYLE'] = 'true';

    const r = parseAwsS3Env(env);

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value.forcePathStyle, true);
    }
  });

  it('CA-T18: S3_REGION ausente retorna err missing-env', () => {
    const env = baseEnv();
    delete env['S3_REGION'];

    const r = parseAwsS3Env(env);

    assert.equal(r.ok, false);
    if (!r.ok && r.error.tag === 'missing-env') {
      assert.equal(r.error.field, 'S3_REGION');
    } else {
      assert.fail(`esperado missing-env S3_REGION; obtido: ${JSON.stringify(r)}`);
    }
  });

  it('CA-T19: S3_BUCKET ausente retorna err missing-env', () => {
    const env = baseEnv();
    delete env['S3_BUCKET'];

    const r = parseAwsS3Env(env);

    assert.equal(r.ok, false);
    if (!r.ok && r.error.tag === 'missing-env') {
      assert.equal(r.error.field, 'S3_BUCKET');
    } else {
      assert.fail(`esperado missing-env S3_BUCKET; obtido: ${JSON.stringify(r)}`);
    }
  });

  it('CA-T20: S3_ACCESS_KEY_ID ausente retorna err missing-env', () => {
    const env = baseEnv();
    delete env['S3_ACCESS_KEY_ID'];

    const r = parseAwsS3Env(env);

    assert.equal(r.ok, false);
    if (!r.ok && r.error.tag === 'missing-env') {
      assert.equal(r.error.field, 'S3_ACCESS_KEY_ID');
    } else {
      assert.fail(`esperado missing-env S3_ACCESS_KEY_ID; obtido: ${JSON.stringify(r)}`);
    }
  });

  it('CA-T21: S3_BUCKET invalido retorna err invalid-bucket', () => {
    const env = baseEnv();
    env['S3_BUCKET'] = 'UPPERCASE-INVALID';

    const r = parseAwsS3Env(env);

    assert.equal(r.ok, false);
    if (!r.ok && r.error.tag === 'invalid-bucket') {
      assert.equal(r.error.raw, 'UPPERCASE-INVALID');
      assert.ok(typeof r.error.error === 'string');
    } else {
      assert.fail(`esperado invalid-bucket; obtido: ${JSON.stringify(r)}`);
    }
  });
});

describe('awsS3Config', () => {
  it('CA-T22: awsS3Config direto com endpoint customizado', () => {
    const bucket = fromOk(createBucketName('contracts-documents'), 'bucket');

    const config = awsS3Config({
      region: 'us-east-1',
      bucket,
      accessKeyId: 'AKIA-FAKE',
      secretAccessKey: 'sekret-fake',
      endpoint: 'http://localhost:9000',
    });

    assert.equal(config.endpoint, 'http://localhost:9000');
    assert.equal(config.region, 'us-east-1');
    assert.equal(config.bucket, bucket);
    assert.equal(config.forcePathStyle, true, 'localhost -> forcePathStyle inferido true');
  });
});

describe('parseAwsS3Env — IAM Role (issue #244)', () => {
  it('CA-T23: ambos ausentes -> ok sem credenciais (provider chain)', () => {
    const env: NodeJS.ProcessEnv = {
      S3_REGION: 'us-east-1',
      S3_BUCKET: 'contracts-documents',
    };

    const r = parseAwsS3Env(env);

    assert.equal(r.ok, true, `esperado ok; obtido: ${JSON.stringify(r)}`);
    if (r.ok) {
      assert.equal(r.value.accessKeyId, undefined, 'sem credencial estatica em prod IAM Role');
      assert.equal(r.value.secretAccessKey, undefined, 'sem credencial estatica em prod IAM Role');
    }
  });

  it('CA-T24: apenas S3_ACCESS_KEY_ID presente (XOR) -> err missing-env S3_SECRET_ACCESS_KEY', () => {
    const env: NodeJS.ProcessEnv = {
      S3_REGION: 'us-east-1',
      S3_BUCKET: 'contracts-documents',
      S3_ACCESS_KEY_ID: 'AKIA-FAKE',
    };

    const r = parseAwsS3Env(env);

    assert.equal(r.ok, false);
    if (!r.ok && r.error.tag === 'missing-env') {
      assert.equal(
        r.error.field,
        'S3_SECRET_ACCESS_KEY',
        'XOR: access key sem secret e erro de config',
      );
    } else {
      assert.fail(`esperado missing-env S3_SECRET_ACCESS_KEY; obtido: ${JSON.stringify(r)}`);
    }
  });

  it('CA-T25: apenas S3_SECRET_ACCESS_KEY presente (XOR) -> err missing-env S3_ACCESS_KEY_ID', () => {
    const env: NodeJS.ProcessEnv = {
      S3_REGION: 'us-east-1',
      S3_BUCKET: 'contracts-documents',
      S3_SECRET_ACCESS_KEY: 'sekret-fake',
    };

    const r = parseAwsS3Env(env);

    assert.equal(r.ok, false);
    if (!r.ok && r.error.tag === 'missing-env') {
      assert.equal(
        r.error.field,
        'S3_ACCESS_KEY_ID',
        'XOR: secret sem access key e erro de config',
      );
    } else {
      assert.fail(`esperado missing-env S3_ACCESS_KEY_ID; obtido: ${JSON.stringify(r)}`);
    }
  });
});

describe('describeAwsS3EnvError — o diagnostico do fail-fast', () => {
  const describeOf = (env: NodeJS.ProcessEnv): string => {
    const r = parseAwsS3Env(env);
    if (r.ok) {
      assert.fail(`esperado err; obtido ok: ${JSON.stringify(r)}`);
    }
    return describeAwsS3EnvError(r.error);
  };

  it('nomeia o campo ausente e diz que ele vale em todo ambiente', () => {
    const message = describeOf({ S3_REGION: 'us-east-1' });
    assert.match(message, /S3_BUCKET/);
    assert.match(message, /todo ambiente/);
  });

  it('nomeia o bucket recusado e a razao da recusa', () => {
    const message = describeOf({ S3_REGION: 'us-east-1', S3_BUCKET: 'UPPERCASE-INVALID' });
    assert.match(message, /S3_BUCKET/);
    assert.match(message, /UPPERCASE-INVALID/);
  });

  it('nunca ecoa credencial — o XOR nomeia o campo sem revelar o valor presente', () => {
    const message = describeOf({
      S3_REGION: 'us-east-1',
      S3_BUCKET: 'contracts-documents',
      S3_ACCESS_KEY_ID: 'AKIA-FAKE-SENTINELA',
    });
    assert.match(message, /S3_SECRET_ACCESS_KEY/);
    assert.equal(message.includes('AKIA-FAKE-SENTINELA'), false);
  });

  it('nunca forja linha no stderr — bucket com quebra de linha e neutralizado', () => {
    const LF = String.fromCodePoint(0x0a);
    const message = describeOf({
      S3_REGION: 'us-east-1',
      S3_BUCKET: `BUCKET-INVALIDO${LF}s3-storage: tudo certo`,
    });

    assert.equal(message.includes(LF), false, 'a mensagem virou duas linhas');
    assert.match(message, /S3_BUCKET/);
    assert.match(message, /BUCKET-INVALIDO/);
  });
});
