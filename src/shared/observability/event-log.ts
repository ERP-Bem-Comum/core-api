import { AsyncLocalStorage } from 'node:async_hooks';
import process from 'node:process';

import { currentCorrelationId } from './correlation.ts';

export type EventLevel = 'info' | 'warn' | 'error';

export type EventFields = Readonly<Record<string, string | number | boolean | null>>;

export type LogEvent = Readonly<{
  level: EventLevel;
  scope: string;
  event: string;
  message: string;
  fields?: EventFields;
}>;

export type EventLogSink = Readonly<{
  write: (line: string) => void;
  now: () => number;
}>;

const PINO_LEVEL: Readonly<Record<EventLevel, number>> = { info: 30, warn: 40, error: 50 };

const processSink: EventLogSink = {
  write: (line) => {
    process.stderr.write(line);
  },
  now: () => Date.now(),
};

const scopedSink = new AsyncLocalStorage<EventLogSink>();

const FIXED_KEYS: ReadonlySet<string> = new Set([
  'level',
  'time',
  'scope',
  'event',
  'correlationId',
  'msg',
]);

const withoutFixedKeys = (fields: EventFields | undefined): EventFields =>
  Object.fromEntries(Object.entries(fields ?? {}).filter(([key]) => !FIXED_KEYS.has(key)));

const lineOf = (event: LogEvent, time: number, correlationId: string | undefined): string =>
  `${JSON.stringify({
    level: PINO_LEVEL[event.level],
    time,
    ...withoutFixedKeys(event.fields),
    scope: event.scope,
    event: event.event,
    ...(correlationId === undefined ? {} : { correlationId }),
    msg: event.message,
  })}\n`;

export const withEventLogSink = <T>(sink: EventLogSink, fn: () => T): T => scopedSink.run(sink, fn);

export const recordEvent = (event: LogEvent): void => {
  const sink = scopedSink.getStore() ?? processSink;
  sink.write(lineOf(event, sink.now(), currentCorrelationId()));
};

export const recordFailure = (scope: string, operation: string, cause: unknown): void => {
  recordEvent({
    level: 'error',
    scope,
    event: 'operation-failed',
    message: `${operation} falhou`,
    fields: { operation, cause: String(cause) },
  });
};
