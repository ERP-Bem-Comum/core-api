import { createHash } from 'node:crypto';

export const sha256Hex = (input: string): string =>
  createHash('sha256').update(input, 'utf8').digest('hex');

export const sha256HexOfBytes = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');
