import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  createS3ProfilePhotoStorage,
  type ProfilePhotoS3Config,
} from '#src/modules/auth/adapters/storage/profile-photo-storage.s3.ts';

describe('ProfilePhotoS3Config — IAM Role (issue #244)', () => {
  it('T1: credenciais presentes -> config inclui accessKeyId e secretAccessKey', () => {
    const config: ProfilePhotoS3Config = {
      endpoint: 'http://localhost:9000',
      region: 'us-east-1',
      accessKeyId: 'AKIA-FAKE',
      secretAccessKey: 'sekret-fake',
      bucket: 'auth-photos',
      forcePathStyle: true,
    };

    assert.doesNotThrow(() => createS3ProfilePhotoStorage(config));
    assert.equal(config.accessKeyId, 'AKIA-FAKE');
    assert.equal(config.secretAccessKey, 'sekret-fake');
  });

  it('T2: credenciais ausentes -> config sem accessKeyId/secretAccessKey (provider chain)', () => {
    const config: ProfilePhotoS3Config = {
      endpoint: 'https://s3.us-east-1.amazonaws.com',
      region: 'us-east-1',
      bucket: 'auth-photos',
      forcePathStyle: false,
    };

    assert.doesNotThrow(() => createS3ProfilePhotoStorage(config));
    assert.equal(config.accessKeyId, undefined);
    assert.equal(config.secretAccessKey, undefined);
  });

  it('T3: forcePathStyle=true sem credenciais (Magalu Cloud via IAM Role futuro)', () => {
    const config: ProfilePhotoS3Config = {
      endpoint: 'https://br-ne1.magaluobjects.com',
      region: 'br-ne1',
      bucket: 'auth-photos',
      forcePathStyle: true,
    };

    assert.doesNotThrow(() => createS3ProfilePhotoStorage(config));
    assert.equal(config.forcePathStyle, true);
    assert.equal(config.accessKeyId, undefined);
  });
});
