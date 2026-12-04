import { customType } from 'drizzle-orm/mysql-core';

type BinaryText = ReturnType<typeof customType<{ data: string; driverData: string }>>;

/** Fábrica interna: um tipo de texto de largura fixa com comparação binária. */
const binaryText = (sqlType: string): BinaryText =>
  customType<{ data: string; driverData: string }>({ dataType: () => sqlType });

/** Identificador UUID v4 — PK de domínio, FK ou `*_ref` cross-agregado. */
export const uuidKey = binaryText('varchar(36) COLLATE utf8mb4_bin');

/**
 * Identificador UUID v4 em largura FIXA — usado pelos outboxes de `contracts`, `budget-plans` e
 * `programs`.
 */
export const uuidKeyFixed = binaryText('char(36) COLLATE utf8mb4_bin');

/** CNPJ na forma canônica — 14 posições ALFANUMÉRICAS, sem máscara. */
export const cnpjKey = binaryText('varchar(14) COLLATE utf8mb4_bin');

/** CPF na forma canônica — 11 dígitos, sem máscara. */
export const cpfKey = binaryText('varchar(11) COLLATE utf8mb4_bin');

/** Hash SHA-256 em hexadecimal — 64 caracteres ASCII, largura fixa. */
export const sha256HexKey = binaryText('char(64) COLLATE utf8mb4_bin');

/** Chave natural opaca de até 64 — `fitid` do extrato OFX e hash de convite. */
export const opaqueKey = binaryText('varchar(64) COLLATE utf8mb4_bin');

/** Nome de permissão RBAC — chave natural case-sensitive (`contracts:read` ≠ `Contracts:Read`). */
export const permissionKey = binaryText('varchar(128) COLLATE utf8mb4_bin');

/**
 * Chave canônica de identidade fiscal de documento — `access-key:<44 dígitos>` ou
 * `supplier-number:<fornecedor>|<tipo>|<número>|<série>`, montada pelo domínio do `financial`.
 */
export const fiscalIdentityKey = binaryText('varchar(512) COLLATE utf8mb4_bin');

/** Chave de objeto em object storage — `prefixo/nome`, atribuída por quem depositou. */
export const objectStorageKey = binaryText('varchar(255) COLLATE utf8mb4_bin');

/**
 * Chave de DOCUMENTO em object storage — o PDF/XML assinado ou lido, e não o arquivo de troca
 * bancária de {@link objectStorageKey}.
 */
export const documentStorageKey = binaryText('varchar(1024) COLLATE utf8mb4_bin');

/** Chave de IMAGEM em object storage — logotipo e afins, exibidos ao usuário. */
export const imageStorageKey = binaryText('varchar(512) COLLATE utf8mb4_bin');
