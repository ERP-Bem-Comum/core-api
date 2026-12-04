/** A largura do campo `G101` (Segmento B, colunas 128-226) na modalidade Pix. */
export const PIX_KEY_MAX_WIDTH = 99;

/** Os tipos de chave que o emissor sabe traduzir para o domínio `G100` (Forma de Iniciação). */
export const PAYABLE_PIX_KEY_TYPES = ['phone', 'email', 'cpf', 'cnpj', 'random-key'] as const;

/** O tipo de chave estreitado ao que é pagável. */
export type PayablePixKeyType = (typeof PAYABLE_PIX_KEY_TYPES)[number];

const payableKeyTypes: ReadonlySet<string> = new Set(PAYABLE_PIX_KEY_TYPES);

/** "O emissor sabe traduzir este tipo de chave?" — e SÓ isso. */
export const isPayablePixKeyType = (keyType: string): boolean => payableKeyTypes.has(keyType);

/** "Esta chave cabe no campo do arquivo?" */
export const pixKeyFitsField = (key: string): boolean => key.trim().length <= PIX_KEY_MAX_WIDTH;
