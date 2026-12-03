import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { confirmTransmitted, markFailed } from '../../domain/remittance/remittance.ts';
import type { RemittanceRepository } from '../ports/remittance-repository.ts';
import type { VanStatusReader } from '../ports/van-status-reader.ts';
import type { VanStoragePort } from '../ports/van-storage.ts';

export type ConfirmRemittanceDeps = Readonly<{
  storage: VanStoragePort;
  statusReader: VanStatusReader;
  remittances: RemittanceRepository;
}>;

export type ConfirmRemittanceOutput = Readonly<{
  confirmed: readonly string[];
  failed: readonly string[];
  ignored: readonly string[];
  unmatched: readonly string[];
  unreadable: readonly string[];
  conflicted: readonly string[];
  /**
   * Chaves que a varredura leu e não conseguiu persistir (#782).
   *
   * Carrega a CHAVE, não o nome do arquivo: é a chave que identifica o objeto no bucket, e é por ela
   * que se investiga. Carrega o erro junto porque, sem ele, o diagnóstico vira adivinhação — o
   * sintoma anterior era uma linha a cada 5 minutos dizendo que "a varredura falhou", sem dizer onde.
   */
  persistFailed: readonly VanStatusPersistFailure[];
}>;

export type VanStatusPersistFailure = Readonly<{ key: string; error: string }>;

/**
 * O ÚNICO erro que aborta a varredura — e a restrição é a correção (#782).
 *
 * `van-status-unavailable` significa "não consegui listar o prefixo": não há o que percorrer, e
 * insistir por chave não faria sentido. Falha ao persistir UMA chave é outra categoria e não sobe
 * mais para cá; vai para `persistFailed` e a varredura continua. A distinção precisa sobreviver a
 * qualquer refatoração: fundir as duas devolve o bloqueio que esta issue removeu.
 */
export type ConfirmRemittanceError = 'van-status-unavailable';

export const confirmRemittance =
  (deps: ConfirmRemittanceDeps) =>
  async (): Promise<Result<ConfirmRemittanceOutput, ConfirmRemittanceError>> => {
    const keys = await deps.storage.listStatus();
    if (!keys.ok) return err('van-status-unavailable');

    const confirmed: string[] = [];
    const failed: string[] = [];
    const ignored: string[] = [];
    const unmatched: string[] = [];
    const unreadable: string[] = [];
    const conflicted: string[] = [];
    const persistFailed: VanStatusPersistFailure[] = [];

    for (const key of keys.value) {
      const content = await deps.storage.getText(key);
      if (!content.ok) {
        unreadable.push(key);
        continue;
      }

      const status = deps.statusReader.parse(key, content.value);
      if (!status.ok) {
        unreadable.push(key);
        continue;
      }

      if (status.value.kind !== 'remittance') {
        ignored.push(key);
        continue;
      }

      const found = await deps.remittances.findByFileName(status.value.fileName);
      if (!found.ok) {
        persistFailed.push({ key, error: found.error });
        continue;
      }
      if (found.value === null) {
        unmatched.push(status.value.fileName);
        continue;
      }

      const transmitted = deps.statusReader.wasTransmitted(status.value);
      const decided = transmitted
        ? confirmTransmitted(found.value, status.value.executedAt, status.value.detail)
        : markFailed(found.value, status.value.executedAt, status.value.detail);

      if (!decided.ok) {
        conflicted.push(status.value.fileName);
        continue;
      }

      if (decided.value.remittance !== found.value) {
        const saved = await deps.remittances.save(decided.value.remittance, decided.value.events);
        if (!saved.ok) {
          persistFailed.push({ key, error: saved.error });
          continue;
        }
      }

      (transmitted ? confirmed : failed).push(status.value.fileName);
    }

    return ok({ confirmed, failed, ignored, unmatched, unreadable, conflicted, persistFailed });
  };
