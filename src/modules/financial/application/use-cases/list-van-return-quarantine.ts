import { type Result, ok } from '../../../../shared/primitives/result.ts';
import type {
  QuarantinedObject,
  VanReturnQuarantineError,
  VanReturnQuarantineStore,
} from '../ports/van-return-quarantine-store.ts';

export type ListVanReturnQuarantineDeps = Readonly<{ quarantine: VanReturnQuarantineStore }>;

export type ListVanReturnQuarantineInput = Readonly<{ includeReleased: boolean }>;

export type ListVanReturnQuarantineOutput = Readonly<{
  items: readonly QuarantinedObject[];
  total: number;
}>;

/** A CONSULTA da quarentena — o que fecha o "consultável" da DoD. */
export const listVanReturnQuarantine =
  (deps: ListVanReturnQuarantineDeps) =>
  async (
    input: ListVanReturnQuarantineInput,
  ): Promise<Result<ListVanReturnQuarantineOutput, VanReturnQuarantineError>> => {
    const found = await deps.quarantine.list({ includeReleased: input.includeReleased });
    if (!found.ok) return found;
    return ok({ items: found.value, total: found.value.length });
  };
