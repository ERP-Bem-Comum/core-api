import * as z from 'zod/v4';

const UUID_V4_MESSAGE = 'Identificador inválido: esperado UUID v4';

/**
 * Schema de UUID v4. Encadeie `.meta({ description })`, `.optional()` e `.nullable()` no
 * ponto de uso, como em qualquer schema Zod.
 */
export const uuidV4 = (): z.ZodUUID => z.uuidv4({ error: UUID_V4_MESSAGE });
