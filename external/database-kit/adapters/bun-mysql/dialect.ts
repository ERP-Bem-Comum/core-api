import type { Dialect } from '../../core/database.ts';

const quote = (identifier: string): string => `\`${identifier.replaceAll('`', '``')}\``;

export const dialect: Dialect = {
  quote,
  escapeLike: (term) => term.replace(/[\\%_]/g, (character) => `\\${character}`),
  upsert: (_by, update) =>
    `AS new_row ON DUPLICATE KEY UPDATE ${update.map((name) => `${quote(name)} = new_row.${quote(name)}`).join(', ')}`,
};
