import { withEventLogSink } from '#src/shared/observability/event-log.ts';

export type CapturedEvent = Readonly<Record<string, unknown>>;

export type EventCapture<T> = Readonly<{
  result: T;
  lines: readonly string[];
  events: readonly CapturedEvent[];
}>;

export const FIXED_EVENT_TIME = 1_765_200_000_000;

export const captureEvents = async <T>(fn: () => T | Promise<T>): Promise<EventCapture<T>> => {
  const lines: string[] = [];
  const result = await withEventLogSink(
    {
      write: (line) => {
        lines.push(line);
      },
      now: () => FIXED_EVENT_TIME,
    },
    fn,
  );
  return {
    result,
    lines,
    events: lines.map((line) => JSON.parse(line) as CapturedEvent),
  };
};
