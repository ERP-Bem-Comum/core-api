import {
  KERNEL_PUBLIC_MESSAGES,
  publicErrorClassOf,
  publicMessageResolver,
  type PublicErrorClass,
} from '#src/shared/http/public-message.ts';

const NOT_FOUND_CODES: ReadonlySet<string> = new Set([
  'document-not-found',
  'timeline-document-not-found',
  'bank-statement-not-found',
  'statement-transaction-not-found',
  'reconciliation-not-found',
  'payable-not-found',
  'reconciliation-period-not-found',
  'source-file-not-found',
  'remittance-not-found',
  'remittance-file-not-found',
]);

const CONFLICT_CODES: ReadonlySet<string> = new Set([
  'document-duplicate-access-key',
  'document-duplicate-number',
  'invalid-state-transition',
  'document-version-conflict',
  'document-already-submitted',
  'document-already-exists',
  'payable-payment-conflict',
  'payable-reschedule-conflict',
  'payable-payment-undo-conflict',
  'payable-not-paid',
  'undo-requires-reason',
  'document-has-progressed-payable',
  'remittance-file-prefix-drift',
  'remittance-discard-requires-failure',
  'remittance-discard-requires-reason',
  'remittance-already-transmitted',
  'transaction-already-reconciled',
  'reconciliation-already-undone',
  'account-closed',
  'period-closed',
  'statement-has-reconciled-transactions',
  'period-not-closed',
  'counterpart-not-pending',
  'cedente-account-already-closed',
  'cedente-account-duplicate',
  'cedente-account-bank-data-locked',
  'cedente-account-not-closed',
  'cedente-account-not-closed-for-delete',
  'cedente-account-already-deleted',
  'cedente-convenio-already-set',
  'remittance-payables-already-held',
  'document-not-approved',
  'reclassification-requires-parent-payable',
  'reclassification-source-not-parent',
  'payment-method-already-changed',
  'payment-method-not-allowed-after-approval',
  'payment-barcode-not-editable',
  'document-edit-requires-approved-payables',
]);

const BAD_REQUEST_CODES: ReadonlySet<string> = new Set([
  'financial-ref-invalid',
  'partner-ref-invalid',
  'document-id-invalid',
  'user-ref-invalid',
  'malformed-statement',
  'unsupported-format',
  'empty-content',
  'reconciliation-id-invalid',
  'taxonomy-path-invalid',
  'invalid-period-range',
  'reconciliation-period-id-invalid',
  'unsupported-export-format',
  'cedente-account-id-invalid',
  'document-magic-bytes-mismatch',
  'empty-input',
  'remittance-id-invalid',
]);

const PAYLOAD_TOO_LARGE_CODES: ReadonlySet<string> = new Set([
  'source-too-large',
  'decompression-limit-exceeded',
]);

const UNAVAILABLE_CODES: ReadonlySet<string> = new Set([
  'document-repository-failure',
  'source-file-upload-failed',
  'timeline-repository-failure',
  'outbox-append-failed',
  'bank-statement-repository-failure',
  'reconciliation-repository-failure',
  'taxonomy-path-read-unavailable',
  'payable-view-failure',
  'cedente-account-store-unavailable',
  'cedente-account-history-unavailable',
  'suggestion-view-failure',
  'rejected-suggestion-repository-failure',
  'expected-counterpart-store-unavailable',
  'reconciliation-period-store-failure',
  'category-read-unavailable',
  'cost-center-read-unavailable',
  'program-read-unavailable',
  'payable-document-view-failure',
  'supplier-view-store-unavailable',
  'approver-authority-unavailable',
  'payable-summary-by-ids-view-failure',
  'remittance-preview-unavailable',
  'remittance-nsa-unavailable',
  'remittance-persist-failed',
  'remittance-upload-failed',
  'remittance-file-name-failed',
  'remittance-build-failed',
  'remittance-malformed-file',
  'remittance-file-corrupted',
  'remittance-repository-unavailable',
  'van-quarantine-unavailable',
  'document-identity-read-failure',
]);

/** Status HTTP para um slug interno de erro. */
export const writeErrorStatus = (code: string): number => {
  if (NOT_FOUND_CODES.has(code)) return 404;
  if (CONFLICT_CODES.has(code)) return 409;
  if (BAD_REQUEST_CODES.has(code)) return 400;
  if (PAYLOAD_TOO_LARGE_CODES.has(code)) return 413;
  if (UNAVAILABLE_CODES.has(code)) return 503;
  return 422;
};

/**
 * Colapsa o slug interno num `code` público estável (não revela o mecanismo interno).
 *
 * @param code - Slug interno do erro.
 * @returns A classe pública do status que {@link writeErrorStatus} dá ao slug.
 */
