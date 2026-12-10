export type NiboTransactionType = 'Lançamento' | 'Transferência';

export type NiboExportRow = Readonly<{
  transactionType: NiboTransactionType;
  contactName: string;
  description: string;
  category: string;
  /** Centavos com sinal: negativo = pagamento/despesa, positivo = recebimento/receita. */
  valueCents: number;
  dueDate: Date | null;
  forecastDate: Date | null;
  competencia: Date | null;
  costCenter: string;
  favorite: 'Sim' | 'Não';
  contactType: string;
  reference: string;
  /** Apelido da conta; em Transferência = conta destino. */
  account: string;
  paymentDate: Date | null;
  annotation: string;
}>;

export type NiboExporter = Readonly<{
  export: (rows: readonly NiboExportRow[]) => string;
}>;
