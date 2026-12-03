import process from 'node:process';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  type GetObjectCommandOutput,
  type ListObjectsV2CommandInput,
  type ListObjectsV2CommandOutput,
} from '@aws-sdk/client-s3';

import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type {
  VanObjectKey,
  VanStorageError,
  VanStoragePort,
} from '../../application/ports/van-storage.ts';
import type { VanS3Config } from './van-s3-config.ts';

const logStorage = (op: string, cause: unknown): void => {
  process.stderr.write(`[fin-van-storage] ${op} failed: ${String(cause)}\n`);
};

const isValidFileName = (fileName: string): boolean => fileName !== '' && !fileName.includes('/');

export const createS3VanStorage = (config: VanS3Config): VanStoragePort => {
  const client = new S3Client({
    region: config.region,
    ...(config.endpoint !== undefined ? { endpoint: config.endpoint } : {}),
    forcePathStyle: config.forcePathStyle,
    ...(config.credentials !== undefined ? { credentials: config.credentials } : {}),
  });

  const putText = async (
    prefix: string,
    fileName: string,
    content: string,
  ): Promise<Result<VanObjectKey, VanStorageError>> => {
    if (!isValidFileName(fileName)) return err('van-storage-invalid-file-name');

    const key = `${prefix}${fileName}`;
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Body: content,
          ContentType: 'text/plain; charset=utf-8',
        }),
      );
      return ok(key);
    } catch (cause) {
      logStorage(`put ${key}`, cause);
      return err('van-storage-unavailable');
    }
  };

  const detectPrefixDrift = async (): Promise<Result<never, VanStorageError>> => {
    try {
      const res: ListObjectsV2CommandOutput = await client.send(
        new ListObjectsV2Command({ Bucket: config.bucket, Delimiter: '/' }),
      );

      const known = new Set(Object.values(config.prefixes));
      const unknown = (res.CommonPrefixes ?? [])
        .map((p) => p.Prefix)
        .filter((p): p is string => p !== undefined && !known.has(p));

      if (unknown.length === 0) return err('van-storage-object-not-found');

      logStorage('prefix-drift', `prefixos fora do contrato: ${unknown.join(', ')}`);
      return err('van-storage-prefix-drift');
    } catch (cause) {
      logStorage('detect prefix drift', cause);
      return err('van-storage-unavailable');
    }
  };

  const list = async (
    prefix: string,
  ): Promise<Result<readonly VanObjectKey[], VanStorageError>> => {
    try {
      const keys: VanObjectKey[] = [];
      let token: string | undefined = undefined;

      do {
        const input: ListObjectsV2CommandInput = {
          Bucket: config.bucket,
          Prefix: prefix,
          ...(token !== undefined ? { ContinuationToken: token } : {}),
        };
        const res: ListObjectsV2CommandOutput = await client.send(new ListObjectsV2Command(input));
        for (const obj of res.Contents ?? []) {
          if (obj.Key !== undefined && obj.Key !== prefix) keys.push(obj.Key);
        }
        token = res.IsTruncated === true ? res.NextContinuationToken : undefined;
      } while (token !== undefined);

      return ok(keys.sort());
    } catch (cause) {
      logStorage(`list ${prefix}`, cause);
      return err('van-storage-unavailable');
    }
  };

  const get = async <T>(
    key: VanObjectKey,
    // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
    transform: (body: NonNullable<GetObjectCommandOutput['Body']>) => Promise<T>,
  ): Promise<Result<T, VanStorageError>> => {
    try {
      const res = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
      if (res.Body === undefined) return err('van-storage-object-not-found');
      return ok(await transform(res.Body));
    } catch (cause) {
      const name = (cause as Readonly<{ name?: string }>).name;
      if (name === 'NoSuchKey' || name === 'NotFound') return err('van-storage-object-not-found');
      logStorage(`get ${key}`, cause);
      return err('van-storage-unavailable');
    }
  };

  return {
    putRemittance: async (fileName, content) =>
      putText(config.prefixes.outbound, fileName, content),
    putSandbox: async (fileName, content) => putText(config.prefixes.sandbox, fileName, content),
    listReturns: async () => list(config.prefixes.returns),
    listStatus: async () => list(config.prefixes.status),

    getText: async (key) => get(key, async (body) => body.transformToString('utf-8')),

    getBytes: async (key) => get(key, async (body) => body.transformToByteArray()),

    findRemittance: async (fileName) => {
      if (fileName === '' || fileName.includes('/')) return err('van-storage-invalid-file-name');

      for (const prefix of [
        config.prefixes.outbound,
        config.prefixes.processed,
        config.prefixes.failed,
      ]) {
        const key = `${prefix}${fileName}`;
        const found = await get(key, async (body) => body.transformToByteArray());
        if (found.ok) return ok({ key, bytes: found.value });
        if (found.error !== 'van-storage-object-not-found') return found;
      }

      return detectPrefixDrift();
    },
  };
};
