import type { Capability } from './workloads.ts';

/** Como a composição escolhe este adapter entre os que atendem a mesma capacidade. */
export type AdapterSelector = Readonly<{
  /** Variável que carrega a escolha. */
  env: string;
  /** Valor que seleciona ESTE adapter. */
  value: string;
}>;

/** Um adapter concreto de uma capacidade, com o ambiente que ele — e só ele — exige. */
export type CapabilityAdapter = Readonly<{
  /** Nome do adapter como o código o chama. */
  name: string;
  /** A capacidade que ele atende. */
  capability: Capability['kind'];
  /**
   * Como ele é selecionado. Ausente = adapter fixo da capacidade, e aí o ambiente dele pertence à
   * unidade, não a este registro.
   */
  selectedBy?: AdapterSelector;
  /** Exigidas por ele, não-vazias. Ausência derruba o processo QUANDO ele é o escolhido. */
  env: readonly string[];
  /** Lidas por ele com substituto no código. */
  envWithDefault: readonly string[];
  /** Arquivo que valida o ambiente dele e devolve `Result` — onde a exigência é enforçada. */
  validatedBy: string;
  /** Por que nenhum composition root o seleciona, quando é o caso. */
  notComposed?: string;
}>;

export const CAPABILITY_ADAPTERS: readonly CapabilityAdapter[] = [
  {
    name: 'nodemailer-smtp',
    capability: 'smtp',
    selectedBy: { env: 'EMAIL_PROVIDER', value: 'smtp' },
    env: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS'],
    envWithDefault: ['SMTP_POOL', 'SMTP_MAX_CONNS', 'SMTP_REQUIRE_TLS'],
    validatedBy: 'modules/notifications/adapters/email/nodemailer-config.ts',
  },
  {
    name: 'resend-http',
    capability: 'smtp',
    selectedBy: { env: 'EMAIL_PROVIDER', value: 'resend' },
    env: ['RESEND_API_KEY'],
    envWithDefault: [],
    validatedBy: 'modules/notifications/adapters/email/resend-config.ts',
  },
  {
    name: 'email-in-memory',
    capability: 'smtp',
    selectedBy: { env: 'EMAIL_PROVIDER', value: 'memory' },
    env: [],
    envWithDefault: [],
    validatedBy: 'modules/notifications/adapters/email/email-config.ts',
  },
  {
    name: 'magalu-object-storage',
    capability: 's3-compat',
    env: ['MAGALU_REGION', 'MAGALU_BUCKET', 'MAGALU_ACCESS_KEY_ID', 'MAGALU_SECRET_ACCESS_KEY'],
    envWithDefault: [],
    validatedBy: 'modules/contracts/adapters/storage/magalu-cloud-config.ts',
    notComposed:
      'O adapter existe e é exportado pelo `public-api` do `contracts`, mas nenhum composition root o instancia — o comentário em `public-api/index.ts:36` ainda o anuncia como trabalho futuro, com o export já feito na linha 58. ⚠️ O ambiente da Magalu não recebe dado real nem pessoal (ADR-0021).',
  },
];

/** Toda variável que algum adapter exige ou lê. */
export const ADAPTER_ENVS: readonly string[] = [
  ...new Set(CAPABILITY_ADAPTERS.flatMap((a) => [...a.env, ...a.envWithDefault])),
].sort();

/** Os adapters que atendem uma capacidade, na ordem declarada. */
export const adaptersFor = (capability: Capability['kind']): readonly CapabilityAdapter[] =>
  CAPABILITY_ADAPTERS.filter((a) => a.capability === capability);

/** O adapter que declara esta variável, se algum. */
export const adapterOwning = (env: string): CapabilityAdapter | undefined =>
  CAPABILITY_ADAPTERS.find((a) => a.env.includes(env) || a.envWithDefault.includes(env));
