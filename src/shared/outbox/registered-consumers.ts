/** As cinco tabelas de outbox do repositório. */
export type OutboxName =
  | 'ctr_outbox'
  | 'par_outbox'
  | 'fin_outbox'
  | 'auth_outbox'
  | 'par_email_outbox';

const loggerConsumerId = (
  env: Readonly<Record<string, string | undefined>>,
  fallback: string,
): string => {
  const fromEnv = env['OUTBOX_CONSUMER_ID'];
  return fromEnv !== undefined && fromEnv !== '' ? fromEnv : fallback;
};

/**
 * Consumidores registrados de cada outbox, resolvidos contra o ambiente.
 *
 * Recebe `env` por parâmetro (nunca lê `process.env` direto) porque é assim que o resto do
 * composition root deste repositório funciona, e porque torna o mapa testável sem variável global.
 */
export const registeredConsumers = (
  env: Readonly<Record<string, string | undefined>>,
): Readonly<Record<OutboxName, readonly string[]>> => ({
  ctr_outbox: [loggerConsumerId(env, 'outbox-logger-default'), 'partners-contract-count'],
  par_outbox: [loggerConsumerId(env, 'partners-outbox-logger-default'), 'financial-supplier-view'],
  fin_outbox: ['financial-payable-view'],
  auth_outbox: ['notifications-email-dispatch'],
  par_email_outbox: ['notifications-email-dispatch'],
});
