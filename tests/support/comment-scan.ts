import {
  childOf,
  childrenOf,
  exportWrapperOf,
  lineAt,
  nameOf,
  parameterTarget,
  unwrapExport,
  walk,
} from './estree.ts';
import type { EsComment, EsNode, EsSource } from './estree.ts';
import { collectFacts } from './lint-facts.ts';

/** Identificador kebab-case de cada violação que o scanner acusa. */
export type CommentRule =
  | 'line-comment'
  | 'block-comment'
  | 'loose-tsdoc'
  | 'tag-not-allowed'
  | 'example-repeated'
  | 'param-unknown'
  | 'param-missing'
  | 'type-param-unknown'
  | 'type-param-missing'
  | 'directive-not-allowed'
  | 'see-target-not-allowed'
  | 'tsdoc-forbidden-content'
  | 'tsdoc-multi-sentence';

/** Uma violação: a regra, a linha (1-based) e a mensagem. */
export type CommentFinding = Readonly<{
  rule: CommentRule;
  line: number;
  detail: string;
}>;

/** Uma violação com o caminho do arquivo onde ela está. */
export type LocatedCommentFinding = CommentFinding & Readonly<{ file: string }>;

/** `'tests'` aceita `// @ts-expect-error`; `'source'` não aceita. */
export type CommentScope = 'source' | 'tests';

type DocumentedName = Readonly<{ name: string; line: number }>;

type Signature = Readonly<{ params: readonly EsNode[]; typeParams: readonly EsNode[] }>;

const ALLOWED_TAGS: ReadonlySet<string> = new Set([
  'param',
  'typeParam',
  'returns',
  'example',
  'defaultValue',
  'deprecated',
  'see',
  'throws',
]);

const ALLOWED_TAG_LIST = [...ALLOWED_TAGS].map((t) => `@${t}`).join(', ');

const PATH_SEGMENT = String.raw`[\w-][\w.-]*`;

const TEST_PATH = String.raw`tests/(?:${PATH_SEGMENT}/)*${PATH_SEGMENT}\.test\.ts`;

const LINK = String.raw`\{@link\s+[^\s|}]+(?:\s*\|\s*[^\s}][^}]*)?\}`;

const SEE_TARGET = new RegExp(`^(?:${LINK}|${TEST_PATH})$`);

const CITABLE_TEST_PATH = new RegExp(`^${TEST_PATH}$`);

/**
 * Diz se o alvo de um `@see` é, por inteiro, o caminho de um arquivo de teste citável.
 *
 * @param target - Conteúdo da tag, sem espaço nas pontas.
 * @returns `true` para `tests/…/x.test.ts` sem segmento `.` ou `..`; `false` para qualquer outro
 *   texto, inclusive `.test.tsx`, `.test.ts.snap` e caminho seguido de prosa.
 */
export const isCitableTestPath = (target: string): boolean => CITABLE_TEST_PATH.test(target);

const DIRECTIVE_SHAPE =
  /^(?:@ts-|(?:es|ox|ts)lint[-:]|prettier-ignore|istanbul\s|c8\s|v8\s|#(?:end)?region\b|global\s|jshint|biome-ignore|deno-)/;

const DISABLE_NEXT_LINE = /^(?:oxlint|eslint)-disable-next-line\s+(\S.*)$/;

const ALLOWED_DIRECTIVE_RULE =
  /^(?:[\w@-]+\/)*(?:no-explicit-any|no-non-null-assertion|no-unsafe-[a-z]+(?:-[a-z]+)*)$/;

const TRIPLE_SLASH_REFERENCE = /^\/\/\/\s*<reference\s[^>]*\/>\s*$/;

const TOP_LEVEL_DECLARATIONS: ReadonlySet<string> = new Set([
  'FunctionDeclaration',
  'TSDeclareFunction',
  'VariableDeclaration',
  'TSTypeAliasDeclaration',
  'TSInterfaceDeclaration',
]);

const TYPE_MEMBERS: ReadonlySet<string> = new Set([
  'TSPropertySignature',
  'TSMethodSignature',
  'TSCallSignatureDeclaration',
  'TSConstructSignatureDeclaration',
  'TSIndexSignature',
]);

const PATH_FROM_OBJECT_TO_DECLARATION: ReadonlySet<string> = new Set([
  'ObjectExpression',
  'Property',
  'ArrayExpression',
  'TSAsExpression',
  'TSSatisfiesExpression',
  'CallExpression',
]);

const FUNCTION_LIKE: ReadonlySet<string> = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
]);

const SIGNATURE_OWNERS: ReadonlySet<string> = new Set([
  ...FUNCTION_LIKE,
  'TSDeclareFunction',
  'TSMethodSignature',
  'TSCallSignatureDeclaration',
  'TSConstructSignatureDeclaration',
  'TSIndexSignature',
  'TSFunctionType',
  'TSConstructorType',
]);

