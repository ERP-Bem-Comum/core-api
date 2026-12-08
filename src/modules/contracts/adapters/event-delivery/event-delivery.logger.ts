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

/** Adapter default para EventDelivery — escreve JSONL em stdout e, opcionalmente, em arquivo. */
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

/** Cria (ou trunca) o arquivo de log antes de iniciar o worker. */
export const createLogFile = async (logPath: string): Promise<void> => {
  await writeFile(logPath, '', 'utf8');
};
