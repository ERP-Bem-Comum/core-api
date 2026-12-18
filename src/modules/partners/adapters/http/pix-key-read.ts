import * as z from 'zod/v4';

import {
  type PixKey,
  pixKeyNeedsCorrection,
} from '#src/modules/partners/domain/shared/payment-target.ts';

/** A chave Pix na resposta de detalhe dos cadastros, com o aviso de correção. */
export const pixKeyReadSchema = z.object({
  keyType: z.enum(['cpf', 'cnpj', 'email', 'phone', 'random-key']),
  key: z.string(),
  needsCorrection: z.boolean().meta({
    description:
      'true quando a chave gravada não passa na validação do cadastro e o usuário precisa corrigi-la',
  }),
});

/** A chave Pix como sai na resposta de detalhe. */
export type PixKeyReadDto = z.infer<typeof pixKeyReadSchema>;

/**
 * Converte a chave gravada para a resposta de detalhe, dizendo se o usuário precisa corrigi-la.
 * @param pixKey - Chave do cadastro, ou `null` quando não há chave.
 * @returns A chave com `needsCorrection`, ou `null` quando não há chave.
 * @see tests/modules/partners/adapters/http/partner-dtos.test.ts
 */
export const pixKeyToReadDto = (pixKey: PixKey | null): PixKeyReadDto | null =>
  pixKey === null
    ? null
    : {
        keyType: pixKey.keyType,
        key: pixKey.key,
        needsCorrection: pixKeyNeedsCorrection(pixKey),
      };
