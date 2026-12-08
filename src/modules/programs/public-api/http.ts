export { programsHttpPlugin } from '../adapters/http/plugin.ts';
export type { ProgramsHttpHooks } from '../adapters/http/plugin.ts';
export { buildProgramsHttpDeps } from '../adapters/http/composition.ts';
export type {
  ProgramsHttpDeps,
  ProgramsCompositionConfig,
  ProgramsDriver,
} from '../adapters/http/composition.ts';
export { PROGRAM_PERMISSION } from './permissions.ts';
export type { ProgramPermission } from './permissions.ts';
export { readProgramsLogoConfig } from '../adapters/http/logo-storage-config.ts';