const VALUE_WRAPPERS: ReadonlySet<string> = new Set(['TSAsExpression', 'TSSatisfiesExpression']);

const NO_SIGNATURE: Signature = { params: [], typeParams: [] };

const startsItsLine = (source: EsSource, pos: number): boolean =>
  source.text.slice(source.text.lastIndexOf('\n', pos - 1) + 1, pos).trim() === '';

const commentsOf = (source: EsSource): readonly EsComment[] =>
  source.comments.filter((c) => c.type === 'Line' || c.type === 'Block');

const outermostNodeByStart = (source: EsSource): ReadonlyMap<number, EsNode> => {
  const out = new Map<number, EsNode>();
  walk(source, source.program, (n) => {
    if (n.type !== 'Program' && !out.has(n.start)) out.set(n.start, unwrapExport(n));
  });
  return out;
};

const isTsdoc = (text: string): boolean => text.startsWith('/**') && text !== '/**/';

const isAllowedDisableDirective = (body: string): boolean => {
  const match = DISABLE_NEXT_LINE.exec(body);
  const ruleList = match?.[1];
  if (ruleList === undefined || ruleList.includes('--')) return false;
  return ruleList.split(',').every((rule) => ALLOWED_DIRECTIVE_RULE.test(rule.trim()));
};

const isAllowedLineComment = (text: string, scope: CommentScope): boolean => {
  if (TRIPLE_SLASH_REFERENCE.test(text)) return true;
  const body = text.slice(2).trim();
  if (body === '@ts-expect-error') return scope === 'tests';
  return isAllowedDisableDirective(body);
};

const looksLikeDirective = (text: string): boolean => {
  const body = text.startsWith('/*') ? text.slice(2, -2).trim() : text.slice(2).trim();
  return DIRECTIVE_SHAPE.test(body);
};

const directiveFinding = (text: string, line: number): CommentFinding => ({
  rule: 'directive-not-allowed',
  line,
  detail:
    `diretiva \`${text.trim()}\` fora do conjunto permitido: só ` +
    '`oxlint-disable-next-line`/`eslint-disable-next-line` de `no-explicit-any`, `no-unsafe-*` ou ' +
    '`no-non-null-assertion`, sem descrição, e `// @ts-expect-error` puro em tests/',
});

const plainCommentFinding = (rule: CommentRule, line: number): CommentFinding => ({
  rule,
  line,
  detail:
    `comentário ${rule === 'line-comment' ? '`//`' : '`/* */`'} proibido: o conserto é nome, ` +
    'extração de função ou tipo; documentação é TSDoc colado acima da declaração',
});

const looseFinding = (line: number, reason: string): CommentFinding => ({
  rule: 'loose-tsdoc',
  line,
  detail: `TSDoc solto: ${reason}`,
});

const isModuleLevel = (node: EsNode): boolean => {
  const container = (exportWrapperOf(node) ?? node).parent?.type;
  return container === 'Program' || container === 'TSModuleBlock';
};

const isInsideFunctionBody = (node: EsNode, start: number): boolean => {
  for (let cur = node.parent ?? undefined; cur !== undefined; cur = cur.parent ?? undefined) {
    const body = FUNCTION_LIKE.has(cur.type) ? childOf(cur, 'body') : undefined;
    if (body !== undefined && start >= body.start && start < body.end) return true;
  }
  return false;
};

const isObjectMember = (node: EsNode): boolean =>
  node.type === 'Property' && node.parent?.type === 'ObjectExpression';

const isExportedObjectMember = (node: EsNode): boolean => {
  for (let cur = node.parent ?? undefined; cur !== undefined; cur = cur.parent ?? undefined) {
    if (cur.type === 'VariableDeclarator') {
      const statement = cur.parent ?? undefined;
      return (
        statement !== undefined &&
        exportWrapperOf(statement) !== undefined &&
        isModuleLevel(statement)
      );
    }
    if (!PATH_FROM_OBJECT_TO_DECLARATION.has(cur.type)) return false;
  }
  return false;
};

const placementProblem = (node: EsNode, start: number): string | null => {
  if (isInsideFunctionBody(node, start)) return 'está dentro do corpo de uma função';
  if (TOP_LEVEL_DECLARATIONS.has(node.type)) {
    return isModuleLevel(node) ? null : `precede \`${node.type}\` fora do nível do módulo`;
  }
  if (TYPE_MEMBERS.has(node.type)) return null;
  if (isObjectMember(node)) {
    return isExportedObjectMember(node)
      ? null
      : 'precede propriedade de objeto que não é o valor de um `const`/`let` exportado';
  }
  return `precede \`${node.type}\`, que não é declaração documentável`;
};

