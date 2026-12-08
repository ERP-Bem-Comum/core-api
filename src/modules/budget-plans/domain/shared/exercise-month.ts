import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Brand } from '../../../../shared/primitives/brand.ts';

export type ExerciseMonth = Brand<number, 'ExerciseMonth'>;
export type ExerciseMonthError = 'exercise-month-invalid';

const FIRST = 1;
const LAST = 12;

const isWithinExercise = (raw: number): boolean =>
  Number.isInteger(raw) && raw >= FIRST && raw <= LAST;

export const parse = (raw: number): Result<ExerciseMonth, ExerciseMonthError> =>
  isWithinExercise(raw) ? ok(raw as ExerciseMonth) : err('exercise-month-invalid');

export const rehydrate = (raw: number): Result<ExerciseMonth, ExerciseMonthError> => parse(raw);
