import type { ContentHasher } from '../ports/content-hasher.ts';
import { sha256HexOfBytes, sha256HexOfText } from '../utils/hash.ts';

export const ContentHasherNode = (): ContentHasher => ({
  sha256Hex: sha256HexOfBytes,
  sha256HexOfText,
});
