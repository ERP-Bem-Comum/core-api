import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import * as EventQueue from '#external/database-kit/core/event-queue.ts';
import { Flags } from '#external/database-kit/index.ts';

const names = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, index) => `c${index}`);

const flagsOf = (count: number): Flags.Flags<string> => {
  const flags = Flags.define(names(count));
  assert.ok(flags.ok);
  return flags.value;
};

const seededRandom = (seed: number) => {
  let state = seed;
  return (): number => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
};

describe('database-kit: Flags', () => {
  it('32 nomes funcionam, inclusive o do bit de sinal', () => {
    const flags = flagsOf(32);
    assert.equal(flags.all, 0xffffffff);
    let mask = flags.all;
    for (const name of flags.names) {
      assert.equal(flags.has(mask, name), true);
      mask = flags.remove(mask, name);
      assert.equal(flags.has(mask, name), false);
      assert.ok(mask >= 0);
    }
    assert.equal(Flags.isEmpty(mask), true);
  });

  it('33 nomes ou nome repetido são recusados', () => {
    assert.deepEqual(Flags.define(names(33)), { ok: false, error: 'too-many-flags' });
    assert.deepEqual(Flags.define(['a', 'a']), { ok: false, error: 'repeated-flag' });
  });

  it('nome desconhecido não liga bit nenhum', () => {
    const flags = flagsOf(3);
    assert.equal(flags.add(0, 'outro'), 0);
    assert.equal(flags.has(flags.all, 'outro'), false);
  });
});

describe('database-kit: EventQueue', () => {
  const shapes = [
    { capacity: 1, consumers: 1 },
    { capacity: 3, consumers: 2 },
    { capacity: 7, consumers: 32 },
    { capacity: 4, consumers: 0 },
  ];

  for (const { capacity, consumers } of shapes) {
    it(`capacidade ${capacity} e ${consumers} consumidor(es): igual a uma lista simples em 5 mil passos`, () => {
      const random = seededRandom(5);
      const flags = flagsOf(consumers);
      const queue = EventQueue.create(capacity, flags);
      const model: { eventId: string; missing: string[] }[] = [];

      for (let step = 0; step < 5000; step += 1) {
        if (random() < 0.3) {
          const fits = consumers === 0 || model.length < capacity;
          assert.equal(queue.offer(`e${step}`), fits);
          if (fits && consumers > 0) model.push({ eventId: `e${step}`, missing: [...flags.names] });
        } else {
          queue.settle();
          model[0]?.missing.shift();
          if (model[0]?.missing.length === 0) model.shift();
        }
        const [head] = model;
        assert.deepEqual(
          queue.peek(),
          head === undefined ? null : { eventId: head.eventId, consumer: head.missing[0] },
        );
        assert.equal(queue.size(), model.length);
      }
    });
  }
});
