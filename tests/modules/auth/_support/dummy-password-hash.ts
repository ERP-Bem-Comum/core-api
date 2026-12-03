import * as PasswordHash from '#src/modules/auth/domain/credential/password-hash.ts';

const built = PasswordHash.fromString('fake-sha256:dummy-anti-timing');
if (!built.ok) throw new Error('dummy-password-hash: setup invalido');

export const DUMMY_PASSWORD_HASH = built.value;
