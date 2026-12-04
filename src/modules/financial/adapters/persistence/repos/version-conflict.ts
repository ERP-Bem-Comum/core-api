const VERSION_CONFLICT_SYMBOL = Symbol('version-conflict');

export type VersionConflictSentinel = Error & Readonly<{ [VERSION_CONFLICT_SYMBOL]: true }>;

export const makeVersionConflict = (
  entityId: string,
  expectedVersion: number,
): VersionConflictSentinel => {
  const e = new Error(
    `version-conflict:${entityId}:expected:${expectedVersion}`,
  ) as VersionConflictSentinel;
  (e as unknown as Record<symbol, boolean>)[VERSION_CONFLICT_SYMBOL] = true;
  return e;
};

export const isVersionConflict = (cause: unknown): cause is VersionConflictSentinel =>
  cause instanceof Error &&
  (cause as unknown as Record<symbol, unknown>)[VERSION_CONFLICT_SYMBOL] === true;
