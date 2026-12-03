import { writeFile, appendFile } from 'node:fs/promises';
import process from 'node:process';

import { ok } from '../../../../shared/primitives/result.ts';
import type { EventDelivery, ProcessedEvent } from '../../application/ports/event-delivery.ts';

type LogLine = Readonly<{
  eventId: string;
  eventType: string;
  schemaVersion: number;
  deliveredAt: string;
  payload: ProcessedEvent;
}>;

/**
 * Adapter default para EventDelivery — escreve JSONL em stdout e,
 * opcionalmente, em arquivo.
 *
 * Formato de cada linha:
 * ```json
 * { "eventId": "...", "eventType": "...", "schemaVersion": 1, "deliveredAt": "ISO", "payload": { ... } }
 * ```
 *
 * Casos de uso:
 * - Default antes de módulos consumidores existirem (decisão D5 do plano Outbox).
 * - Auditoria em dev/staging: `pnpm run cli:contracts -- ... 2>&1 | grep eventType`.
 *
 * Erros de I/O no arquivo são silenciados (best-effort) — o evento não pode
 * bloquear o worker por falha de log em disco. O stdout é sempre tentado.
 *
 * Sempre retorna `ok(undefined)` — o logger não rejeita eventos.
 */
export const LoggerEventDelivery = (consumerId: string, logPath?: string): EventDelivery => ({
  consumerId,
  deliver: async (event: ProcessedEvent) => {
    const line: LogLine = {
      eventId: event.eventId,
      eventType: event.eventType,
      schemaVersion: event.schemaVersion,
      deliveredAt: new Date().toISOString(),
      payload: event,
    };

    const jsonl = JSON.stringify(line) + '\n';

    process.stdout.write(jsonl);

    if (logPath !== undefined) {
      await appendFile(logPath, jsonl, 'utf8').catch(() => undefined);
    }

    return ok(undefined);
  },
});

/**
 * Cria (ou trunca) o arquivo de log antes de iniciar o worker.
 * Exposto para uso em testes que precisam de um arquivo limpo.
 */
export const createLogFile = async (logPath: string): Promise<void> => {
  await writeFile(logPath, '', 'utf8');
};
