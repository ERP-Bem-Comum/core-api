/** C0, DEL + C1, e os dois separadores de linha do Unicode (quebra de linha para muitos parsers). */
const isControlCodePoint = (cp: number): boolean =>
  cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f) || cp === 0x2028 || cp === 0x2029;

/** Teto de eco. Bucket S3 vai a 63, prefixo costuma ser curto; acima disso e ruido ou ataque. */
const MAX_ECHO = 80;

/** Marcador visivel: apagar em silencio esconderia a tentativa de quem a fez. */
const REPLACEMENT = '?';

/**
 * Devolve o valor pronto para interpolar, com os caracteres de controle substituidos por um
 * marcador visivel e o excedente truncado com a contagem do que ficou de fora.
 *
 * Itera por code point (`[...value]`), nao por unidade UTF-16: assim um emoji fora do BMP nao e
 * partido ao meio, o que produziria um par substituto solto na mensagem.
 */
/**
 * A unidade e o GRAFEMA, nao o code point nem a unidade UTF-16, e as tres escolhas erram diferente:
 *
 *   - `slice` corta por unidade UTF-16 e parte um emoji fora do BMP ao meio, deixando um par
 *     substituto solto;
 *   - o spread (`[...value]`) corta por code point e nao parte pares, mas **decompoe** sequencia com
 *     ZWJ — uma familia vira quatro emojis soltos no meio do diagnostico. E o que o lint
 *     (`no-misused-spread`) recusa, e ele esta certo;
 *   - `Intl.Segmenter` corta onde a pessoa que le enxerga uma letra.
 *
 * Um grafema de CONTROLE e sempre um code point unico, entao inspecionar o primeiro basta.
 */
const GRAPHEMES = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' });

export const echoEnvValue = (value: string): string => {
  const chars = Array.from(GRAPHEMES.segment(value), ({ segment }) =>
    isControlCodePoint(segment.codePointAt(0) ?? 0) ? REPLACEMENT : segment,
  );
  if (chars.length <= MAX_ECHO) return chars.join('');
  const excedente = chars.length - MAX_ECHO;
  return `${chars.slice(0, MAX_ECHO).join('')}… (+${String(excedente)} caracteres)`;
};
