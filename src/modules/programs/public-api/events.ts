import type { ProgramEvent } from '../domain/program/events.ts';

export const PROGRAMS_SCHEMA_VERSION = 1 as const;

export type ProgramsModuleEvent = ProgramEvent;

const KNOWN_EVENT_TYPES: ReadonlySet<string> = new Set<string>([
  'ProgramCreated',
  'ProgramUpdated',
  'ProgramDeactivated',
  'ProgramReactivated',
]);

export const isProgramsModuleEvent = (u: unknown): u is ProgramsModuleEvent => {
  if (typeof u !== 'object' || u === null) return false;
  const candidate = u as { type?: unknown };
  return typeof candidate.type === 'string' && KNOWN_EVENT_TYPES.has(candidate.type);
};