const unwrapValue = (node: EsNode | undefined): EsNode | undefined => {
  let cur = node;
  while (cur !== undefined && VALUE_WRAPPERS.has(cur.type)) cur = childOf(cur, 'expression');
  return cur;
};

const typeParametersOf = (node: EsNode): readonly EsNode[] =>
  childrenOf(childOf(node, 'typeParameters'), 'params');

const ownSignature = (node: EsNode | undefined): Signature =>
  node !== undefined && SIGNATURE_OWNERS.has(node.type)
    ? {
        params: childrenOf(node, node.type === 'TSIndexSignature' ? 'parameters' : 'params'),
        typeParams: typeParametersOf(node),
      }
    : NO_SIGNATURE;

const singleDeclarationInitializer = (statement: EsNode): EsNode | undefined => {
  const [only, ...rest] = childrenOf(statement, 'declarations');
  return rest.length === 0 ? childOf(only, 'init') : undefined;
};

const signatureOf = (node: EsNode): Signature => {
  switch (node.type) {
    case 'VariableDeclaration':
      return ownSignature(unwrapValue(singleDeclarationInitializer(node)));
    case 'Property':
      return ownSignature(unwrapValue(childOf(node, 'value')));
    case 'TSPropertySignature':
      return ownSignature(childOf(childOf(node, 'typeAnnotation'), 'typeAnnotation'));
    case 'TSTypeAliasDeclaration':
    case 'TSInterfaceDeclaration': {
      const inner = ownSignature(childOf(node, 'typeAnnotation'));
      return {
        params: inner.params,
        typeParams: [...typeParametersOf(node), ...inner.typeParams],
      };
    }
    default:
      return ownSignature(node);
  }
};

const parameterSlots = (params: readonly EsNode[]): readonly (string | null)[] =>
  params
    .map(parameterTarget)
    .filter((target) => nameOf(target) !== 'this')
    .map((target) => (target.type === 'Identifier' ? nameOf(target) : null));

const typeParameterSlots = (params: readonly EsNode[]): readonly string[] =>
  params.map((param) => nameOf(childOf(param, 'name')));

const tsdocBodyLines = (text: string): readonly string[] =>
  text
    .slice(3, -2)
    .split('\n')
    .map((l) => l.replace(/\r$/, '').replace(/^\s*\*?\s?/, ''));

type TsdocTag = Readonly<{ tag: string; content: string; offset: number }>;

const tsdocTags = (text: string): readonly TsdocTag[] => {
  const tags: { tag: string; parts: string[]; offset: number }[] = [];
  let insideFence = false;
  tsdocBodyLines(text).forEach((raw, offset) => {
    const content = raw.trim();
    if (content.startsWith('```')) insideFence = !insideFence;
    const tag = insideFence ? undefined : /^@(\w+)/.exec(content)?.[1];
    if (tag !== undefined) {
      tags.push({ tag, parts: [content.slice(tag.length + 1).trim()], offset });
    } else {
      tags.at(-1)?.parts.push(content);
    }
  });
  return tags.map(({ tag, parts, offset }) => ({
    tag,
    content: parts.filter((p) => p.length > 0).join(' '),
    offset,
  }));
};

type TsdocLine = Readonly<{ text: string; offset: number; fenced: boolean }>;

type TsdocSection = Readonly<{ tag: string | null; offset: number; lines: readonly TsdocLine[] }>;

const tsdocSections = (text: string): readonly TsdocSection[] => {
  const sections: { tag: string | null; offset: number; lines: TsdocLine[] }[] = [
    { tag: null, offset: 0, lines: [] },
  ];
  let insideFence = false;
  tsdocBodyLines(text).forEach((raw, offset) => {
    const line = raw.trimEnd();
    const content = line.trim();
    const isFence = content.startsWith('```');
    const fenced = insideFence || isFence;
    if (isFence) insideFence = !insideFence;
    const tag = fenced ? undefined : /^@(\w+)/.exec(content)?.[1];
    if (tag === undefined) {
      sections.at(-1)?.lines.push({ text: line, offset, fenced });
    } else {
      const first = { text: content.slice(tag.length + 1).trim(), offset, fenced };
      sections.push({ tag, offset, lines: [first] });
    }
  });
  return sections;
};

const CODE_SPAN = /`[^`]*`|\{@link[^}]*\}/g;

const PARAGRAPH_START = /^(?:[-*+]\s|\d+[.)]\s|\||#)/;

const FENCE_MARK = '```';

