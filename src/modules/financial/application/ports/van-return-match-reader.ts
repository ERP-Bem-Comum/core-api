import type { Result } from '../../../../shared/primitives/result.ts';

/** Lookup do que NÓS enviamos, pela chave que escrevemos no arquivo. */
export type RemittanceDocumentRef = Readonly<{
  /** G064, exatamente como foi gravado na remessa. */
  yourNumber: string;
  remittanceId: string;
  /** O TÍTULO que o banco confirmou — a unidade em que o pagamento de fato acontece. */
  payableId: string;
  /** A nota de origem, para dizer ao operador de onde veio — não é a unidade de baixa. */
  documentId: string;
  /** Nome do arquivo de remessa — o que permite dizer ao operador de qual envio aquilo veio. */
  fileName: string;
}>;

export type VanReturnMatchError = 'van-return-match-unavailable';

export type VanReturnMatchReader = Readonly<{
  /** Os vínculos conhecidos entre as chaves pedidas. */
  findByYourNumbers: (
    yourNumbers: readonly string[],
  ) => Promise<Result<readonly RemittanceDocumentRef[], VanReturnMatchError>>;
}>;
