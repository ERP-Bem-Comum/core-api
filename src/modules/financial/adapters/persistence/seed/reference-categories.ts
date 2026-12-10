export type ReferenceCategorySeed = Readonly<{
  id: string;
  name: string;
  group: string;
  parentId?: string;
  costCenterId?: string;
}>;

export const REFERENCE_CATEGORY_SEED: readonly ReferenceCategorySeed[] = [
  { id: 'f1ca7e90-0000-4000-8000-000000000001', name: 'Aluguel', group: 'despesa' },
  { id: 'f1ca7e90-0000-4000-8000-000000000002', name: 'Folha de pagamento', group: 'despesa' },
  { id: 'f1ca7e90-0000-4000-8000-000000000003', name: 'Tarifas bancárias', group: 'despesa' },
  { id: 'f1ca7e90-0000-4000-8000-000000000004', name: 'Materiais e insumos', group: 'despesa' },
  { id: 'f1ca7e90-0000-4000-8000-000000000005', name: 'Serviços de terceiros', group: 'despesa' },
  { id: 'f1ca7e90-0000-4000-8000-000000000006', name: 'Doações', group: 'receita' },
  { id: 'f1ca7e90-0000-4000-8000-000000000007', name: 'Captação de recursos', group: 'receita' },
  { id: 'f1ca7e90-0000-4000-8000-000000000008', name: 'Convênios e subvenções', group: 'receita' },
  { id: 'f1ca7e90-0000-4000-8000-000000000009', name: 'Rendimentos financeiros', group: 'receita' },
  { id: 'f1ca7e90-0000-4000-8000-000000000010', name: 'Ajuste de conciliação', group: 'ajuste' },
  { id: 'f1ca7e90-0000-4000-8000-000000000011', name: 'Estorno', group: 'ajuste' },
];
