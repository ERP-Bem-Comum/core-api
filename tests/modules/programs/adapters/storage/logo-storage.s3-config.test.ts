import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  createS3LogoStorage,
  type LogoS3Config,
} from '#src/modules/programs/adapters/storage/logo-storage.s3.ts';

describe('LogoS3Config — IAM Role (issue #244)', () => {
  it('T1: credenciais presentes -> config inclui accessKeyId e secretAccessKey', () => {
    const config: LogoS3Config = {
      endpoint: 'http://localhost:9000',
      region: 'us-east-1',
      accessKeyId: 'AKIA-FAKE',
      secretAccessKey: 'sekret-fake',
      bucket: 'programs-logos',
      forcePathStyle: true,
    };

    assert.doesNotThrow(() => createS3LogoStorage(config));
    assert.equal(config.accessKeyId, 'AKIA-FAKE');
    assert.equal(config.secretAccessKey, 'sekret-fake');
  });

  it('T2: credenciais ausentes -> config sem accessKeyId/secretAccessKey (provider chain)', () => {
    const config: LogoS3Config = {
      endpoint: 'https://s3.us-east-1.amazonaws.com',
      region: 'us-east-1',
      bucket: 'programs-logos',
      forcePathStyle: false,
    };

    assert.doesNotThrow(() => createS3LogoStorage(config));
    assert.equal(config.accessKeyId, undefined);
    assert.equal(config.secretAccessKey, undefined);
  });

  it('T3: forcePathStyle=true sem credenciais (Magalu Cloud via IAM Role futuro)', () => {
    const config: LogoS3Config = {
      endpoint: 'https://br-ne1.magaluobjects.com',
      region: 'br-ne1',
      bucket: 'programs-logos',
      forcePathStyle: true,
    };

    assert.doesNotThrow(() => createS3LogoStorage(config));
    assert.equal(config.forcePathStyle, true);
    assert.equal(config.accessKeyId, undefined);
  });
});
