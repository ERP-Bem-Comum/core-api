import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Brand } from '../../../../shared/primitives/brand.ts';

export type ProfilePhotoRef = Brand<string, 'ProfilePhotoRef'>;

export type ProfilePhotoRefError = 'photo-ref-empty' | 'photo-ref-too-long' | 'photo-ref-invalid';

const MAX_LENGTH = 1024;

export const parse = (raw: string): Result<ProfilePhotoRef, ProfilePhotoRefError> => {
  const key = raw.trim();
  if (key.length === 0) return err('photo-ref-empty');
  if (key.length > MAX_LENGTH) return err('photo-ref-too-long');
  if (key.startsWith('/') || key.includes('..')) return err('photo-ref-invalid');

  return ok(key as ProfilePhotoRef);
};