export const toPublicCode = (code: string): PublicErrorClass =>
  publicErrorClassOf(writeErrorStatus(code));

const SLUG_MESSAGES: Readonly<Record<string, string>> = {
  ...KERNEL_PUBLIC_MESSAGES,
  'remittance-payments-unavailable':
    'Há títulos sem os dados necessários para a remessa. Confira o pré-voo do lote antes de gerar.',
  'remittance-launch-form-unsupported':
    'A remessa inclui título cuja forma de pagamento ainda não é emitida no arquivo. Retire-o da seleção.',
  'remittance-mixed-payment-dates':
    'A seleção mistura vencimentos diferentes. Uma remessa é de um único dia — gere por vencimento.',
  'remittance-pix-requires-exclusive-file':
    'O Pix sai em remessa exclusiva: gere os títulos de Pix numa remessa e os demais em outra. Nada foi gerado e nenhum número de arquivo foi consumido.',
  'remittance-payables-already-held':
    'Há título já incluído em outra remessa. Atualize a lista e refaça a seleção.',
  'document-not-approved':
    'Há título não aprovado na seleção. Só títulos aprovados podem entrar em remessa — confira o pré-voo.',
  'remittance-not-found': 'Remessa não encontrada.',
  'remittance-discard-requires-failure':
    'Esta remessa não pode ser descartada agora. O arquivo ainda está no armazenamento da VAN e pode ser transmitido a qualquer momento — descartar liberaria os títulos para outra remessa enquanto o pagamento segue para o banco. Aguarde o desfecho do transporte.',
  'remittance-discard-requires-reason':
    'Informe o motivo do descarte. Descartar devolve os títulos para a fila, e o motivo é o que permite auditar depois por que um pagamento foi refeito.',
  'remittance-already-transmitted':
    'O agente já transmitiu esta remessa — ela não pode ser descartada. Confira o pagamento no site da instituição e, se algum título precisar sair da VAN, use a baixa manual.',
  'remittance-file-not-found':
    'O arquivo desta remessa não está no armazenamento da VAN — provavelmente é uma remessa antiga, já expurgada.',
  'remittance-file-prefix-drift':
    'O arquivo não está nos prefixos do contrato, e o armazenamento tem prefixo fora do combinado com o agente de transporte. A fronteira mudou: consulte o log do servidor, que nomeia o prefixo inesperado.',
  'remittance-file-corrupted':
    'O arquivo encontrado não confere com a remessa emitida (hash divergente). Nada foi entregue — não use este objeto como evidência do que foi enviado.',
  'remittance-id-invalid': 'Identificador de remessa inválido.',
  'cedente-convenio-missing':
    'A conta bancária selecionada está sem o convênio. Informe-o no cadastro da conta para gerar remessas.',
  'cedente-convenio-malformed':
    'O convênio da conta bancária selecionada não é numérico. Corrija-o no cadastro da conta.',
  'cedente-convenio-too-long':
    'O convênio da conta bancária selecionada tem mais de 6 dígitos. O banco lê apenas os 6 primeiros e descartaria o restante, processando a remessa sob outro convênio. Confirme o número junto ao banco e corrija-o no cadastro da conta.',
  'cedente-convenio-already-set':
    'Esta conta já tem convênio. Ele identifica o contrato junto ao banco e não pode ser trocado.',
  'cedente-agency-missing':
    'A conta bancária selecionada está sem a agência. Informe-a no cadastro da conta para gerar remessas.',
  'cedente-agency-malformed':
    'A agência da conta bancária selecionada não é um número de até 5 dígitos. Informe apenas os dígitos da agência, sem traço nem ponto — o dígito verificador tem campo próprio no cadastro.',
  'cedente-agency-digit-malformed':
    'O dígito verificador da agência precisa ser um único caractere (0 a 9, X ou P). Corrija-o no cadastro da conta.',
  'cedente-inscription-missing':
    'A conta bancária selecionada está sem o CNPJ/CPF da organização. Informe-o no cadastro da conta para gerar remessas.',
  'cedente-inscription-alphanumeric':
    'O CNPJ da organização tem letras (formato válido desde 07/2026), e o layout do banco ainda declara o campo como numérico. Nada a corrigir no cadastro: a forma de emissão precisa ser confirmada junto ao Bradesco antes de gerar esta remessa.',
  'document-not-found': 'Documento não encontrado.',
  'timeline-document-not-found': 'Documento não encontrado.',
  'document-version-conflict':
    'O documento foi modificado por outra operação. Atualize e tente novamente.',
  'document-already-submitted':
    'Este rascunho já foi concluído. Abra o documento para ver como ele ficou.',
  'document-already-exists': 'Já existe um documento com este identificador.',
  'payable-payment-conflict':
    'Este título já não estava aprovado quando a baixa foi gravada — outra operação o alterou antes. Atualize e confira se a baixa já foi registrada.',
  'payable-reschedule-conflict':
    'O vencimento deste título foi alterado por outra operação depois que esta tela foi carregada. Atualize e confira o vencimento atual antes de reagendar.',
  'payable-payment-undo-conflict':
    'Este título já não estava pago quando o desfazimento foi gravado — outra operação o alterou antes. Atualize e confira o status atual.',
  'payable-not-paid':
    'Só é possível desfazer a baixa de título com status Pago. Se ele está conciliado, desfaça a conciliação antes.',
  'undo-requires-reason':
    'Informe o motivo. Ele fica registrado no Histórico do documento e é o que permite auditar depois por que a etapa foi desfeita.',
  'document-has-progressed-payable':
    'Só é possível voltar para edição com todos os títulos do documento em Aprovado. Se algum está pago ou conciliado, desfaça antes a conciliação e a baixa, nesta ordem.',
  'payment-method-already-changed':
    'A forma de pagamento deste título já foi alterada depois da aprovação. Para pagar de outra forma, faça o pagamento por fora e registre a baixa manual.',
  'payment-method-not-allowed-after-approval':
    'Depois da aprovação, a forma de pagamento não pode passar para Boleto nem Guia de recolhimento. Escolha Pix, TED, Transferência ou outra forma sem código de barras.',
  'payment-barcode-not-editable':
    'O código de barras não pode ser alterado depois da aprovação. Para pagar de outro jeito, troque a forma de pagamento.',
  'document-edit-requires-approved-payables':
    'Só título com status Aprovado pode ser editado. Título transmitido ou pago não tem descrição, forma de pagamento nem categorização alteradas.',
  'invalid-state-transition': 'O documento não está no estado necessário para esta operação.',
  'financial-ref-invalid': 'Referência inválida: o valor informado não é um identificador válido.',
  'partner-ref-invalid': 'Referência de fornecedor inválida.',
  'document-id-invalid': 'Identificador de documento inválido.',
  'source-file-not-found': 'Documento sem arquivo anexado.',
  'document-incomplete':
    'Dados insuficientes: preencha os campos obrigatórios para lançar o documento.',
  'net-value-not-positive': 'O valor líquido do documento deve ser positivo.',
  'retention-not-allowed-for-type': 'Retenção não permitida para este tipo de documento.',
  'retention-type-invalid': 'Tipo de retenção inválido.',
  'retention-rate-invalid': 'Taxa de retenção inválida.',
  'retention-money-invalid': 'Valor monetário de retenção inválido.',
  'registered-tax-type-invalid': 'Tipo de imposto registrado inválido.',
  'registered-tax-rate-invalid': 'Taxa de imposto registrada inválida.',
  'registered-tax-money-invalid': 'Valor monetário de imposto registrado inválido.',
  'malformed-statement': 'Arquivo de extrato malformado: não foi possível interpretar o conteúdo.',
  'unsupported-format': 'Formato de extrato não suportado (esperado OFX ou CSV).',
  'empty-content': 'O conteúdo do extrato está vazio.',
  'empty-statement': 'O extrato não contém nenhuma transação para importar.',
  'bank-statement-not-found': 'Extrato bancário não encontrado.',
  'statement-transaction-not-found': 'Transação de extrato não encontrada.',
  'reconciliation-not-found': 'Conciliação não encontrada.',
  'cedente-account-not-found': 'Conta-cedente não encontrada.',
  'cedente-account-closed': 'A conta-cedente está encerrada e não pode ser usada para pagamento.',
  'cedente-account-duplicate':
    'Já existe uma conta-cedente com esta chave bancária (banco/agência/conta/dígito) — e ela pode estar ENCERRADA. Localize-a no filtro de encerradas e escolha reabrir, se quiser voltar a usá-la, ou excluir, para liberar estes dados para um cadastro novo.',
  'cedente-account-already-closed': 'A conta-cedente já está encerrada.',
  'cedente-account-not-closed':
    'Esta conta-cedente não está encerrada, então não há o que reabrir. Se ela foi excluída, não há como voltar atrás — cadastre-a novamente.',
  'cedente-account-not-closed-for-delete':
    'Só é possível excluir uma conta-cedente já encerrada. Encerre-a primeiro — a exclusão não tem volta, e por isso exige os dois passos.',
  'cedente-account-already-deleted':
    'Esta conta-cedente já foi excluída. O histórico dela continua disponível, mas ela não volta ao cadastro — para usar estes dados bancários de novo, faça um cadastro novo.',
  'cedente-account-bank-data-locked':
    'A conta-cedente já tem histórico: os dados bancários não podem mais ser alterados.',
  'invalid-account-type': 'Tipo de conta inválido (esperado: corrente, poupanca ou investimento).',
  'opening-balance-requires-date': 'Saldo de abertura e data do saldo devem ser informados juntos.',
  'cedente-account-id-invalid': 'Identificador de conta-cedente inválido.',
  'payable-not-found': 'Um ou mais títulos informados não foram encontrados.',
  'paid-at-in-future': 'A data de pagamento não pode ser futura.',
  'invalid-access-key': 'Chave de acesso inválida: informe os 44 dígitos da DANFE.',
  'access-key-required-for-danfe': 'A chave de acesso (44 dígitos) é obrigatória para DANFE.',
  'document-duplicate-access-key': 'Já existe um documento lançado com esta chave de acesso.',
  'document-duplicate-number':
    'Já existe um documento lançado com este fornecedor, tipo, número e série.',
  'invalid-competencia': 'Competência inválida: informe o mês no formato AAAA-MM.',
  'transaction-already-reconciled': 'A transação já está conciliada.',
  'reconciliation-already-undone': 'A conciliação já foi desfeita.',
  'account-closed': 'A conta-cedente está encerrada: não é possível conciliar.',
  'account-not-found': 'A conta-cedente informada não existe.',
  'title-not-paid': 'Só é possível conciliar títulos no estado Pago.',
  'reconciliation-not-balanced':
    'O fechamento não bate: a soma dos títulos mais a diferença deve igualar o valor da transação.',
  'difference-sign-invalid':
    'O sinal da diferença é incoerente com o tratamento: desconto/parcial devem ser negativos; juros/multa/tarifa, positivos.',
  'empty-reconciliation': 'Informe ao menos um título para conciliar.',
  'reconciliation-id-invalid': 'Identificador de conciliação inválido.',
  'counterpart-not-found': 'A contrapartida esperada informada não foi encontrada.',
  'counterpart-not-pending': 'A contrapartida esperada já foi casada ou descartada.',
  'counterpart-account-mismatch':
    'A transação não pertence à conta de destino da contrapartida esperada.',
  'counterpart-value-mismatch': 'O valor da transação não confere com o da contrapartida esperada.',
  'counterpart-value-invalid': 'O valor da contrapartida esperada deve ser positivo.',
  'counterpart-same-account': 'A conta de destino não pode ser igual à de origem.',
  'manual-entry-value-not-positive': 'O valor do lançamento manual deve ser positivo.',
  'manual-entry-classification-required':
    'Informe categoria e centro de custo para conciliar (obrigatório, exceto em transferência, aplicação e resgate).',
  'empty-batch': 'Informe ao menos uma transação para o lote.',
  'taxonomy-path-invalid':
    'A classificação informada não corresponde a um caminho válido e ativo do plano orçamentário: refaça a seleção (Programa → Plano → Centro de Custo → Categoria → Subcategoria).',
  'reclassification-requires-parent-payable':
    'Para reclassificar, selecione o título líquido: os títulos de imposto recebem a classificação por cascata.',
  'reclassification-source-not-parent':
    'A classificação só pode ser editada pelo título líquido — o imposto retido a recebe por cascata.',
  'taxonomy-path-read-unavailable': 'Erro ao consultar a árvore do plano orçamentário.',
  'period-has-pending-transactions':
    'O período tem transações pendentes: concilie ou justifique todas antes de fechar.',
  'invalid-period-range': 'Intervalo de período inválido: a data inicial deve ser ≤ a final.',
  'period-closed': 'O período está fechado: não é possível importar/conciliar/desfazer nele.',
  'period-not-closed': 'O período não está fechado: não é possível reabri-lo.',
  'reconciliation-period-not-found': 'Período de conciliação não encontrado.',
  'reconciliation-period-id-invalid': 'Identificador de período inválido.',
  'unsupported-export-format': 'Formato de exportação não suportado (esperado OFX ou CSV).',
  'payable-document-view-failure': 'Erro ao consultar documentos dos títulos.',
  'supplier-view-store-unavailable': 'Erro ao consultar read-model de fornecedores.',
  'approver-not-found': 'O aprovador informado não foi encontrado.',
  'approver-missing-permission': 'O aprovador informado não tem permissão de aprovação.',
  'approver-limit-exceeded': 'O aprovador não possui alçada suficiente para este valor.',
  'approver-authority-unavailable':
    'Não foi possível consultar a alçada do aprovador. Tente novamente.',
  'no-approver-with-sufficient-limit': 'Nenhum aprovador com alçada suficiente para este valor.',
  'payable-summary-by-ids-view-failure': 'Erro ao consultar resumo de títulos em lote.',
};

const resolvePublicMessage = publicMessageResolver(SLUG_MESSAGES);

/** Mensagem PT-BR ao humano para um slug; fallback por `code` público. */
export const toPublicMessage = (code: string): string =>
  resolvePublicMessage(code, writeErrorStatus(code));
