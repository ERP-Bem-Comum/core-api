import type { ProgramReadPort, ProgramView } from '#src/modules/programs/public-api/index.ts';

const DEFAULT_TIMEOUT_MS = 2_000;

export type ProgramSnapshot = Readonly<{ name: string; sigla: string; programNumber: number }>;

/** Bloco `program` do contrato. */
export type ProgramBlock = Readonly<{ id: string; snapshot: ProgramSnapshot | null }> | null;

export type ComposeOptions = Readonly<{ timeoutMs?: number }>;

const toSnapshot = (v: ProgramView): ProgramSnapshot => ({
  name: v.name,
  sigla: v.sigla,
  programNumber: v.programNumber,
});

const withTimeout = async <T>(p: Promise<T>, ms: number, onTimeout: T): Promise<T> => {
  const { promise: timeout, resolve: fire } = Promise.withResolvers<T>();
  const timer = setTimeout(() => {
    fire(onTimeout);
  }, ms);
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

const TIMEOUT_SENTINEL = { ok: false as const, error: 'program-read-unavailable' as const };

/** Compõe o bloco `program` de UM contrato (detalhe). */
export const composeProgramBlock = async (
  port: ProgramReadPort | null,
  programId: string | null,
  opts: ComposeOptions = {},
): Promise<ProgramBlock> => {
  if (programId === null) return null;
  if (port === null) return { id: programId, snapshot: null };

  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const r = await withTimeout(port.getProgramViews([programId]), timeoutMs, TIMEOUT_SENTINEL);
  if (!r.ok) return { id: programId, snapshot: null };
  const view = r.value.get(programId);
  return { id: programId, snapshot: view === undefined ? null : toSnapshot(view) };
};

/** Compõe os snapshots de VÁRIOS programas (listagem) numa única chamada (`getProgramViews`). */
export const composeProgramBlocks = async (
  port: ProgramReadPort | null,
  programIds: readonly (string | null)[],
  opts: ComposeOptions = {},
): Promise<ReadonlyMap<string, ProgramSnapshot | null>> => {
  const ids = [...new Set(programIds.filter((id): id is string => id !== null))];
  const out = new Map<string, ProgramSnapshot | null>();
  if (port === null || ids.length === 0) return out;

  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const r = await withTimeout(port.getProgramViews(ids), timeoutMs, TIMEOUT_SENTINEL);
  if (!r.ok) {
    for (const id of ids) out.set(id, null);
    return out;
  }
  for (const id of ids) {
    const view = r.value.get(id);
    out.set(id, view === undefined ? null : toSnapshot(view));
  }
  return out;
};

/**
 * Projeta o `Map` de snapshots (saída de `composeProgramBlocks`) no bloco `program` de UM contrato.
 */
export const programBlockFromSnapshots = (
  programId: string | null,
  snapshots: ReadonlyMap<string, ProgramSnapshot | null>,
): ProgramBlock =>
  programId === null ? null : { id: programId, snapshot: snapshots.get(programId) ?? null };
