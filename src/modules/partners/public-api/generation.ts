import * as PlainDate from '#src/shared/kernel/plain-date.ts';
import {
  type CategoryCount,
  NOT_AVAILABLE_ID,
  OTHERS_ID,
  notAvailable,
} from './collaborator-demographics.ts';

/**
 * Template zerado da distribuição geracional, no molde de `AGE_RANGE_CATEGORIES` (id + label +
 * count). `OUTROS` NÃO entra no template — é residual, acrescentado só quando há gente nele (igual
 * ao `distribute` dos demográficos). `NA` é bucket próprio do template.
 */
export const GENERATION_CATEGORIES: readonly CategoryCount[] = [
  { id: 'BOOMER', label: 'Baby Boomer', count: 0 },
  { id: 'GEN_X', label: 'Geração X', count: 0 },
  { id: 'MILLENNIAL', label: 'Millennial', count: 0 },
  { id: 'GEN_Z', label: 'Geração Z', count: 0 },
  notAvailable,
];

/**
 * Deriva o CÓDIGO da geração a partir da data de nascimento. `null` → `NA`; ano fora dos recortes
 * Pew → `OUTROS`. NUNCA devolve `null` — o contrato do campo `generation` é `string`.
 */
export const generationIdOf = (birth: Date | null): string => {
  if (birth === null) return NOT_AVAILABLE_ID;
  const birthDate = PlainDate.fromDate(birth);
  if (!birthDate.ok) return NOT_AVAILABLE_ID;
  const { year } = birthDate.value;
  if (year >= 1946 && year <= 1964) return 'BOOMER';
  if (year >= 1965 && year <= 1980) return 'GEN_X';
  if (year >= 1981 && year <= 1996) return 'MILLENNIAL';
  if (year >= 1997 && year <= 2012) return 'GEN_Z';
  return OTHERS_ID;
};
