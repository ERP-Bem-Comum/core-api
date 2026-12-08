import { makeFakePasswordHasher } from '#src/modules/auth/adapters/crypto/password-hasher.fake.ts';
import { runPasswordHasherContract } from '../../application/ports/password-hasher.contract.ts';

runPasswordHasherContract('Fake (sha256)', { make: () => makeFakePasswordHasher() });
