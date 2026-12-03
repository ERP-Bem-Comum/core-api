export type WorkerSpec = Readonly<{
  name: string;
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  run: (signal: AbortSignal) => Promise<void>;
}>;

export type WorkerResult =
  | Readonly<{ name: string; status: 'fulfilled' }>
  | Readonly<{ name: string; status: 'rejected'; reason: unknown }>;

export const runWorkerGroup = async (
  specs: readonly WorkerSpec[],
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  signal: AbortSignal,
): Promise<readonly WorkerResult[]> => {
  const settled = await Promise.allSettled(
    specs.map(async (spec) => {
      await spec.run(signal);
    }),
  );
  return specs.map((spec, i): WorkerResult => {
    const outcome = settled[i];
    if (outcome === undefined || outcome.status === 'fulfilled') {
      return { name: spec.name, status: 'fulfilled' };
    }
    return { name: spec.name, status: 'rejected', reason: outcome.reason };
  });
};
