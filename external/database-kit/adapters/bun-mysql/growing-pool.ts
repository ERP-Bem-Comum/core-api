import { translateError } from './translate-error.ts';

type Statement = PromiseLike<unknown> & Readonly<{ simple: () => PromiseLike<unknown> }>;

/** Conexão reservada para uma transação. */
export type Reserved = Readonly<{
  unsafe: (text: string, params?: readonly unknown[]) => Statement;
  release: () => void;
  close: () => Promise<void>;
}>;

/** O que o driver usa de um pool, seja o do Bun ou o que cresce sob demanda. */
export type Connections = Readonly<{
  unsafe: (text: string, params?: readonly unknown[]) => PromiseLike<unknown>;
  reserve: () => Promise<Reserved>;
  close: () => Promise<void>;
}>;

type Waiter = Readonly<{
  resolve: (lane: Connections) => void;
  reject: (cause: Readonly<Error>) => void;
}>;

const closedPool = (): Error =>
  Object.assign(new Error('pool fechado'), { code: 'ERR_MYSQL_CONNECTION_CLOSED' });

const isBroken = (cause: unknown): boolean =>
  ['connection-lost', 'unavailable'].includes(translateError(cause).tag);

/**
 * Pool que abre conexão só quando nenhuma está livre, até o limite.
 *
 * @param max - o máximo de conexões abertas ao mesmo tempo.
 * @param openLane - abre um pool do Bun de uma conexão.
 * @returns as conexões, entregues em ordem de chegada quando o limite é atingido.
 * @see tests/external/database-kit/growing-pool.test.ts
 */
export const growingPool = (max: number, openLane: () => Connections): Connections => {
  const lanes = new Set<Connections>();
  const free: Connections[] = [];
  const waiting: Waiter[] = [];
  const state = { isClosed: false };

  const grow = (): Connections => {
    const lane = openLane();
    lanes.add(lane);
    return lane;
  };

  const acquire = async (): Promise<Connections> => {
    if (state.isClosed) throw closedPool();
    const idle = free.pop();
    if (idle !== undefined) return idle;
    if (lanes.size < max) return grow();
    const { promise, resolve, reject } = Promise.withResolvers<Connections>();
    waiting.push({ resolve, reject });
    return promise;
  };

  const giveBack = (lane: Connections): void => {
    if (state.isClosed) return;
    const next = waiting.shift();
    if (next === undefined) free.push(lane);
    else next.resolve(lane);
  };

  const discard = async (lane: Connections): Promise<void> => {
    lanes.delete(lane);
    if (!state.isClosed) waiting.shift()?.resolve(grow());
    await lane.close().catch(() => undefined);
  };

  const settle = async (lane: Connections, cause: unknown): Promise<void> => {
    if (isBroken(cause)) await discard(lane);
    else giveBack(lane);
  };

  return {
    unsafe: async (text, params) => {
      const lane = await acquire();
      try {
        const result = await lane.unsafe(text, params);
        giveBack(lane);
        return result;
      } catch (cause) {
        await settle(lane, cause);
        throw cause;
      }
    },

    reserve: async () => {
      const lane = await acquire();
      try {
        const reserved = await lane.reserve();
        return {
          unsafe: (text, params) => reserved.unsafe(text, params),
          release: () => {
            reserved.release();
            giveBack(lane);
          },
          close: async () => {
            await reserved.close().catch(() => undefined);
            await discard(lane);
          },
        };
      } catch (cause) {
        await settle(lane, cause);
        throw cause;
      }
    },

    close: async () => {
      state.isClosed = true;
      for (const waiter of waiting.splice(0)) waiter.reject(closedPool());
      await Promise.all([...lanes].map(async (lane) => lane.close()));
    },
  };
};
