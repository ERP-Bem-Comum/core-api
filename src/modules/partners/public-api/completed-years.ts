import type { PlainDate } from '#src/shared/kernel/plain-date.ts';

export const completedYears = (birth: PlainDate, reference: PlainDate): number => {
  const difference = reference.year - birth.year;
  const hadBirthday =
    reference.month > birth.month ||
    (reference.month === birth.month && reference.day >= birth.day);
  return hadBirthday ? difference : difference - 1;
};
