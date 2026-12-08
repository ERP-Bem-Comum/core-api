/** A inscrição sem máscara, preservando letras. */
export const normalizeInscription = (raw: string): string =>
  raw.replace(/[^0-9A-Za-z]/g, '').toUpperCase();

/** "HÁ inscrição aqui?" — pela mesma definição de vazio que o emissor usa. */
export const hasInscription = (raw: string): boolean => normalizeInscription(raw) !== '';

const DIGITS_ONLY = /^\d+$/;

/** "Esta inscrição pode ser escrita num campo `Num` do CNAB sem virar OUTRA?" */
export const isCnabEmittableInscription = (raw: string): boolean => {
  const normalized = normalizeInscription(raw);
  return normalized !== '' && DIGITS_ONLY.test(normalized);
};

const CPF_LENGTH = 11;

/** O TIPO DE INSCRIÇÃO como o campo `G005` o quer: `1` pessoa física, `2` pessoa jurídica. */
export const inscriptionType = (raw: string): '1' | '2' =>
  normalizeInscription(raw).length === CPF_LENGTH ? '1' : '2';
