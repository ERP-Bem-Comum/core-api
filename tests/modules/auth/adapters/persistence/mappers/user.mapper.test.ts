import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { userFromRows } from '#src/modules/auth/adapters/persistence/mappers/user.mapper.ts';
import type { UserRow } from '#src/modules/auth/adapters/persistence/schemas/mysql.ts';
import { captureEvents } from '#tests/support/event-log-capture.ts';

const baseRow = (over: Partial<UserRow> = {}): UserRow =>
  ({
    id: '11111111-1111-4111-8111-111111111111',
    email: 'user@example.com',
    passwordHash: 'hash-nao-vazio',
    status: 'active',
    disabledAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    name: 'Fulano',
    cpf: '52998224725',
    telephone: '11999998888',
    imageUrl: 'fotos/a.png',
    collaboratorId: null,
    ...over,
  }) as unknown as UserRow;

describe('auth/userFromRows — resiliência do perfil (regressão login 500)', () => {
  it('perfil válido → ok com valores preservados', () => {
    const r = userFromRows(baseRow(), [], []);
    assert.ok(r.ok);
    assert.equal(r.value.cpf, '52998224725');
    assert.equal(r.value.telephone, '11999998888');
    assert.equal(r.value.photo, 'fotos/a.png');
  });

  it('campo de perfil opcional INVÁLIDO degrada para null — NÃO derruba o mapper', () => {
    const r = userFromRows(
      baseRow({ imageUrl: '/uploads/a.png', cpf: '00000000000', telephone: '123' }),
      [],
      [],
    );
    assert.ok(r.ok, 'mapper deve degradar campos cosméticos, não falhar');
    assert.equal(r.value.photo, null);
    assert.equal(r.value.cpf, null);
    assert.equal(r.value.telephone, null);
  });

  it('telefone gravado sob a régua anterior é preservado, não degradado', () => {
    assert.deepEqual(
      ['8573334444', '20999998888'].map((telephone) => {
        const r = userFromRows(baseRow({ telephone }), [], []);
        return r.ok ? r.value.telephone : r.error;
      }),
      ['8573334444', '20999998888'],
    );
  });

  it('apenas um campo inválido degrada; os demais válidos são preservados', () => {
    const r = userFromRows(baseRow({ cpf: '12345678900' }), [], []);
    assert.ok(r.ok);
    assert.equal(r.value.cpf, null);
    assert.equal(r.value.telephone, '11999998888');
    assert.equal(r.value.photo, 'fotos/a.png');
  });

  it('perfil inválido degradado emite o evento invalid-profile-degraded com id e campos', async () => {
    const { events } = await captureEvents(() =>
      userFromRows(baseRow({ cpf: '12345678900' }), [], []),
    );

    assert.equal(events.length, 1);
    assert.equal(events[0]?.['level'], 40);
    assert.equal(events[0]?.['scope'], 'user-repo');
    assert.equal(events[0]?.['event'], 'invalid-profile-degraded');
    assert.equal(events[0]?.['userId'], '11111111-1111-4111-8111-111111111111');
    assert.equal(events[0]?.['warnings'], 'cpf: cpf-invalid-checksum');
  });

  it('perfil válido não emite evento algum', async () => {
    const { events } = await captureEvents(() => userFromRows(baseRow(), [], []));

    assert.equal(events.length, 0);
  });

  it('campo CRÍTICO inválido (email) CONTINUA rejeitando — rejeição estrita mantida', () => {
    const r = userFromRows(baseRow({ email: 'invalido-sem-arroba' }), [], []);
    assert.ok(!r.ok);
  });
});
