import * as z from 'zod/v4';

const UUID_V4_MESSAGE = 'Identificador inválido: esperado UUID v4';

/** Schema de UUID v4. */
export const uuidV4 = (): z.ZodUUID => z.uuidv4({ error: UUID_V4_MESSAGE });
