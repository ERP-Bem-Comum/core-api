import { createHash } from 'node:crypto';

export const sha256HexOfText = (text: string): string =>
  createHash('sha256').update(text, 'utf8').digest('hex');

export const sha256HexOfBytes = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');
