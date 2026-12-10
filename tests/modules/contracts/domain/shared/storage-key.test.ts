import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import { createStorageKey } from '#src/modules/contracts/application/ports/document-storage.types.ts';

describe('StorageKey — module-as-namespace (Padrão D)', () => {
  it('createStorageKey is exported as a function', () => {
    assert.equal(typeof createStorageKey, 'function');
  });
});

describe('StorageKey — happy path', () => {
  it('accepts a typical path-like key with date prefix', () => {
    const r = createStorageKey('2026/05/aditivo-abc.pdf');
    assert.equal(isOk(r), true);
    if (r.ok) assert.equal(r.value as unknown as string, '2026/05/aditivo-abc.pdf');
  });

  it('accepts a 1-byte key', () => {
    const r = createStorageKey('a');
    assert.equal(isOk(r), true);
  });

  it('accepts a key with exactly 1024 bytes (ASCII)', () => {
    const r = createStorageKey('a'.repeat(1024));
    assert.equal(isOk(r), true);
  });

  it('accepts mixed-case ASCII (no lowercase requirement on keys)', () => {
    const r = createStorageKey('Folder/Subfolder/File.PDF');
    assert.equal(isOk(r), true);
  });

  it('accepts keys with multi-byte UTF-8 chars under the byte limit', () => {
    const r = createStorageKey('relatórios/2026/análise.pdf');
    assert.equal(isOk(r), true);
  });
});

describe('StorageKey — emptiness rule', () => {
  it('rejects empty string', () => {
    const r = createStorageKey('');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'storage-key-empty');
  });
});

describe('StorageKey — byte-length rule (NOT code-point length)', () => {
  it('rejects ASCII keys longer than 1024 bytes', () => {
    const r = createStorageKey('a'.repeat(1025));
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'storage-key-too-long');
  });

  it('rejects multi-byte keys whose byte length exceeds 1024 even if code points fit', () => {
    const key = 'ç'.repeat(513);
    const r = createStorageKey(key);
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'storage-key-too-long');
  });

  it('accepts multi-byte keys whose byte length is exactly 1024', () => {
    const key = 'ç'.repeat(512);
    const r = createStorageKey(key);
    assert.equal(isOk(r), true);
  });
});

describe('StorageKey — leading slash rule', () => {
  it('rejects keys starting with /', () => {
    const r = createStorageKey('/leading');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'storage-key-leading-slash');
  });

  it('rejects single-character / key', () => {
    const r = createStorageKey('/');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'storage-key-leading-slash');
  });
});

describe('StorageKey — double slash rule', () => {
  it('rejects keys containing //', () => {
    const r = createStorageKey('a//b');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'storage-key-double-slash');
  });

  it('rejects // appearing at end of key', () => {
    const r = createStorageKey('folder//');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'storage-key-double-slash');
  });
});

describe('StorageKey — path traversal rule', () => {
  it('rejects keys containing ..', () => {
    const r = createStorageKey('../escape');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'storage-key-path-traversal');
  });

  it('rejects keys containing ./', () => {
    const r = createStorageKey('a/./b');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'storage-key-path-traversal');
  });

  it('rejects keys containing .. in the middle', () => {
    const r = createStorageKey('folder/../other');
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'storage-key-path-traversal');
  });
});

describe('StorageKey — control characters rule', () => {
  it('rejects keys containing \\x00 (NUL)', () => {
    const r = createStorageKey(`file${String.fromCharCode(0x00)}name`);
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'storage-key-control-chars');
  });

  it('rejects keys containing \\x1F (US)', () => {
    const r = createStorageKey(`file${String.fromCharCode(0x1f)}name`);
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'storage-key-control-chars');
  });

  it('rejects keys containing \\x7F (DEL)', () => {
    const r = createStorageKey(`file${String.fromCharCode(0x7f)}name`);
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'storage-key-control-chars');
  });
});
