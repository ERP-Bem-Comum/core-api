import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';

import { PROJECT_ROOT, filesUsing } from '../support/source-scan.ts';

const SRC_ROOT = join(PROJECT_ROOT, 'src');

const FREEZE_CALL = 'Object.freeze(';
const FACADE = 'src/shared/primitives/immutable.ts';

const freezeCallers = (): readonly string[] => filesUsing(SRC_ROOT, FREEZE_CALL, { ext: '.ts' });

describe('IMMUTABLE-FACADE — Object.freeze só na facade', () => {
  it('nenhum arquivo fora da facade chama Object.freeze(', () => {
    const offenders = freezeCallers().filter((rel) => rel !== FACADE);
    assert.deepEqual(
      offenders,
      [],
      'Arquivos congelam direto em vez de usar immutable()/deepImmutable() ' +
        "(DON'T B§5 — trocar o mecanismo passa a exigir varredura):\n" +
        offenders.join('\n'),
    );
  });

  it('a facade continua sendo quem congela (guarda contra verde por vacuidade)', () => {
    assert.deepEqual([...freezeCallers()], [FACADE]);
  });
});
