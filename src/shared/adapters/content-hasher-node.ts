import { createHash } from 'node:crypto';

import type { ContentHasher } from '../ports/content-hasher.ts';

export const ContentHasherNode = (): ContentHasher => ({
  sha256Hex: (bytes) => createHash('sha256').update(bytes).digest('hex'),
});
