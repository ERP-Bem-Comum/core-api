import type { Clock } from '../ports/clock.ts';
import { utcCalendarDayOf } from './utc-calendar-day.ts';

/**
 * Relógio do sistema.
 * @returns O `Clock` em que `now()` devolve o instante atual e `today()` o dia UTC dele.
 */
export const ClockReal = (): Clock => ({
  now: () => new Date(),
  today: () => utcCalendarDayOf(new Date()),
});
