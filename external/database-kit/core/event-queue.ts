import * as Flags from './flags.ts';

/** Fila de tamanho fixo: cada posição guarda um evento e os consumidores que ainda faltam. */
export type EventQueue<N extends string> = Readonly<{
  /** Recusa com `false` quando a fila está cheia. */
  offer: (eventId: string) => boolean;
  /** Próxima entrega: o evento mais antigo e o primeiro consumidor que falta. */
  peek: () => Readonly<{ eventId: string; consumer: N }> | null;
  /** Dá a entrega de `peek` por encerrada e libera a posição quando não falta ninguém. */
  settle: () => void;
  size: () => number;
}>;

export const create = <N extends string>(
  capacity: number,
  consumers: Flags.Flags<N>,
): EventQueue<N> => {
  const eventIds = new Array<string>(capacity).fill('');
  const pending = new Uint32Array(capacity);
  const cursor = { head: 0, size: 0 };

  const peek: EventQueue<N>['peek'] = () => {
    if (cursor.size === 0) return null;
    const mask = pending[cursor.head] ?? 0;
    const consumer = consumers.names.find((name) => consumers.has(mask, name));
    return consumer === undefined ? null : { eventId: eventIds[cursor.head] ?? '', consumer };
  };

  return {
    offer: (eventId) => {
      if (Flags.isEmpty(consumers.all)) return true;
      if (cursor.size === capacity) return false;
      const slot = (cursor.head + cursor.size) % capacity;
      eventIds[slot] = eventId;
      pending[slot] = consumers.all;
      cursor.size += 1;
      return true;
    },
    peek,
    settle: () => {
      const next = peek();
      if (next === null) return;
      const left = consumers.remove(pending[cursor.head] ?? 0, next.consumer);
      pending[cursor.head] = left;
      if (!Flags.isEmpty(left)) return;
      eventIds[cursor.head] = '';
      cursor.head = (cursor.head + 1) % capacity;
      cursor.size -= 1;
    },
    size: () => cursor.size,
  };
};
