import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import { createBucketName } from '#src/modules/contracts/application/ports/document-storage.types.ts';

describe('BucketName — module-as-namespace (Padrão D)', () => {
  it('createBucketName is exported as a function', () => {
    assert.equal(typeof createBucketName, 'function');
  });
});

describe('BucketName — happy path', () => {
  it('accepts a typical lowercase name with hyphens', () => {
    const r = createBucketName('contracts-documents');
    assert.equal(isOk(r), true);
    if (r.ok) assert.equal(r.value as unknown as string, 'contracts-documents');
  });

  it('accepts the minimum length of 3 characters', () => {
    const r = createBucketName('abc');
    assert.equal(isOk(r), true);
  });

  it('accepts the maximum length of 63 characters', () => {
    const r = createBucketName('a'.repeat(63));
    assert.equal(isOk(r), true);
  });

  it('accepts digits at both ends', () => {
    const r = createBucketName('1bucket9');
    assert.equal(isOk(r), true);
  });

  it('accepts names with single dots (FQDN-like)', () => {
    const r = createBucketName('contracts.documents.prod');
    assert.equal(isOk(r), true);
  });
});

describe('BucketName — length rules', () => {
  it('rejects names shorter than 3 chars', () => {
    const r = createBucketName('ab');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-too-short');
  });

  it('rejects empty string as too short', () => {
    const r = createBucketName('');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-too-short');
  });

  it('rejects names longer than 63 chars', () => {
    const r = createBucketName('a'.repeat(64));
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-too-long');
  });
});

describe('BucketName — character set', () => {
  it('rejects uppercase letters', () => {
    const r = createBucketName('Contracts');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-invalid-chars');
  });

  it('rejects underscores', () => {
    const r = createBucketName('contract_docs');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-invalid-chars');
  });

  it('rejects spaces', () => {
    const r = createBucketName('contract docs');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-invalid-chars');
  });

  it('rejects unicode letters (e.g., accented)', () => {
    const r = createBucketName('contratoção');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-invalid-chars');
  });
});

describe('BucketName — boundary character rules', () => {
  it('rejects names starting with a hyphen', () => {
    const r = createBucketName('-contracts');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-must-start-alphanumeric');
  });

  it('rejects names ending with a hyphen', () => {
    const r = createBucketName('contracts-');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-must-end-alphanumeric');
  });

  it('rejects names starting with a dot', () => {
    const r = createBucketName('.contracts');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-must-start-alphanumeric');
  });

  it('rejects names ending with a dot', () => {
    const r = createBucketName('contracts.');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-must-end-alphanumeric');
  });
});

describe('BucketName — consecutive dots', () => {
  it('rejects two consecutive dots', () => {
    const r = createBucketName('contracts..docs');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-consecutive-dots');
  });
});

describe('BucketName — IP address format', () => {
  it('rejects strings shaped like an IPv4 address', () => {
    const r = createBucketName('192.168.1.1');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-ip-address-format');
  });

  it('rejects 0.0.0.0', () => {
    const r = createBucketName('0.0.0.0');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-ip-address-format');
  });
});

describe('BucketName — reserved prefixes', () => {
  it('rejects xn-- prefix', () => {
    const r = createBucketName('xn--mybucket');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-reserved-prefix');
  });

  it('rejects sthree- prefix', () => {
    const r = createBucketName('sthree-mybucket');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-reserved-prefix');
  });

  it('rejects sthree-configurator prefix', () => {
    const r = createBucketName('sthree-configurator-foo');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-reserved-prefix');
  });
});

describe('BucketName — reserved suffixes', () => {
  it('rejects -s3alias suffix', () => {
    const r = createBucketName('mybucket-s3alias');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-reserved-suffix');
  });

  it('rejects --ol-s3 suffix', () => {
    const r = createBucketName('mybucket--ol-s3');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'bucket-name-reserved-suffix');
  });
});
