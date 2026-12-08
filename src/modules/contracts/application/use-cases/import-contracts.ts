import { type Result, ok } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';
import { isValidCnpj } from '#src/shared/kernel/cnpj.ts';
import { buildContract } from './create-contract.ts';
import type { BuildContractError, BuildContractInput } from './create-contract.ts';
import type {
  ContractRepository,
  ContractRepositoryError,
} from '../../domain/contract/repository.ts';
import {
  parseSequentialNumber,
  formatSequentialNumber,
} from '../../domain/contract/sequential-number.ts';

export type ImportContractRow = Readonly<{
  numero: string;
  titulo: string;
  objetivo: string;
  assinadoEm: string;
  valorCentavos: string;
  inicio: string;
  fim: string | null;
  cnpj?: string;
  contractorType?: string;
  contractorId?: string;
}>;

export type ImportRowError =
  | BuildContractError
  | 'contract-sequential-number-duplicated'
  | 'import-cnpj-invalid';

export type ImportContractFailure = Readonly<{
  index: number;
  numero: string;
  error: ImportRowError;
}>;

export type ImportContractsReport = Readonly<{
  total: number;
  succeeded: number;
  failed: number;
  dryRun: boolean;
  failures: readonly ImportContractFailure[];
}>;

export type ImportContractsCommand = Readonly<{
  rows: readonly ImportContractRow[];
  dryRun: boolean;
}>;

type Deps = Readonly<{
  contractRepo: ContractRepository;
  clock: Clock;
}>;

const toCreateCommand = (row: ImportContractRow, sequentialNumber: string): BuildContractInput => ({
  sequentialNumber,
  title: row.titulo,
  objective: row.objetivo,
  signedAt: row.assinadoEm,
  originalValueCents: Number(row.valorCentavos),
  originalPeriodStart: row.inicio,
  originalPeriodEnd: row.fim,
  contractorType: row.contractorType ?? '',
  contractorId: row.contractorId ?? '',
});

export const importContracts =
  (deps: Deps) =>
  async (
    cmd: ImportContractsCommand,
  ): Promise<Result<ImportContractsReport, ContractRepositoryError>> => {
    const failures: ImportContractFailure[] = [];
    const seen = new Set<string>();
    let succeeded = 0;

    for (const [i, row] of cmd.rows.entries()) {
      const index = i + 1;

      if (row.cnpj !== undefined && row.cnpj !== '' && !isValidCnpj(row.cnpj)) {
        failures.push({ index, numero: row.numero, error: 'import-cnpj-invalid' });
        continue;
      }

      const builtInitial = buildContract(toCreateCommand(row, row.numero));
      if (!builtInitial.ok) {
        failures.push({ index, numero: row.numero, error: builtInitial.error });
        continue;
      }

      if (cmd.dryRun) {
        succeeded += 1;
        continue;
      }

      const targetYear = builtInitial.value.contract.originalPeriod.start.year;
      const parsed = parseSequentialNumber(row.numero);

      const finalNumber =
        parsed !== null ? formatSequentialNumber(parsed.seq, targetYear) : row.numero;

      if (seen.has(finalNumber)) {
        failures.push({
          index,
          numero: row.numero,
          error: 'contract-sequential-number-duplicated',
        });
        continue;
      }

      const existing = await deps.contractRepo.findBySequentialNumber(finalNumber);
      if (!existing.ok) return existing;
      if (existing.value !== null) {
        failures.push({
          index,
          numero: row.numero,
          error: 'contract-sequential-number-duplicated',
        });
        continue;
      }

      const built =
        finalNumber === row.numero
          ? builtInitial
          : buildContract(toCreateCommand(row, finalNumber));
      if (!built.ok) {
        failures.push({ index, numero: row.numero, error: built.error });
        continue;
      }

      seen.add(finalNumber);

      const saved = await deps.contractRepo.create(built.value.contract, [built.value.event]);
      if (!saved.ok) return saved;

      succeeded += 1;
    }

    return ok({
      total: cmd.rows.length,
      succeeded,
      failed: failures.length,
      dryRun: cmd.dryRun,
      failures,
    });
  };