const paragraphsOf = (lines: readonly TsdocLine[]): readonly string[] => {
  const out: string[][] = [[]];
  const open = (): void => {
    if ((out.at(-1) ?? []).length > 0) out.push([]);
  };
  for (const line of lines) {
    const content = line.text.trim();
    if (line.fenced) {
      if (out.at(-1)?.[0] !== FENCE_MARK) {
        open();
        out.at(-1)?.push(FENCE_MARK);
      }
    } else if (content === '') {
      open();
    } else {
      if (out.at(-1)?.[0] === FENCE_MARK || PARAGRAPH_START.test(content)) open();
      out.at(-1)?.push(content);
    }
  }
  return out.filter((p) => p.length > 0).map((p) => p.join(' '));
};

const ABBREVIATION = /(?:^|[\s(])(?:ex|e\.g|i\.e|etc|vs|cf|p\.ex|obs|aprox|nº|art|máx|mín)$/i;

const SENTENCE_END = /[.!?]+(?=\s+(\S))/gu;

const LOWERCASE = /^\p{Ll}/u;

const firstSentenceEnd = (s: string): number | null => {
  const masked = s.replace(CODE_SPAN, (m) => 'X'.repeat(m.length));
  for (const m of masked.matchAll(SENTENCE_END)) {
    const continues = LOWERCASE.test(m[1] ?? '') || ABBREVIATION.test(masked.slice(0, m.index));
    if (!continues) return m.index + m[0].length;
  }
  return null;
};

const firstSentence = (paragraphs: readonly string[]): string => {
  const first = paragraphs[0] ?? '';
  const end = firstSentenceEnd(first);
  return end === null ? first : first.slice(0, end).trim();
};

const isMultiSentence = (paragraphs: readonly string[]): boolean =>
  paragraphs.length > 1 || firstSentenceEnd(paragraphs[0] ?? '') !== null;

const VERBATIM_TAGS: ReadonlySet<string> = new Set(['example', 'see']);

const ALLOWED_ID = /^(?:PT-BR|UTF-(?:8|16)|SHA-\d+|YYYY-MM-DD|ECMA-\d+|CWE-\d+|ISO-\d+)$/;

const RULE_ID = /\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b/g;

const FORBIDDEN_CONTENT: readonly (readonly [RegExp, string])[] = [
  [/\bADRs?\b/, 'número de ADR'],
  [/(?:^|[^\w&/])#\d+\b/, 'número de issue ou PR'],
  [/\b(?:19|20)\d{2}-\d{2}-\d{2}\b|\b\d{2}\/\d{2}\/(?:19|20)\d{2}\b/, 'data'],
  [/⚠/, 'alerta ⚠️'],
  [/https?:\/\//, 'URL'],
  [/handbook\//, 'caminho de `handbook/`'],
];

const forbiddenIn = (line: string): string | null => {
  const prose = line.replace(CODE_SPAN, '');
  const hit = FORBIDDEN_CONTENT.find(([pattern]) => pattern.test(prose));
  if (hit !== undefined) return hit[1];
  const ids = [...prose.matchAll(RULE_ID)].map((m) => m[0]);
  const id = ids.find((candidate) => !ALLOWED_ID.test(candidate));
  return id === undefined ? null : `id de regra, ticket ou spec (\`${id}\`)`;
};

const contentFindings = (text: string, docLine: number): readonly CommentFinding[] =>
  tsdocSections(text)
    .filter((section) => section.tag === null || !VERBATIM_TAGS.has(section.tag))
    .flatMap((section) => {
      const where = section.tag === null ? 'a descrição' : `\`@${section.tag}\``;
      const multi: readonly CommentFinding[] = isMultiSentence(paragraphsOf(section.lines))
        ? [
            {
              rule: 'tsdoc-multi-sentence',
              line: docLine + section.offset,
              detail: `${where} tem mais de uma frase: o TSDoc diz só o quê, numa frase`,
            },
          ]
        : [];
      const forbidden = section.lines.flatMap((line): readonly CommentFinding[] => {
        const what = line.fenced ? null : forbiddenIn(line.text);
        return what === null
          ? []
          : [
              {
                rule: 'tsdoc-forbidden-content',
                line: docLine + line.offset,
                detail: `${what} em TSDoc: o porquê e a referência vivem fora do código`,
              },
            ];
      });
      return [...multi, ...forbidden];
    });

const documentedName = (rest: string): string => {
  const afterType = rest.startsWith('{') ? rest.slice(rest.indexOf('}') + 1).trim() : rest;
  const match = /^\[?([\w$]+)/.exec(afterType);
  return match?.[1] ?? '';
};

const nameFindings = (
  documented: readonly DocumentedName[],
  slots: readonly (string | null)[],
  rules: Readonly<{ unknown: CommentRule; missing: CommentRule; tag: string }>,
  docLine: number,
): readonly CommentFinding[] => {
  const out: CommentFinding[] = [];
  const named = new Set(slots.filter((s): s is string => s !== null));
  const unnamedCount = slots.filter((s) => s === null).length;
  const seen = new Set<string>();
  let unnamedUsed = 0;
  for (const d of documented) {
    if (seen.has(d.name)) continue;
    seen.add(d.name);
    if (named.has(d.name)) continue;
    if (unnamedUsed < unnamedCount) {
      unnamedUsed += 1;
      continue;
    }
    out.push({
      rule: rules.unknown,
      line: d.line,
      detail: `\`@${rules.tag} ${d.name}\` não existe na assinatura`,
    });
  }
  if (documented.length === 0) return out;
  for (const name of named) {
    if (!seen.has(name)) {
      out.push({
        rule: rules.missing,
        line: docLine,
        detail: `\`${name}\` sem \`@${rules.tag}\` num TSDoc que documenta os demais`,
      });
    }
  }
  if (unnamedUsed < unnamedCount) {
    out.push({
      rule: rules.missing,
      line: docLine,
      detail: `parâmetro desestruturado sem \`@${rules.tag}\` num TSDoc que documenta os demais`,
    });
  }
  return out;
};

const tagFindings = (
  text: string,
  docLine: number,
  declaration: EsNode,
): readonly CommentFinding[] => {
  const out: CommentFinding[] = [];
  const params: DocumentedName[] = [];
  const typeParams: DocumentedName[] = [];
  let examples = 0;
  for (const { tag, content: rest, offset } of tsdocTags(text)) {
    const line = docLine + offset;
    if (!ALLOWED_TAGS.has(tag)) {
      out.push({
        rule: 'tag-not-allowed',
        line,
        detail: `tag \`@${tag}\` fora da lista permitida (${ALLOWED_TAG_LIST})`,
      });
    } else if (tag === 'example') {
      examples += 1;
      if (examples > 1) {
        out.push({
          rule: 'example-repeated',
          line,
          detail: 'mais de um `@example` no mesmo TSDoc',
        });
      }
    } else if (tag === 'see' && !SEE_TARGET.test(rest)) {
      out.push({
        rule: 'see-target-not-allowed',
        line,
        detail:
          '`@see` aponta só para `{@link Simbolo}` do código ou para o caminho de um ' +
          '`tests/**/*.test.ts` que prova a frase',
      });
    } else if (tag === 'param') {
      params.push({ name: documentedName(rest), line });
    } else if (tag === 'typeParam') {
      typeParams.push({ name: documentedName(rest), line });
    }
  }
  const signature = signatureOf(declaration);
  return [
    ...out,
    ...nameFindings(
      params,
      parameterSlots(signature.params),
      { unknown: 'param-unknown', missing: 'param-missing', tag: 'param' },
      docLine,
    ),
    ...nameFindings(
      typeParams,
      typeParameterSlots(signature.typeParams),
      { unknown: 'type-param-unknown', missing: 'type-param-missing', tag: 'typeParam' },
      docLine,
    ),
  ];
};

const followingCodeStart = (
  source: EsSource,
  comments: readonly EsComment[],
  index: number,
  scope: CommentScope,
): Readonly<{ start: number } | { problem: string }> => {
  let pos = comments[index]?.end ?? source.text.length;
  for (const next of [...comments.slice(index + 1), undefined]) {
    const gap = /^\s*/.exec(source.text.slice(pos))?.[0] ?? '';
    const start = pos + gap.length;
    if (gap.split('\n').length > 2) {
      return { problem: 'há linha em branco entre ele e a declaração' };
    }
    if (start >= source.text.length) break;
    if (next === undefined || next.start !== start) return { start };
    const text = source.text.slice(next.start, next.end);
    if (isTsdoc(text)) return { problem: 'há outro TSDoc entre ele e a declaração' };
    if (next.type !== 'Line' || !isAllowedLineComment(text, scope)) {
      return { problem: 'há outro comentário entre ele e a declaração' };
    }
    pos = next.end;
  }
  return { problem: 'não há declaração depois dele' };
};

type ScanContext = Readonly<{
  scope: CommentScope;
  comments: readonly EsComment[];
  nodes: ReadonlyMap<number, EsNode>;
}>;

const scanContextOf = (source: EsSource, scope: CommentScope): ScanContext => ({
  scope,
  comments: commentsOf(source),
  nodes: outermostNodeByStart(source),
});

const tsdocFindings = (
  source: EsSource,
  comment: EsComment,
  index: number,
  context: ScanContext,
): readonly CommentFinding[] => {
  const text = source.text.slice(comment.start, comment.end);
  const line = lineAt(source, comment.start);
  if (!startsItsLine(source, comment.start)) {
    return [looseFinding(line, 'está no fim de uma linha')];
  }
  const next = followingCodeStart(source, context.comments, index, context.scope);
  if ('problem' in next) return [looseFinding(line, next.problem)];
  const declaration = context.nodes.get(next.start);
  if (declaration === undefined) return [looseFinding(line, 'não precede nenhum nó')];
  const problem = placementProblem(declaration, next.start);
  if (problem !== null) return [looseFinding(line, problem)];
  return [...tagFindings(text, line, declaration), ...contentFindings(text, line)];
};

const commentFindings = (
  source: EsSource,
  comment: EsComment,
  index: number,
  context: ScanContext,
): readonly CommentFinding[] => {
  const text = source.text.slice(comment.start, comment.end);
  const line = lineAt(source, comment.start);
  if (comment.type === 'Line') {
    if (isAllowedLineComment(text, context.scope)) return [];
    if (looksLikeDirective(text)) return [directiveFinding(text, line)];
    return [plainCommentFinding('line-comment', line)];
  }
  if (isTsdoc(text)) return tsdocFindings(source, comment, index, context);
  if (looksLikeDirective(text)) return [directiveFinding(text, line)];
  return [plainCommentFinding('block-comment', line)];
};

/**
 * Violações da regra de comentários num arquivo, na ordem em que aparecem.
 * @param source - Arquivo entregue pelo `bun lint`.
 * @param scope - Escopo do arquivo, que decide se `// @ts-expect-error` é aceito.
 * @returns Lista vazia quando o arquivo segue a regra.
 */
export const findingsOf = (source: EsSource, scope: CommentScope): readonly CommentFinding[] => {
  const context = scanContextOf(source, scope);
  return context.comments.flatMap((c, index) => commentFindings(source, c, index, context));
};

/**
 * Escopo de um caminho relativo à raiz do repositório.
 * @param relPath - Caminho em formato posix.
 * @returns `'tests'` para caminho sob `tests/`; `'source'` para qualquer outro.
 */
export const scopeOf = (relPath: string): CommentScope =>
  relPath.startsWith('tests/') ? 'tests' : 'source';

type TextEdit = Readonly<{ start: number; end: number; text: string }>;

const REMOVED_RULES: ReadonlySet<CommentRule> = new Set([
  'line-comment',
  'block-comment',
  'loose-tsdoc',
]);

const LOOSE_BEHIND_ANOTHER_COMMENT = 'outro comentário';

const EXPECT_ERROR_WITH_DESCRIPTION = /^\/\/\s*@ts-expect-error\b\s*\S/;

const PURE_EXPECT_ERROR = '// @ts-expect-error';

const lineStartOf = (text: string, pos: number): number => text.lastIndexOf('\n', pos - 1) + 1;

const lineEndOf = (text: string, pos: number): number => {
  const newline = text.indexOf('\n', pos);
  return newline === -1 ? text.length : newline;
};

const isBlank = (char: string | undefined): boolean => char === ' ' || char === '\t';

const removalOf = (text: string, pos: number, end: number): TextEdit => {
  const lineStart = lineStartOf(text, pos);
  const lineEnd = lineEndOf(text, end);
  const aloneOnLine =
    text.slice(lineStart, pos).trim() === '' && text.slice(end, lineEnd).trim() === '';
  if (aloneOnLine) return { start: lineStart, end: Math.min(lineEnd + 1, text.length), text: '' };
  let start = pos;
  while (start > lineStart && isBlank(text[start - 1])) start -= 1;
  return { start, end, text: '' };
};

const RESHAPED_RULES: ReadonlySet<CommentRule> = new Set([
  'tag-not-allowed',
  'example-repeated',
  'tsdoc-multi-sentence',
]);

const PRINT_WIDTH = 100;

const wrapped = (words: string, first: string, next: string): readonly string[] => {
  const out: string[] = [];
  let current = first;
  let empty = true;
  for (const word of words.split(/\s+/).filter((w) => w.length > 0)) {
    if (!empty && `${current} ${word}`.length > PRINT_WIDTH) {
      out.push(current);
      current = next + word;
    } else {
      current = empty ? current + word : `${current} ${word}`;
    }
    empty = false;
  }
  return [...out, current.trimEnd()];
};

const exampleLines = (section: TsdocSection, prefix: string): readonly string[] => {
  const [head, ...rest] = section.lines;
  const body = rest.map((l) => l.text);
  while (body.at(-1)?.trim() === '') body.pop();
  const opening = head === undefined || head.text === '' ? '@example' : `@example ${head.text}`;
  return [`${prefix}${opening}`, ...body.map((l) => (l === '' ? prefix.trimEnd() : prefix + l))];
};

const tagLines = (sections: readonly TsdocSection[], indent: string): readonly string[] => {
  const prefix = `${indent} * `;
  let examples = 0;
  return sections.flatMap((section): readonly string[] => {
    const { tag } = section;
    if (tag === null || !ALLOWED_TAGS.has(tag)) return [];
    if (tag === 'example') {
      examples += 1;
      return examples > 1 ? [] : exampleLines(section, prefix);
    }
    const content =
      tag === 'see'
        ? section.lines.map((l) => l.text.trim()).join(' ')
        : firstSentence(paragraphsOf(section.lines));
    return wrapped(`@${tag} ${content}`.trim(), prefix, `${indent} *   `);
  });
};

const reshapedTsdoc = (text: string, indent: string): string | null => {
  const [description, ...tags] = tsdocSections(text);
  const summary = description === undefined ? '' : firstSentence(paragraphsOf(description.lines));
  const kept = tagLines(tags, indent);
  if (summary === '' && kept.length === 0) return null;
  const oneLine = `/** ${summary} */`;
  if (kept.length === 0 && indent.length + oneLine.length <= PRINT_WIDTH) return oneLine;
  const prefix = `${indent} * `;
  const head = summary === '' ? [] : wrapped(summary, prefix, prefix);
  return ['/**', ...head, ...kept, `${indent} */`].join('\n');
};

const editFor = (
  source: EsSource,
  comment: EsComment,
  findings: readonly CommentFinding[],
  scope: CommentScope,
): TextEdit | null => {
  const text = source.text.slice(comment.start, comment.end);
  const removable = findings.some(
    (f) =>
      REMOVED_RULES.has(f.rule) &&
      !(f.rule === 'loose-tsdoc' && f.detail.includes(LOOSE_BEHIND_ANOTHER_COMMENT)),
  );
  if (removable) return removalOf(source.text, comment.start, comment.end);
  if (findings.some((f) => RESHAPED_RULES.has(f.rule))) {
    const kept = reshapedTsdoc(
      text,
      source.text.slice(lineStartOf(source.text, comment.start), comment.start),
    );
    return kept === null
      ? removalOf(source.text, comment.start, comment.end)
      : { start: comment.start, end: comment.end, text: kept };
  }
  const describedExpectError =
    scope === 'tests' &&
    findings.some((f) => f.rule === 'directive-not-allowed') &&
    EXPECT_ERROR_WITH_DESCRIPTION.test(text);
  return describedExpectError
    ? { start: comment.start, end: comment.end, text: PURE_EXPECT_ERROR }
    : null;
};

const applyEdits = (text: string, edits: readonly TextEdit[]): string =>
  [...edits]
    .sort((a, b) => b.start - a.start)
    .reduce((acc, e) => acc.slice(0, e.start) + e.text + acc.slice(e.end), text);

const OPENS_BLOCK = /[{([]$/;

const CLOSES_BLOCK = /^[})\]]/;

const isBlankLine = (text: string, start: number, end: number): boolean =>
  text.slice(start, end).trim() === '';

const previousLineStart = (text: string, lineStart: number): number =>
  lineStart <= 1 ? 0 : lineStartOf(text, lineStart - 1);

const blankRunAround = (text: string, seam: number): Readonly<{ start: number; end: number }> => {
  let start = seam;
  while (start > 0 && isBlankLine(text, previousLineStart(text, start), start - 1)) {
    start = previousLineStart(text, start);
  }
  let end = seam;
  while (end < text.length) {
    const lineEnd = lineEndOf(text, end);
    if (lineEnd >= text.length || !isBlankLine(text, end, lineEnd)) break;
    end = lineEnd + 1;
  }
  return { start, end };
};

const collapsedAt = (text: string, seam: number): Readonly<{ text: string; start: number }> => {
  const { start, end } = blankRunAround(text, seam);
  const blanks = text.slice(start, end).split('\n').length - 1;
  if (blanks === 0) return { text, start };
  const before = start === 0 ? null : text.slice(previousLineStart(text, start), start - 1);
  const after = end >= text.length ? null : text.slice(end, lineEndOf(text, end));
  const flush =
    before === null ||
    OPENS_BLOCK.test(before.trimEnd()) ||
    after === null ||
    CLOSES_BLOCK.test(after.trimStart());
  const kept = flush ? 0 : 1;
  return blanks <= kept
    ? { text, start }
    : { text: text.slice(0, start) + '\n'.repeat(kept) + text.slice(end), start };
};

const removalSeams = (text: string, edits: readonly TextEdit[]): readonly number[] => {
  let shift = 0;
  const seams = new Set<number>();
  for (const e of [...edits].sort((a, b) => a.start - b.start)) {
    const atLineStart = e.start === 0 || text[e.start - 1] === '\n';
    if (e.text === '' && atLineStart) seams.add(e.start + shift);
    shift += e.text.length - (e.end - e.start);
  }
  return [...seams].sort((a, b) => b - a);
};

const applyEditsCollapsingBlanks = (text: string, edits: readonly TextEdit[]): string => {
  const applied = applyEdits(text, edits);
  let handledFrom = Number.POSITIVE_INFINITY;
  return removalSeams(text, edits).reduce((acc, seam) => {
    if (seam >= handledFrom) return acc;
    const next = collapsedAt(acc, seam);
    handledFrom = next.start;
    return next.text;
  }, applied);
};

/**
 * Texto do arquivo sem os comentários que a regra proíbe.
 * @param source - Arquivo entregue pelo `bun lint`.
 * @param scope - Escopo do arquivo.
 * @returns O texto novo, ou `null` quando nada muda.
 */
export const strippedText = (source: EsSource, scope: CommentScope): string | null => {
  const context = scanContextOf(source, scope);
  const edits = context.comments.flatMap((comment, index) => {
    const findings = commentFindings(source, comment, index, context);
    const edit = findings.length === 0 ? null : editFor(source, comment, findings, scope);
    return edit === null ? [] : [edit];
  });
  const next = applyEditsCollapsingBlanks(source.text, edits);
  return next === source.text ? null : next;
};

/**
 * Texto de cada arquivo sem os comentários que a regra proíbe, para os arquivos que mudam.
 * @param root - Diretório absoluto ao qual os caminhos são relativos.
 * @param relPaths - Caminhos dos arquivos a limpar.
 * @returns Em `stripped`, o texto novo por caminho, só para arquivo que mudou; em `unparsed`, os
 * caminhos que o linter não abriu.
 * @see tests/cleanup/comments-fix.test.ts
 */
export const stripPaths = (
  root: string,
  relPaths: readonly string[],
): Readonly<{ stripped: ReadonlyMap<string, string>; unparsed: readonly string[] }> => {
  const { facts, unparsed } = collectFacts<string | null>(root, relPaths, 'comment-stripped');
  const changed = [...facts].filter((entry): entry is [string, string] => entry[1] !== null);
  return { stripped: new Map(changed), unparsed };
};

/**
 * Varre arquivos dados por caminho relativo a `root`.
 * @param root - Diretório absoluto ao qual os caminhos são relativos.
 * @param relPaths - Caminhos dos arquivos a varrer.
 * @returns As violações, cada uma com o caminho relativo; e, em `unparsed`, os caminhos que o
 * linter não abriu.
 */
export const scanPaths = (
  root: string,
  relPaths: readonly string[],
): Readonly<{ findings: readonly LocatedCommentFinding[]; unparsed: readonly string[] }> => {
  const { facts, unparsed } = collectFacts<readonly CommentFinding[]>(
    root,
    relPaths,
    'comment-findings',
  );
  return {
    findings: [...facts].flatMap(([file, found]) => found.map((f) => ({ ...f, file }))),
    unparsed,
  };
};

/** Um `@see` de TSDoc cujo alvo começa por `tests/`, com o arquivo e a linha da tag. */
export type TestCitation = Readonly<{ file: string; line: number; target: string }>;

type LocalCitation = Omit<TestCitation, 'file'>;

/**
 * Os `@see` de um arquivo cujo alvo começa por `tests/`.
 * @param source - Arquivo entregue pelo `bun lint`.
 * @returns As citações, na ordem do texto.
 */
export const citationsOf = (source: EsSource): readonly LocalCitation[] =>
  commentsOf(source).flatMap((comment) => {
    const text = source.text.slice(comment.start, comment.end);
    if (comment.type !== 'Block' || !isTsdoc(text)) return [];
    const docLine = lineAt(source, comment.start);
    return tsdocTags(text)
      .filter((t) => t.tag === 'see' && t.content.startsWith('tests/'))
      .map((t) => ({ line: docLine + t.offset, target: t.content }));
  });

/**
 * Lê, dos blocos TSDoc dos arquivos dados, os `@see` cujo alvo começa por `tests/`.
 * @param root - Diretório absoluto ao qual os caminhos são relativos.
 * @param relPaths - Caminhos dos arquivos a ler.
 * @returns As citações na ordem dos arquivos e, dentro de cada um, na ordem do texto; e, em
 *   `unparsed`, os caminhos que o linter não abriu.
 */
export const scanTestCitations = (
  root: string,
  relPaths: readonly string[],
): Readonly<{ citations: readonly TestCitation[]; unparsed: readonly string[] }> => {
  const { facts, unparsed } = collectFacts<readonly LocalCitation[]>(
    root,
    relPaths,
    'test-citations',
  );
  return {
    citations: [...facts].flatMap(([file, found]) => found.map((c) => ({ ...c, file }))),
    unparsed,
  };
};

/**
 * Linha de relatório de uma violação.
 * @param finding - A violação.
 * @returns `arquivo:linha: [regra] mensagem`.
 */
export const formatFinding = (finding: LocatedCommentFinding): string =>
  `${finding.file}:${String(finding.line)}: [${finding.rule}] ${finding.detail}`;
